import { db, calendarAccounts, trackerWorkspaces } from "@workspace/db";
import { eq } from "drizzle-orm";
import { accountWorkspaceId } from "./account-identity";
import { initialRecords, type Records } from "./tracker-records";
import { migrateJobs, upgradeJobModel } from "./jobs-model";
import { initialCalendar, normalizeNotes, type CalendarState } from "./calendar-model";
import { GoogleFailure } from "./google-calendar";

export async function readAccountRecords(ownerId: string) {
  const id = accountWorkspaceId(ownerId);
  await db.insert(trackerWorkspaces).values({ id, ownerId, records: initialRecords("UTC") }).onConflictDoNothing();
  const [workspace] = await db.select().from(trackerWorkspaces).where(eq(trackerWorkspaces.id, id));
  const records = workspace.records as Records;
  migrateJobs(records); upgradeJobModel(records); normalizeNotes(records);
  return { records, modified: workspace.updatedAt };
}
export async function withCalendar<T>(ownerId: string, fn: (state: CalendarState, feedHash: string | null) => Promise<T> | T): Promise<T> {
  // A separate calendar row serializes grants and delivery, without holding the
  // timer/history row lock across Google requests.
  const outcome = await db.transaction(async tx => {
    await tx.insert(calendarAccounts).values({ ownerId, state: initialCalendar() }).onConflictDoNothing();
    const [row] = await tx.select().from(calendarAccounts).where(eq(calendarAccounts.ownerId, ownerId)).for("update");
    const state = row.state as CalendarState;
    let result: T | undefined, error: unknown;
    try { result = await fn(state, row.feedHash); }
    catch (caught) {
      error = caught;
      if (caught instanceof GoogleFailure) {
        state.lastError = caught.message;
        if (caught.authorization) { state.needsReauth = true; state.accessExpires = 0; }
      }
    }
    await tx.update(calendarAccounts).set({ state, updatedAt: new Date() }).where(eq(calendarAccounts.ownerId, ownerId));
    return { result, error };
  });
  if (outcome.error) throw outcome.error;
  return outcome.result as T;
}
