import { randomUUID } from "node:crypto";
import type {
  BreakStartInput, RoutineInput, RoutineUpdate,
} from "@workspace/api-zod";
import { canClockInJob, sessionJobEdges, sessionJobPath } from "./jobs-model";
import { assertNoOverlap, requireValue, validateSessionTimes, type Records, type SessionRecord, type Snapshot } from "./tracker-records";

type Routine = Snapshot["routines"][number];
type BreakInterval = NonNullable<Records["breakIntervals"]>[number];

export function initializeFocusTracking(records: Records): void {
  records.routines ??= [];
  records.routineProgress ??= [];
  records.breakIntervals ??= [];
  for (const routine of records.routines) {
    if (!records.routineProgress.some(progress => progress.routineId === routine.id)) {
      records.routineProgress.push({ routineId: routine.id, completedBlocks: 0 });
    }
  }
}

export function createFocusRoutine(records: Records, input: RoutineInput): void {
  initializeFocusTracking(records);
  const routine: Routine = {
    ...input,
    name: input.name.trim(),
    id: randomUUID(),
    createdAt: new Date().toISOString(),
  };
  records.routines!.push(routine);
  records.routineProgress!.push({ routineId: routine.id, completedBlocks: 0 });
}

export function updateFocusRoutine(records: Records, id: string, input: RoutineUpdate): void {
  const routine = records.routines?.find(item => item.id === id);
  requireValue(routine, "Work/break routine not found.", 404);
  if (input.name !== undefined) routine.name = input.name.trim();
  if (input.workTargetSeconds !== undefined) routine.workTargetSeconds = input.workTargetSeconds;
  if (input.shortBreakSeconds !== undefined) routine.shortBreakSeconds = input.shortBreakSeconds;
  if (input.longBreakSeconds !== undefined) routine.longBreakSeconds = input.longBreakSeconds;
  if (input.longBreakEveryBlocks !== undefined) routine.longBreakEveryBlocks = input.longBreakEveryBlocks;
}

export function deleteFocusRoutine(records: Records, id: string): void {
  requireValue(records.routines?.some(item => item.id === id), "Work/break routine not found.", 404);
  requireValue(!records.sessions.some(session => !session.end && session.routineId === id),
    "Clock out before deleting the routine used by the active session.");
  requireValue(!(records.breakIntervals ?? []).some(interval => !interval.end && interval.routineId === id),
    "Stop the active break before deleting its routine.");
  records.routines = records.routines!.filter(item => item.id !== id);
  records.routineProgress = (records.routineProgress ?? []).filter(item => item.routineId !== id);
}

export function recordCompletedWorkBlock(records: Records, session: SessionRecord, endedAt: string): void {
  if (!session.routineId || !session.targetSeconds || session.sessionType === "break") return;
  const elapsed = (Date.parse(endedAt) - Date.parse(session.start)) / 1000;
  if (elapsed < session.targetSeconds) return;
  const routine = records.routines?.find(item => item.id === session.routineId);
  if (!routine) return;
  initializeFocusTracking(records);
  const progress = records.routineProgress!.find(item => item.routineId === routine.id)!;
  progress.completedBlocks += 1;
}

export function startBreak(records: Records, input: BreakStartInput, now = new Date()): void {
  initializeFocusTracking(records);
  requireValue(!records.sessions.some(session => !session.end), "Clock out before starting a break.", 409);
  requireValue(!(records.breakIntervals ?? []).some(interval => !interval.end),
    "A break is already running.", 409);
  const nowIso = now.toISOString();
  assertNoOverlap(records, now.getTime(), now.getTime() + 1);

  const routine = input.routineId
    ? records.routines?.find(item => item.id === input.routineId)
    : undefined;
  requireValue(!input.routineId || routine, "Work/break routine not found.", 404);
  requireValue(!routine || input.targetSeconds === undefined,
    "Use the routine’s break target or start a free break with a custom target.");

  const progress = routine
    ? records.routineProgress!.find(item => item.routineId === routine.id)!
    : undefined;
  const longBreakDue = !!routine && progress!.completedBlocks >= routine.longBreakEveryBlocks;
  const targetSeconds = routine
    ? longBreakDue ? routine.longBreakSeconds : routine.shortBreakSeconds
    : input.targetSeconds ?? null;
  let jobSnapshot: Pick<BreakInterval, "jobId"> & {
    jobKind?: SessionRecord["kind"];
    jobGroupId?: string | null;
    jobPath?: string[];
    jobEdges?: Record<string, string[]>;
  } = { jobId: null };
  if (input.jobId) {
    const job = canClockInJob(records, input.jobId);
    const path = sessionJobPath(records, job.id);
    jobSnapshot = {
      jobId: job.id,
      jobKind: job.kind,
      jobGroupId: null,
      jobPath: path,
      jobEdges: sessionJobEdges(records, job.id, path),
    };
  }

  const interval: BreakInterval = {
    id: randomUUID(),
    start: nowIso,
    end: null,
    targetSeconds,
    routineId: routine?.id ?? null,
    routineName: routine?.name ?? null,
    ...jobSnapshot,
    sessionId: null,
  };
  records.breakIntervals!.push(interval);
  if (longBreakDue) progress!.completedBlocks = 0;
}

