import { db, calendarAccounts } from "@workspace/db";
import { sql } from "drizzle-orm";
import {
  desiredEventBodies, enqueue, eventNeedsRepair, mappedEventId, queueExternalRepair, remoteMatchesPublishedHash, type CalendarState,
} from "./calendar-model";
import { changedGoogleEventsSchema, googleCall, GoogleFailure, publishEvent, type EventTransport } from "./google-calendar";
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
      if (result.status === "gone") {
        mapping.generation++;
        mapping.eventId = mappedEventId(owner, calendar, id, mapping.generation);
        mapping.hash = null;
        const retry = await publishEvent(call, calendar, mapping.eventId, work.body, false);
        if (retry.status !== "saved") throw new GoogleFailure(409);
        if (retry.etag) mapping.etag = retry.etag;
        else delete mapping.etag;
      } else if (result.etag) {
        mapping.etag = result.etag;
      } else {
        delete mapping.etag;
      }
      mapping.hash = work.hash;
    }
    if (work.reason === "external-edit") state.lastRepairAt = new Date(now).toISOString();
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

export async function reconcileExternalEvents(
  owner: string, state: CalendarState, records: Parameters<typeof desiredEventBodies>[2],
  call: EventTransport, now = Date.now(),
): Promise<number> {
  if (!state.ready || !state.destination || !Object.keys(state.mappings).length) return 0;
  if (!state.reconcileStartedAt) {
    state.reconcileStartedAt = new Date(now).toISOString();
    const cursor = state.lastReconciledAt ?? state.lastSyncedAt ?? new Date(now - 10000).toISOString();
    const last = Date.parse(cursor) - 1000;
    state.reconcileSince = new Date(Math.max(0, last)).toISOString();
  }
  const query = new URLSearchParams({
    updatedMin: state.reconcileSince ?? new Date(now - 10000).toISOString(),
    showDeleted: "true",
    maxResults: "250",
    fields: "nextPageToken,items(id,etag,status,summary,description,location,start,end,visibility,transparency,reminders,extendedProperties,anyoneCanAddSelf,guestsCanInviteOthers,guestsCanModify,guestsCanSeeOtherGuests,colorId,recurrence,attendees,attachments,conferenceData,source,eventType,workingLocationProperties,focusTimeProperties,outOfOfficeProperties,birthdayProperties)",
  });
  if (state.reconcilePageToken) query.set("pageToken", state.reconcilePageToken);

  let response: Response;
  try { response = await call(`/calendars/${encodeURIComponent(state.destination.id)}/events?${query}`, "GET"); }
  catch { throw new GoogleFailure(503); }
  if ((response.status === 400 || response.status === 410) && state.reconcilePageToken) {
    delete state.reconcilePageToken;
    delete state.reconcileSince;
    delete state.reconcileStartedAt;
    return 0;
  }
  if (!response.ok) throw new GoogleFailure(response.status, response.status === 401);
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new GoogleFailure(502); }
  const parsed = changedGoogleEventsSchema.safeParse(payload);
  if (!parsed.success) throw new GoogleFailure(502);

  const bodies = desiredEventBodies(owner, state, records, now);
  const byEventId = new Map(Object.entries(state.mappings).map(([id, mapping]) => [mapping.eventId, id]));
  let repairs = 0;
  for (const event of parsed.data.items ?? []) {
    const id = event.extendedProperties?.private?.steadySession ?? byEventId.get(event.id);
    if (!id || state.mappings[id]?.eventId !== event.id) continue;
    const mapping = state.mappings[id]!;
    if (event.status !== "cancelled" && !event.etag) throw new GoogleFailure(502);
    // Legacy mappings have no saved ETag. Compare the event with its last
    // published hash so a manual Tortes edit alone is never auto-sent.
    if (!mapping.etag && event.status !== "cancelled" && remoteMatchesPublishedHash(event, mapping.hash ?? "")) {
      mapping.etag = event.etag;
      continue;
    }
    if (event.status !== "cancelled" && mapping.etag === event.etag) continue;
    if (event.etag) mapping.etag = event.etag;
    const body = bodies[id];
    if (!body || !eventNeedsRepair(event, body)) continue;
    queueExternalRepair(state, id, body, now);
    repairs++;
  }

  if (parsed.data.nextPageToken) {
    state.reconcilePageToken = parsed.data.nextPageToken;
  } else {
    state.lastReconciledAt = state.reconcileStartedAt;
    delete state.reconcilePageToken;
    delete state.reconcileSince;
    delete state.reconcileStartedAt;
  }
  return repairs;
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
        await reconcileExternalEvents(ownerId, state, records,
          (path, method, body) => googleCall(ownerId, state, path, method, body));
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
