import { db, calendarAccounts } from "@workspace/db";
import { sql } from "drizzle-orm";
import { enqueue, mappedEventId, type CalendarState } from "./calendar-model";
import { googleCall, GoogleFailure, publishEvent, type EventTransport } from "./google-calendar";
import { readAccountRecords, withCalendar } from "./calendar-store";
import { logger } from "./logger";

export async function deliverOne(owner: string, state: CalendarState, call: EventTransport, now = Date.now()): Promise<boolean> {
  if (!state.refresh || state.needsReauth || !state.ready || !state.destination) return false;
  const entry = Object.entries(state.queue).find(([, work]) => work.nextAt <= now);
  if (!entry) return false;
  const [id, work] = entry, calendar = state.destination.id;
  try {
    if (!work.body) {
      const mapping = state.mappings[id];
      if (mapping) {
        const response = await call(`/calendars/${encodeURIComponent(calendar)}/events/${mapping.eventId}`, "DELETE");
        if (!response.ok && response.status !== 404 && response.status !== 410) throw new GoogleFailure(response.status);
        delete state.mappings[id];
      }
    } else {
      const mapping = state.mappings[id] ??= { eventId: mappedEventId(owner, calendar, id), generation: 0, hash: null };
      const result = await publishEvent(call, calendar, mapping.eventId, work.body, mapping.hash !== null);
      if (result === "gone") {
        mapping.generation++;
        mapping.eventId = mappedEventId(owner, calendar, id, mapping.generation);
        mapping.hash = null;
        const retry = await publishEvent(call, calendar, mapping.eventId, work.body, false);
        if (retry !== "saved") throw new GoogleFailure(409);
      }
      mapping.hash = work.hash;
    }
    delete state.queue[id]; state.lastSyncedAt = new Date(now).toISOString();
    state.lastError = Object.values(state.queue).find(q => q.error)?.error;
  } catch (error) {
    const failure = error instanceof GoogleFailure ? error : new GoogleFailure(503);
    work.attempts++; work.error = failure.message;
    work.nextAt = now + Math.min(3600000, 10000 * 2 ** Math.min(work.attempts, 9));
    state.lastError = failure.message;
    if (failure.authorization) { state.needsReauth = true; state.accessExpires = 0; }
  }
  return true;
}
let running = false;
export async function processCalendarWorkspaces(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const rows = await db.select({ ownerId: calendarAccounts.ownerId }).from(calendarAccounts)
      .where(sql`${calendarAccounts.state}->>'refresh' IS NOT NULL`);
    for (const { ownerId } of rows) {
      const { records } = await readAccountRecords(ownerId);
      await withCalendar(ownerId, async state => {
        if (!state.refresh || state.needsReauth || !state.ready) return;
        if (state.mode === "automatic") enqueue(ownerId, state, records);
        // Bound one locked pass. Other instances recheck mappings under this
        // same lock, so polling and retries never create duplicate events.
        for (let i = 0; i < 3; i++)
          if (!await deliverOne(ownerId, state, (path, method, body) => googleCall(ownerId, state, path, method, body))) break;
      });
    }
  } catch {
    // Never log provider error objects: they can contain credential-bearing URLs.
    logger.error("Calendar worker could not process its queue; it will retry");
  } finally { running = false; }
}
export function startCalendarWorker(): void {
  void processCalendarWorkspaces();
  setInterval(() => void processCalendarWorkspaces(), 10000).unref();
}
