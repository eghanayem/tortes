import { createHash } from "node:crypto";
import { db, trackerWorkspaces } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import type { PlannedSessionRecord, Records } from "./tracker-records";
import { canClockInJob, migrateJobs, syncJobActivities, upgradeJobModel } from "./jobs-model";
import { occurrence } from "./recurrence";
import { logger } from "./logger";
import { migrateRecordNotes } from "./session-notes";
import { scheduleCutoff } from "./schedule-ending";
import { assertNoPlannedOverlap, materializePlannedSessions, recordPlannedSession } from "./planned-sessions";
import { assertNoOverlap, TrackerError } from "./tracker-records";

// The cursor advances atomically with each persisted occurrence so review
// queues and auto-saved sessions cannot be duplicated on retry.
export function materializeSchedules(records: Records, now = Date.now()): void {
  migrateRecordNotes(records);
  records.plannedSessions ??= [];
  for (const plan of records.plannedSessions) plan.publishToCalendar ??= true;
  for (const schedule of records.schedules ?? []) {
    schedule.askForReview ??= true;
    schedule.publishToCalendar ??= true;
    schedule.publishOverrides ??= {};
    schedule.cancelledOccurrences ??= [];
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
      if (schedule.cancelledOccurrences.includes(index)) {
        index++;
        continue;
      }
      const end = start + schedule.durationMinutes * 60000;
      if (end > now) break;
      const id = createHash("sha256").update(`${schedule.id}:${index}`).digest("hex");
      const publishToCalendar = schedule.publishOverrides[String(index)] ?? schedule.publishToCalendar;
      const existingPlan = records.plannedSessions.find(plan =>
        plan.scheduleId === schedule.id && plan.occurrenceIndex === index);
      const existingSession = records.sessions.find(session => session.id === id);
      if (!existingPlan && existingSession) {
        const plan: PlannedSessionRecord = {
          id, kind: "schedule", jobId: job.id, name: schedule.name,
          start: new Date(start).toISOString(), end: new Date(end).toISOString(),
          noteEntries: structuredClone(schedule.noteEntries ?? []),
          askForReview: schedule.askForReview, publishToCalendar, status: "auto_saved",
          scheduleId: schedule.id, occurrenceIndex: index, sessionId: existingSession.id,
          createdAt: new Date(now).toISOString(), lastIssue: null,
        };
        recordPlannedSession(records, plan);
      } else if (!existingPlan) {
        const plan: PlannedSessionRecord = {
          id, kind: "schedule", jobId: job.id, name: schedule.name,
          start: new Date(start).toISOString(), end: new Date(end).toISOString(),
          noteEntries: structuredClone(schedule.noteEntries ?? []),
          askForReview: schedule.askForReview, publishToCalendar, status: "planned",
          scheduleId: schedule.id, occurrenceIndex: index, sessionId: null,
          createdAt: new Date(now).toISOString(), lastIssue: null,
        };
        try {
          assertNoOverlap(records, start, end);
          assertNoPlannedOverlap(records, start, end);
          recordPlannedSession(records, plan);
        } catch (error) {
          if (!(error instanceof TrackerError)) throw error;
          plan.status = "skipped_conflict";
          plan.lastIssue = error.message;
          schedule.skipped++;
          schedule.lastIssue = `Skipped ${new Date(start).toISOString()}: ${error.message}`;
          recordPlannedSession(records, plan);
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
    // Process enabled schedules and due one-off plans under the same workspace
    // lock used by interactive corrections.
    const workspaces = await db.select({ id: trackerWorkspaces.id }).from(trackerWorkspaces)
      .where(sql`jsonb_path_exists(${trackerWorkspaces.records}, '$.schedules[*] ? (@.enabled == true && (!(exists(@.exhausted)) || @.exhausted == false))')
        OR jsonb_path_exists(${trackerWorkspaces.records}, '$.plannedSessions[*] ? (@.status == "planned")')`);
    for (const { id } of workspaces) {
      await db.transaction(async tx => {
        const [workspace] = await tx.select().from(trackerWorkspaces).where(eq(trackerWorkspaces.id, id)).for("update");
        if (!workspace) return;
        const records = workspace.records as Records;
        migrateJobs(records); upgradeJobModel(records); syncJobActivities(records);
        materializeSchedules(records);
        materializePlannedSessions(records);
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
