import { createHash } from "node:crypto";
import { db, trackerWorkspaces } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import type { Records, SessionRecord } from "./tracker-records";
import { canClockInJob, sessionJobPath, sessionJobEdges, migrateJobs, syncJobActivities, upgradeJobModel } from "./jobs-model";
import { occurrence } from "./recurrence";
import { logger } from "./logger";
import { migrateRecordNotes, notesProjection } from "./session-notes";
import { scheduleCutoff } from "./schedule-ending";

// The cursor is advanced in the same locked transaction as every generated
// session. Deleted/corrected generated sessions are never regenerated.
export function materializeSchedules(records: Records, now = Date.now()): void {
  migrateRecordNotes(records);
  for (const schedule of records.schedules ?? []) {
    if (!schedule.enabled) continue;
    const cutoff = scheduleCutoff(schedule);
    schedule.exhausted = Date.parse(schedule.nextStart) > cutoff;
    if (schedule.exhausted) continue;
    try { canClockInJob(records, schedule.jobId); }
    catch {
      schedule.enabled = false;
      schedule.lastIssue = "Paused: this job no longer permits scheduled time tracking.";
      continue;
    }
    const job = records.jobs!.find(j => j.id === schedule.jobId)!;
    let index = records.scheduleCursors?.[schedule.id] ?? 0;
    let iterations = 0;
    while (iterations++ < 10000) {
      const start = occurrence(schedule.every, index, schedule.timezone);
      if (start > cutoff) break;
      const end = start + schedule.durationMinutes * 60000;
      if (end > now) break;
      const id = createHash("sha256").update(`${schedule.id}:${index}`).digest("hex");
      if (!records.sessions.some(s => s.id === id)) {
        const conflict = records.sessions.some(s => Date.parse(s.start) < end &&
          (s.end ? Date.parse(s.end) : Infinity) > start);
        if (conflict) {
          schedule.skipped++;
          schedule.lastIssue = `Skipped ${new Date(start).toISOString()}: overlaps a recorded or running session.`;
        } else {
          const session: SessionRecord = {
          id, activityId: job.id, start: new Date(start).toISOString(), end: new Date(end).toISOString(),
          task: schedule.name, notes: schedule.notes, afterNotes: "", source: "scheduled",
          scheduleId: schedule.id, kind: job.kind, groupId: null, jobPath: sessionJobPath(records, job.id),
          jobEdges: sessionJobEdges(records, job.id),
          noteEntries: structuredClone(schedule.noteEntries ?? []), notesRevision: 0,
          };
          notesProjection(session);
          records.sessions.push(session);
        }
      }
      index++;
    }
    (records.scheduleCursors ??= {})[schedule.id] = index;
    schedule.nextStart = new Date(occurrence(schedule.every, index, schedule.timezone)).toISOString();
    schedule.exhausted = Date.parse(schedule.nextStart) > cutoff;
  }
}

let running = false;
export async function processScheduledWorkspaces(): Promise<void> {
  if (running) return;
  running = true;
  try {
    // Only workspaces with enabled schedules. The per-workspace row lock also
    // coordinates multiple server instances and interactive manual corrections.
    const workspaces = await db.select({ id: trackerWorkspaces.id }).from(trackerWorkspaces)
      .where(sql`jsonb_path_exists(${trackerWorkspaces.records}, '$.schedules[*] ? (@.enabled == true && (!(exists(@.exhausted)) || @.exhausted == false))')`);
    for (const { id } of workspaces) {
      await db.transaction(async tx => {
        const [workspace] = await tx.select().from(trackerWorkspaces).where(eq(trackerWorkspaces.id, id)).for("update");
        if (!workspace) return;
        const records = workspace.records as Records;
        migrateJobs(records); upgradeJobModel(records); syncJobActivities(records);
        materializeSchedules(records);
        await tx.update(trackerWorkspaces).set({ records, updatedAt: new Date() }).where(eq(trackerWorkspaces.id, id));
      });
    }
  } catch (error) { logger.error({ err: error }, "Scheduled sessions could not be processed"); }
  finally { running = false; }
}
export function startScheduleWorker(): void {
  void processScheduledWorkspaces();
  setInterval(() => void processScheduledWorkspaces(), 30000).unref();
}
