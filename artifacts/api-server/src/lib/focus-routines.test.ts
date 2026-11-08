import assert from "node:assert/strict";
import test from "node:test";
import { createFocusRoutine, focusReport, initializeFocusTracking, recordCompletedWorkBlock, startBreak, stopBreak } from "./focus-routines";
import { initializeDefaultBreakJob } from "./jobs-model";
import { initialRecords, type SessionRecord, type Snapshot } from "./tracker-records";

function createJob(records: ReturnType<typeof initialRecords>, id = "job-break"): Snapshot["jobs"][number] {
  const job: Snapshot["jobs"][number] = {
    id, name: "Break", description: "", color: "#4E9C96", kind: "focused",
    parentId: null, parentIds: [], trackDirect: true, clockInEnabled: true,
    goalMode: "all", createdAt: new Date(Date.now() - 60_000).toISOString(), archivedAt: null,
  };
  records.jobs!.push(job);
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
