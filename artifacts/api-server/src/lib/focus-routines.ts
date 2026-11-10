import { randomUUID } from "node:crypto";
import type {
  BreakStartInput, RoutineAdvanceInput, RoutineInput, RoutineUpdate,
} from "@workspace/api-zod";
import { canClockInJob, sessionJobEdges, sessionJobPath } from "./jobs-model";
import { effectiveLocation } from "./location-model";
import { activityById, assertNoOverlap, checkName, requireValue, validateSessionTimes, type Records, type SessionRecord, type Snapshot } from "./tracker-records";
import { appendAfterNotes, type Note } from "./session-notes";

type Routine = Snapshot["routines"][number];
type RoutineBlock = NonNullable<Routine["blocks"]>[number];
type BreakInterval = NonNullable<Records["breakIntervals"]>[number];

export function initializeFocusTracking(records: Records): void {
  records.routines ??= [];
  records.routineProgress ??= [];
  records.breakIntervals ??= [];
  for (const routine of records.routines) {
    routine.blocks ??= [];
    routine.jobId ??= null;
    routine.countBreaksTowardBreakJob ??= false;
    let progress = records.routineProgress.find(item => item.routineId === routine.id);
    if (!progress) {
      progress = { routineId: routine.id, completedBlocks: 0, nextBlockIndex: 0 };
      records.routineProgress.push(progress);
    } else if (progress.nextBlockIndex === undefined) progress.nextBlockIndex = 0;
    progress.nextBlockIndex = routine.blocks.length
      ? progress.nextBlockIndex % routine.blocks.length
      : 0;
  }
}

export function createFocusRoutine(records: Records, input: RoutineInput): void {
  initializeFocusTracking(records);
  const config = routineConfig(records, input.jobId ?? null, input.blocks ?? [], input.countBreaksTowardBreakJob ?? false);
  const workTargetSeconds = config.blocks.find(block => block.kind === "work")?.targetSeconds ?? input.workTargetSeconds;
  const routine: Routine = {
    ...input,
    ...config,
    workTargetSeconds,
    name: checkName(input.name),
    id: randomUUID(),
    createdAt: new Date().toISOString(),
  };
  records.routines!.push(routine);
  records.routineProgress!.push({ routineId: routine.id, completedBlocks: 0, nextBlockIndex: 0 });
}

export function updateFocusRoutine(records: Records, id: string, input: RoutineUpdate): void {
  const routine = records.routines?.find(item => item.id === id);
  requireValue(routine, "Work/break routine not found.", 404);
  initializeFocusTracking(records);
  const blocks = input.blocks ?? routine.blocks ?? [];
  const jobId = input.jobId === undefined ? routine.jobId ?? null : input.jobId;
  const countBreaksTowardBreakJob = input.countBreaksTowardBreakJob ?? routine.countBreaksTowardBreakJob ?? false;
  const hasActiveInterval = records.sessions.some(session => !session.end && session.routineId === id) ||
    (records.breakIntervals ?? []).some(interval => !interval.end && interval.routineId === id);
  const sequenceChanged = JSON.stringify(blocks) !== JSON.stringify(routine.blocks ?? []) ||
    jobId !== (routine.jobId ?? null) ||
    countBreaksTowardBreakJob !== (routine.countBreaksTowardBreakJob ?? false);
  requireValue(!hasActiveInterval || !sequenceChanged,
    "Stop the active routine block before changing its jobs, order, or break attribution.", 409);
  const config = routineConfig(records, jobId, blocks, countBreaksTowardBreakJob);
  routine.jobId = config.jobId;
  routine.blocks = config.blocks;
  routine.countBreaksTowardBreakJob = config.countBreaksTowardBreakJob;
  if (input.name !== undefined) routine.name = checkName(input.name);
  const firstWorkTarget = config.blocks.find(block => block.kind === "work")?.targetSeconds;
  if (firstWorkTarget !== undefined) routine.workTargetSeconds = firstWorkTarget;
  else if (input.workTargetSeconds !== undefined) routine.workTargetSeconds = input.workTargetSeconds;
  if (input.shortBreakSeconds !== undefined) routine.shortBreakSeconds = input.shortBreakSeconds;
  if (input.longBreakSeconds !== undefined) routine.longBreakSeconds = input.longBreakSeconds;
  if (input.longBreakEveryBlocks !== undefined) routine.longBreakEveryBlocks = input.longBreakEveryBlocks;
  const progress = records.routineProgress!.find(item => item.routineId === id)!;
  progress.nextBlockIndex = config.blocks.length ? progress.nextBlockIndex % config.blocks.length : 0;
}

