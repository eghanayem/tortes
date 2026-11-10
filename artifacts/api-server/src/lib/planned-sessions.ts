import type { PlannedSessionRecord, Records, SessionRecord } from "./tracker-records";
import { assertNoOverlap, requireValue, TrackerError } from "./tracker-records";
import { sessionJobEdges, sessionJobPath } from "./jobs-model";
import { notesProjection, validateNotes } from "./session-notes";
import { effectiveLocation, plannedLocation } from "./location-model";

export function validatePlanRange(start: string, end: string, now = Date.now(), allowFuture = true): void {
  const begin = Date.parse(start), finish = Date.parse(end);
  requireValue(Number.isFinite(begin) && Number.isFinite(finish), "Enter valid start and end times.");
  requireValue(begin >= Date.UTC(2000, 0, 1), "Planned start must be in 2000 or later.");
  requireValue(finish > begin, "End time must be after start time.");
  requireValue((finish - begin) / 60000 <= 525600, "A planned event cannot be longer than one year.");
  if (!allowFuture) requireValue(finish <= now, "A reviewed session must end in the past.");
}

export function assertNoPlannedOverlap(records: Records, start: number, end: number, excludeId?: string): void {
  requireValue(!(records.plannedSessions ?? []).some(plan =>
    plan.id !== excludeId && ["planned", "needs_review"].includes(plan.status) &&
    Date.parse(plan.start) < end && Date.parse(plan.end) > start),
  "This time overlaps another planned event. Correct the existing plan first.", 409);
}

function createSession(records: Records, plan: PlannedSessionRecord, jobId: string, name: string,
  start: string, end: string, noteEntries: PlannedSessionRecord["noteEntries"],
  location: SessionRecord["location"], now: number): SessionRecord {
  validatePlanRange(start, end, now, false);
  const begin = Date.parse(start), finish = Date.parse(end);
  assertNoOverlap(records, begin, finish);
  assertNoPlannedOverlap(records, begin, finish, plan.id);
  const activity = records.jobs?.find(item => item.id === jobId) ?? records.activities.find(item => item.id === jobId);
  requireValue(activity, "The job for this planned session no longer exists.", 404);
  validateNotes(noteEntries);
  const session: SessionRecord = {
    // Reuse the plan's ID so a published future event is updated in place
    // when it becomes an actual session instead of being duplicated.
    id: plan.id,
    activityId: activity.id,
    start: new Date(begin).toISOString(),
    end: new Date(finish).toISOString(),
    task: name,
    notes: "",
    afterNotes: "",
    noteEntries: structuredClone(noteEntries),
    notesRevision: 0,
    kind: activity.kind,
    groupId: null,
    source: plan.kind === "schedule" ? "scheduled" : "planned",
    scheduleId: plan.scheduleId,
    plannedSessionId: plan.id,
    publishToCalendar: plan.publishToCalendar,
    location,
    ...(plan.occurrenceIndex === null ? {} : { scheduleOccurrenceIndex: plan.occurrenceIndex }),
    jobPath: sessionJobPath(records, activity.id),
    jobEdges: sessionJobEdges(records, activity.id),
  };
  notesProjection(session);
  records.sessions.push(session);
  return session;
}

export function savePlannedSession(
  records: Records,
  plan: PlannedSessionRecord,
  status: "confirmed" | "auto_saved",
  correction?: {
    jobId: string;
    name: string;
    start: string;
    end: string;
    noteEntries: PlannedSessionRecord["noteEntries"];
    location?: PlannedSessionRecord["location"];
  },
  now = Date.now(),
): SessionRecord {
  const jobId = correction?.jobId ?? plan.jobId;
  const name = correction?.name ?? plan.name;
  const start = correction?.start ?? plan.start;
  const end = correction?.end ?? plan.end;
  const noteEntries = correction?.noteEntries ?? plan.noteEntries;
  const location = correction?.location !== undefined
    ? effectiveLocation(records, jobId, correction.location)
    : plannedLocation(records, plan);
  const session = createSession(records, plan, jobId, name, start, end, noteEntries, location, now);
  plan.jobId = jobId;
  plan.name = name;
  plan.start = session.start;
  plan.end = session.end!;
  plan.noteEntries = structuredClone(noteEntries);
  plan.location = structuredClone(session.location ?? null);
  delete plan.useJobDefaultLocation;
  plan.status = status;
  plan.sessionId = session.id;
  plan.lastIssue = null;
  return session;
}

export function materializePlannedSessions(records: Records, now = Date.now()): void {
  records.plannedSessions ??= [];
  for (const plan of records.plannedSessions) {
    plan.publishToCalendar ??= true;
    if (!["planned", "needs_review"].includes(plan.status) || Date.parse(plan.end) > now) continue;
    const schedule = plan.scheduleId
      ? records.schedules?.find(item => item.id === plan.scheduleId)
      : undefined;
    const askForReview = plan.kind === "schedule"
      ? schedule?.askForReview ?? plan.askForReview
      : plan.askForReview;
    if (askForReview) {
      plan.status = "needs_review";
      plan.askForReview = true;
      continue;
    }
    try {
      savePlannedSession(records, plan, "auto_saved", undefined, now);
    } catch (error) {
      if (!(error instanceof TrackerError)) throw error;
      plan.status = "skipped_conflict";
      plan.lastIssue = error.message;
      if (schedule) {
        schedule.skipped++;
        schedule.lastIssue = `Skipped ${new Date(Date.parse(plan.start)).toISOString()}: ${error.message}`;
      }
    }
  }
}

export function recordPlannedSession(records: Records, plan: PlannedSessionRecord): void {
  records.plannedSessions ??= [];
  records.plannedSessions.push(plan);
}
