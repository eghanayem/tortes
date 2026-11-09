import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceRoutine, createFocusRoutine, focusReport, initializeFocusTracking,
  recordCompletedWorkBlock, startBreak, stopBreak,
} from "./focus-routines";
import { initializeDefaultBreakJob, syncJobActivities } from "./jobs-model";
import { initialRecords, type SessionRecord, type Snapshot } from "./tracker-records";

function createJob(records: ReturnType<typeof initialRecords>, id = "job-break"): Snapshot["jobs"][number] {
  const job: Snapshot["jobs"][number] = {
    id, name: "Break", description: "", color: "#4E9C96", kind: "focused",
    parentId: null, parentIds: [], trackDirect: true, clockInEnabled: true,
    goalMode: "all", createdAt: new Date(Date.now() - 60_000).toISOString(), archivedAt: null,
  };
  records.jobs!.push(job);
  syncJobActivities(records);
  return job;
}

function createWorkJob(records: ReturnType<typeof initialRecords>, id: string, name: string): Snapshot["jobs"][number] {
  const job: Snapshot["jobs"][number] = {
    id, name, description: "", color: "#315A87", kind: "focused",
    parentId: null, parentIds: [], trackDirect: true, clockInEnabled: true,
    goalMode: "all", createdAt: new Date(Date.now() - 60_000).toISOString(), archivedAt: null,
  };
  records.jobs!.push(job);
  syncJobActivities(records);
  return job;
}

function workSession(id: string, routineId: string, start: string, end: string, targetSeconds: number): SessionRecord {
  return {
    id, activityId: "job-break", start, end, task: "", notes: "", kind: "focused", groupId: null,
    source: "timer", sessionType: "work", routineId, routineName: "Focus", targetSeconds,
  };
}

test("default Break job seeds once and respects an existing job", () => {
  const records = initialRecords("UTC");
  initializeDefaultBreakJob(records);
  const seededId = records.jobs![0]!.id;
  assert.equal(records.jobs![0]!.name, "Break");
  assert.match(records.jobs![0]!.description ?? "", /rest, recharge/);

  records.jobs = [];
  initializeDefaultBreakJob(records);
  assert.equal(records.jobs!.length, 0);
  assert.equal(records.defaultBreakJobSeeded, true);

  const other = initialRecords("UTC");
  createJob(other);
  initializeDefaultBreakJob(other);
  assert.equal(other.jobs!.length, 1);
  assert.equal(other.jobs![0]!.id, "job-break");
  assert.notEqual(seededId, "job-break");
});

test("work targets advance routine progress and long breaks reset it", () => {
  const records = initialRecords("UTC");
  createJob(records);
  initializeFocusTracking(records);
  createFocusRoutine(records, {
    name: "Short focus",
    workTargetSeconds: 60,
    shortBreakSeconds: 120,
    longBreakSeconds: 600,
    longBreakEveryBlocks: 2,
  });
  const routine = records.routines![0]!;
  const progress = records.routineProgress![0]!;
  const start = new Date(Date.now() - 180_000).toISOString();
  const end = new Date(Date.now() - 60_000).toISOString();
  const first = workSession("work-1", routine.id, start, end, routine.workTargetSeconds);
  recordCompletedWorkBlock(records, first, end);
  assert.equal(progress.completedBlocks, 1);

  startBreak(records, { routineId: routine.id }, new Date(Date.now() - 30_000));
  assert.equal(records.breakIntervals![0]!.targetSeconds, 120);
  stopBreak(records, records.breakIntervals![0]!.id);

  const second = workSession("work-2", routine.id, start, end, routine.workTargetSeconds);
  recordCompletedWorkBlock(records, second, end);
  assert.equal(progress.completedBlocks, 2);
  startBreak(records, { routineId: routine.id });
  assert.equal(records.breakIntervals![1]!.targetSeconds, 600);
  assert.equal(progress.completedBlocks, 0);
});

test("untargeted breaks stay unassigned; attributed breaks create one job session", () => {
  const records = initialRecords("UTC");
  const job = createJob(records);
  initializeFocusTracking(records);
  startBreak(records, { targetSeconds: 60 }, new Date(Date.now() - 600_000));
  const active = records.breakIntervals![0]!;
  stopBreak(records, active.id, new Date(Date.now() - 420_000));

  assert.equal(records.sessions.length, 0);
  assert.equal(focusReport(records).workBreakInsights.breaks.overTargetCount, 1);
  assert.equal(focusReport(records).workBreakInsights.breaks.averageOverrunSeconds >= 120, true);

  const secondStart = new Date(Date.now() - 300_000);
  startBreak(records, { targetSeconds: 60, jobId: job.id }, secondStart);
  const attributed = records.breakIntervals![1]!;
  stopBreak(records, attributed.id);
  assert.equal(records.sessions.length, 1);
  assert.equal(records.sessions[0]!.sessionType, "break");
  assert.equal(attributed.sessionId, records.sessions[0]!.id);
  assert.equal(focusReport(records).workBreakInsights.work.sampleCount, 0);
  assert.equal(focusReport(records).workBreakInsights.breaks.sampleCount, 2);
});