function routineConfig(
  records: Records, jobId: string | null, blocks: RoutineBlock[], countBreaksTowardBreakJob: boolean,
): { jobId: string | null; blocks: RoutineBlock[]; countBreaksTowardBreakJob: boolean } {
  if (blocks.length) {
    requireValue(jobId, "Choose the job that owns this routine.");
    canClockInJob(records, jobId);
    requireValue(blocks[0]?.kind === "work", "A routine must start with a work block.");
    requireValue(!blocks.some((block, index) => block.kind === "break" && blocks[index + 1]?.kind === "break"),
      "Add a work block between break blocks.");
    for (const block of blocks) {
      if (block.kind === "work") {
        requireValue(!!block.jobId, "Choose a job for every work block.");
        canClockInJob(records, block.jobId!);
      } else {
        requireValue(block.jobId === null, "Break blocks cannot be assigned to a work job.");
      }
    }
  }
  requireValue(!countBreaksTowardBreakJob || blocks.some(block => block.kind === "break"),
    "Add a break block before attributing breaks to the Break job.");
  return { jobId, blocks, countBreaksTowardBreakJob };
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
  requireValue(!routine?.blocks?.length, "Use the routine’s Next block control to start an ordered break.", 409);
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
      location: effectiveLocation(records, job.id, undefined),
      source: "timer",
      sessionType: "break",
      routineId: interval.routineId,
      routineName: interval.routineName ?? undefined,
      routineBlockIndex: interval.routineBlockIndex,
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

function beginRoutineWork(records: Records, routine: Routine, block: RoutineBlock, blockIndex: number, now: Date): void {
  requireValue(block.kind === "work" && block.jobId, "The next routine block is not a work block.");
  const clockableJob = canClockInJob(records, block.jobId);
  const job = activityById(records, clockableJob.id);
  const path = sessionJobPath(records, job.id);
  const session: SessionRecord = {
    id: randomUUID(),
    activityId: job.id,
    start: now.toISOString(),
    end: null,
    task: "",
    notes: "",
    afterNotes: "",
    noteEntries: [],
    notesRevision: 0,
    source: "timer",
    sessionType: "work",
    routineId: routine.id,
    routineName: routine.name,
    routineBlockIndex: blockIndex,
    targetSeconds: block.targetSeconds,
    location: effectiveLocation(records, job.id, undefined),
    kind: job.kind,
    groupId: job.groupId ?? null,
    jobPath: path,
    jobEdges: sessionJobEdges(records, job.id, path),
  };
  records.sessions.push(session);
}

function startRoutineBreak(records: Records, routine: Routine, block: RoutineBlock, blockIndex: number, now: Date): void {
  requireValue(block.kind === "break", "The next routine block is not a break.");
  let jobSnapshot: Pick<BreakInterval, "jobId"> & {
    jobKind?: SessionRecord["kind"];
    jobGroupId?: string | null;
    jobPath?: string[];
    jobEdges?: Record<string, string[]>;
  } = { jobId: null };
  if (routine.countBreaksTowardBreakJob) {
    const breakJobId = records.defaultBreakJobId ??
      records.jobs?.find(job => job.name.trim().toLocaleLowerCase() === "break")?.id;
    requireValue(breakJobId, "The default Break job is unavailable. Restore it or turn off break attribution.", 409);
    records.defaultBreakJobId = breakJobId;
    const job = canClockInJob(records, breakJobId);
    const path = sessionJobPath(records, job.id);
    jobSnapshot = {
      jobId: job.id,
      jobKind: job.kind,
      jobGroupId: null,
      jobPath: path,
      jobEdges: sessionJobEdges(records, job.id, path),
    };
  }
  records.breakIntervals!.push({
    id: randomUUID(),
    start: now.toISOString(),
    end: null,
    targetSeconds: block.targetSeconds,
    routineId: routine.id,
    routineName: routine.name,
    routineBlockIndex: blockIndex,
    ...jobSnapshot,
    sessionId: null,
  });
}

export function advanceRoutine(
  records: Records, id: string, input: RoutineAdvanceInput, now = new Date(),
): void {
  initializeFocusTracking(records);
  const routine = records.routines?.find(item => item.id === id);
  requireValue(routine, "Work/break routine not found.", 404);
  const blocks = routine.blocks ?? [];
  requireValue(blocks.length > 0, "This routine has no ordered blocks.", 409);
  const advancingWork = !!input.expectedActiveId;
  const advancingBreak = !!input.expectedActiveBreakId;
  requireValue(advancingWork !== advancingBreak, "Choose the current work session or break timer.");
  const progress = records.routineProgress!.find(item => item.routineId === id)!;
  const nowIso = now.toISOString();

  if (advancingWork) {
    const session = records.sessions.find(item => !item.end);
    requireValue(session && session.id === input.expectedActiveId,
      "The active session changed in another tab. Refresh before advancing.", 409);
    requireValue(!(records.breakIntervals ?? []).some(item => !item.end),
      "Stop the active break before advancing the routine.", 409);
    const currentIndex = session.routineBlockIndex;
    requireValue(session.routineId === id && currentIndex !== undefined &&
      blocks[currentIndex]?.kind === "work" && progress.nextBlockIndex === currentIndex,
    "The active session is not the current block of this routine.", 409);
    assertNoOverlap(records, now.getTime(), now.getTime() + 1, session.id);
    appendAfterNotes(session, input.afterNoteEntries as Note[] | undefined, input.afterNotes);
    recordCompletedWorkBlock(records, session, nowIso);
    session.end = nowIso;
    const nextIndex = (currentIndex + 1) % blocks.length;
    const nextBlock = blocks[nextIndex]!;
    if (nextBlock.kind === "work") {
      progress.nextBlockIndex = nextIndex;
      beginRoutineWork(records, routine, nextBlock, nextIndex, now);
    } else {
      progress.nextBlockIndex = (nextIndex + 1) % blocks.length;
      startRoutineBreak(records, routine, nextBlock, nextIndex, now);
    }
    return;
  }

  const interval = records.breakIntervals?.find(item => !item.end);
  requireValue(interval && interval.id === input.expectedActiveBreakId,
    "The active break changed in another tab. Refresh before advancing.", 409);
  requireValue(!records.sessions.some(item => !item.end),
    "Clock out before advancing the routine.", 409);
  const currentIndex = interval.routineBlockIndex;
  requireValue(interval.routineId === id && currentIndex !== undefined &&
    blocks[currentIndex]?.kind === "break" &&
    progress.nextBlockIndex === (currentIndex + 1) % blocks.length,
  "The active break is not the current block of this routine.", 409);
  assertNoOverlap(records, now.getTime(), now.getTime() + 1, undefined, interval.id);
  stopBreak(records, interval.id, now);
  const nextIndex = (currentIndex + 1) % blocks.length;
  progress.nextBlockIndex = nextIndex;
  const nextBlock = blocks[nextIndex]!;
  if (nextBlock.kind === "work") beginRoutineWork(records, routine, nextBlock, nextIndex, now);
  else startRoutineBreak(records, routine, nextBlock, nextIndex, now);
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