export function stopBreak(records: Records, expectedActiveBreakId: string, now = new Date()): void {
  const interval = records.breakIntervals?.find(item => !item.end);
  requireValue(interval && interval.id === expectedActiveBreakId,
    "The active break changed in another tab. Refresh before ending it.", 409);
  const end = now.toISOString();
  requireValue(Date.parse(end) > Date.parse(interval.start), "A break must last at least one moment.");

  if (interval.jobId) {
    validateSessionTimes(records, interval.start, end, undefined, interval.id);
    const job = records.jobs?.find(item => item.id === interval.jobId);
    requireValue(job, "The selected break job is no longer available.", 404);
    const session: SessionRecord = {
      id: randomUUID(),
      activityId: job.id,
      start: interval.start,
      end,
      task: "",
      notes: "",
      afterNotes: "",
      noteEntries: [],
      notesRevision: 0,
      source: "timer",
      sessionType: "break",
      routineId: interval.routineId,
      routineName: interval.routineName ?? undefined,
      ...(interval.targetSeconds === null ? {} : { targetSeconds: interval.targetSeconds }),
      kind: interval.jobKind ?? job.kind,
      groupId: interval.jobGroupId ?? null,
      jobPath: interval.jobPath ?? sessionJobPath(records, job.id),
      jobEdges: interval.jobEdges ?? sessionJobEdges(records, job.id),
    };
    records.sessions.push(session);
    interval.sessionId = session.id;
  }
  interval.end = end;
}

export function focusReport(records: Records): Pick<Snapshot, "routines" | "routineProgress" | "breakIntervals" | "activeBreak" | "workBreakInsights"> {
  const breaks = records.breakIntervals ?? [];
  const activeBreak = breaks.find(interval => !interval.end) ?? null;
  const completedWorkTargets = records.sessions.filter(session =>
    !!session.end && !!session.targetSeconds && session.sessionType !== "break");
  const completedBreakTargets = breaks.filter(interval =>
    !!interval.end && interval.targetSeconds !== null);
  return {
    routines: records.routines ?? [],
    routineProgress: records.routineProgress ?? [],
    breakIntervals: breaks.filter(interval => !!interval.end)
      .sort((a, b) => b.start.localeCompare(a.start)),
    activeBreak,
    workBreakInsights: {
      work: overrunSummary(completedWorkTargets.map(session => ({
        target: session.targetSeconds!, actual: (Date.parse(session.end!) - Date.parse(session.start)) / 1000,
      }))),
      breaks: overrunSummary(completedBreakTargets.map(interval => ({
        target: interval.targetSeconds!, actual: (Date.parse(interval.end!) - Date.parse(interval.start)) / 1000,
      }))),
    },
  };
}

function overrunSummary(samples: { target: number; actual: number }[]): Snapshot["workBreakInsights"]["work"] {
  const over = samples.filter(sample => sample.actual > sample.target);
  return {
    sampleCount: samples.length,
    overTargetCount: over.length,
    overTargetRatePercent: samples.length ? over.length / samples.length * 100 : 0,
    averageOverrunSeconds: over.length
      ? over.reduce((sum, sample) => sum + sample.actual - sample.target, 0) / over.length
      : 0,
  };
}