test("break timer cannot overlap work or a second break", () => {
  const records = initialRecords("UTC");
  initializeFocusTracking(records);
  const active: SessionRecord = {
    id: "active-work", activityId: "job-break", start: new Date().toISOString(), end: null,
    task: "", notes: "", kind: "focused", groupId: null, source: "timer",
  };
  records.sessions.push(active);
  assert.throws(() => startBreak(records, {}), /Clock out before starting a break/);
  records.sessions = [];

  startBreak(records, {});
  assert.throws(() => startBreak(records, {}), /A break is already running/);
});

test("ordered routines manually advance work to attributed break and the next job", () => {
  const records = initialRecords("UTC");
  const breakJob = createJob(records);
  records.defaultBreakJobId = breakJob.id;
  const math = createWorkJob(records, "math", "Math");
  const chemistry = createWorkJob(records, "chemistry", "Chemistry");
  initializeFocusTracking(records);
  createFocusRoutine(records, {
    name: "Study block",
    jobId: math.id,
    blocks: [
      { kind: "work", jobId: math.id, targetSeconds: 60 },
      { kind: "break", jobId: null, targetSeconds: 30 },
      { kind: "work", jobId: chemistry.id, targetSeconds: 120 },
    ],
    countBreaksTowardBreakJob: true,
    workTargetSeconds: 60,
    shortBreakSeconds: 60,
    longBreakSeconds: 120,
    longBreakEveryBlocks: 4,
  });
  const routine = records.routines![0]!;
  const start = new Date(Date.now() - 90_000);
  records.sessions.push({
    id: "routine-work-1", activityId: math.id, start: start.toISOString(), end: null,
    task: "", notes: "", afterNotes: "", noteEntries: [], notesRevision: 0,
    source: "timer", sessionType: "work", routineId: routine.id, routineName: routine.name,
    routineBlockIndex: 0, targetSeconds: 60, kind: "focused", groupId: null,
    jobPath: [math.id], jobEdges: { [math.id]: [] },
  });

  const workEnd = new Date(Date.now() - 30_000);
  advanceRoutine(records, routine.id, { expectedActiveId: "routine-work-1", afterNotes: "Finished the exercise." }, workEnd);
  const breakInterval = records.breakIntervals![0]!;
  assert.equal(breakInterval.targetSeconds, 30);
  assert.equal(breakInterval.jobId, breakJob.id);
  assert.equal(records.sessions[0]!.end, workEnd.toISOString());
  assert.equal(records.sessions[0]!.afterNotes, "Finished the exercise.");
  assert.equal(records.routineProgress![0]!.nextBlockIndex, 2);
  assert.throws(() => advanceRoutine(records, routine.id, { expectedActiveId: "routine-work-1" }), /active session changed/);

  const breakEnd = new Date(Date.now() - 1_000);
  advanceRoutine(records, routine.id, { expectedActiveBreakId: breakInterval.id }, breakEnd);
  assert.equal(breakInterval.end, breakEnd.toISOString());
  assert.ok(breakInterval.sessionId);
  assert.equal(records.sessions[1]!.sessionType, "break");
  assert.equal(records.sessions[2]!.activityId, chemistry.id);
  assert.equal(records.sessions[2]!.routineBlockIndex, 2);
  assert.equal(records.sessions[2]!.targetSeconds, 120);
});

test("ordered routine breaks are separate from job time by default", () => {
  const records = initialRecords("UTC");
  const job = createWorkJob(records, "reading", "Reading");
  initializeFocusTracking(records);
  createFocusRoutine(records, {
    name: "Reading and pause",
    jobId: job.id,
    blocks: [
      { kind: "work", jobId: job.id, targetSeconds: 60 },
      { kind: "break", jobId: null, targetSeconds: 60 },
    ],
    workTargetSeconds: 60,
    shortBreakSeconds: 60,
    longBreakSeconds: 120,
    longBreakEveryBlocks: 4,
  });
  const routine = records.routines![0]!;
  records.sessions.push({
    id: "routine-work", activityId: job.id, start: new Date(Date.now() - 60_000).toISOString(),
    end: null, task: "", notes: "", afterNotes: "", noteEntries: [], notesRevision: 0,
    source: "timer", sessionType: "work", routineId: routine.id, routineName: routine.name,
    routineBlockIndex: 0, targetSeconds: 60, kind: "focused", groupId: null,
    jobPath: [job.id], jobEdges: { [job.id]: [] },
  });

  advanceRoutine(records, routine.id, { expectedActiveId: "routine-work" }, new Date(Date.now() - 1_000));
  assert.equal(records.breakIntervals![0]!.jobId, null);
  assert.equal(records.breakIntervals![0]!.sessionId, null);
  assert.equal(records.routineProgress![0]!.completedBlocks, 0);
});
