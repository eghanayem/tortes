import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords, validateSessionTimes, type Records } from "./tracker-records";
import { jobPath, sessionJobPath, sessionJobEdges, canTrackJob, eraseJob, validateParent, upgradeJobModel, syncJobActivities } from "./jobs-model";
import { jobsReport } from "./jobs-report";
import { occurrence, goalWindow, recurrenceIndex } from "./recurrence";
import { materializeSchedules } from "./scheduled-sessions";
import { materializePlannedSessions } from "./planned-sessions";

const NOW = Date.parse("2026-11-07T20:00:00Z");
function addJob(r: Records, id: string, parents: string[] = []) {
  const job = { id, name: id, color: "#2F6B73", kind: "focused" as const,
    parentId: parents[0] ?? null, parentIds: parents, trackDirect: true, goalMode: "all" as const,
    createdAt: "2026-11-07T18:00:00Z", archivedAt: null as string | null };
  r.jobs!.push(job); r.activePeriods[id] = [{ start: job.createdAt, end: null }];
  syncJobActivities(r); return job;
}
function addSession(r: Records, job: string, start: string, end: string) {
  r.sessions.push({ id: `s${r.sessions.length}`, activityId: job, start, end, kind: "focused", groupId: null,
    task: "", notes: "", jobPath: jobPath(r, job), jobEdges: sessionJobEdges(r, job) });
}
function addGoal(r: Records, jobId: string, minutes: number, period: "day" | "week" | "month" = "week") {
  const goal = { id: `g${r.goals!.length}`, jobId, name: "Goal", kind: "duration" as "duration" | "checkbox",
    period, startsOn: "2026-11-01", selected: true, archivedAt: null,
    targets: [{ minutes, role: "minimum" as const }] };
  r.goals!.push(goal); return r.goals!.at(-1)!;
}
function report(r: Records) { return jobsReport(r, "2026-11-02", NOW); }
function schedule(r: Records) {
  r.schedules = [{ id: "auto", jobId: "Class", name: "Auto class", start: "2026-11-07T18:00:00Z",
    every: { anchor: "2026-11-07T18:00:00Z", count: 23, unit: "hour" },
     timezone: "UTC", durationMinutes: 27, notes: "Before", enabled: true, askForReview: false, publishToCalendar: true,
    nextStart: "2026-11-07T18:00:00Z", skipped: 0, lastIssue: null }];
  r.scheduleCursors = {};
}
function materialize(r: Records, now: number) {
  materializeSchedules(r, now);
  materializePlannedSessions(r, now);
}

test("multiple parent diamond rollups count one session per ancestor and overall", () => {
  const r = initialRecords("UTC");
  addJob(r, "All"); addJob(r, "Coding", ["All"]); addJob(r, "Classes", ["All"]);
  addJob(r, "Coding Class", ["Coding", "Classes"]);
  addSession(r, "Coding Class", "2026-11-07T09:00:00Z", "2026-11-07T10:00:00Z");
  assert.deepEqual(new Set(jobPath(r, "Coding Class")), new Set(["All", "Coding", "Classes", "Coding Class"]));
  for (const row of report(r).jobReports) assert.equal(row.totalSeconds, 3600);
  assert.throws(() => validateParent(r, "All", "Coding Class"), /inside itself/);
});
test("direct tracking restriction disappears without active children", () => {
  const r = initialRecords("UTC"); const parent = addJob(r, "Parent"); parent.trackDirect = false;
  canTrackJob(r, parent.id);
  const child = addJob(r, "Child", [parent.id]);
  assert.throws(() => canTrackJob(r, parent.id), /sub-job/);
  child.archivedAt = "2026-11-07T19:00:00Z";
  canTrackJob(r, parent.id);
  assert.throws(() => canTrackJob(r, child.id), /Restore/);
});
test("archived ancestors retain old paths but receive no newly recorded descendant time", () => {
  const r = initialRecords("UTC"); const parent = addJob(r, "Parent"); addJob(r, "Child", ["Parent"]);
  addSession(r, "Child", "2026-11-07T08:00Z", "2026-11-07T09:00Z");
  parent.archivedAt = "2026-11-07T10:00Z";
  assert.deepEqual(sessionJobPath(r, "Child"), ["Child"]);
  assert.deepEqual(r.sessions[0]!.jobPath, ["Child", "Parent"]);
  assert.deepEqual(jobPath(r, "Child"), ["Child", "Parent"]);
});
test("erasing archived job wipes its data, detaches shared children, recomputes parents", () => {
  const r = initialRecords("UTC");
  addJob(r, "Root"); const deleted = addJob(r, "Classes", ["Root"]);
  addJob(r, "Coding"); addJob(r, "Child", ["Classes", "Coding"]);
  addSession(r, "Classes", "2026-11-07T08:00:00Z", "2026-11-07T09:00:00Z");
  addSession(r, "Child", "2026-11-07T09:00:00Z", "2026-11-07T10:00:00Z");
  const goal = addGoal(r, "Classes", 60);
  r.checkins!.push({ goalId: goal.id, date: "2026-11-07", completed: true, completedAt: "2026-11-07T10:00Z" });
  assert.throws(() => eraseJob(r, deleted.id), /Archive/);
  deleted.archivedAt = "2026-11-07T19:00Z"; eraseJob(r, deleted.id);
  assert.equal(r.sessions.length, 1); assert.equal(r.goals!.length, 0); assert.equal(r.checkins!.length, 0);
  assert.deepEqual(r.jobs!.find(j => j.id === "Child")!.parentIds, ["Coding"]);
  assert.ok(r.sessions.every(s => !s.jobPath!.includes("Classes")));
  assert.equal(report(r).jobReports.find(j => j.jobId === "Root")!.totalSeconds, 0);
  assert.equal(report(r).jobReports.find(j => j.jobId === "Coding")!.totalSeconds, 3600);
});
test("erasure keeps an ancestor reachable through an unaffected shared branch", () => {
  const r = initialRecords("UTC");
  addJob(r, "Root"); const classes = addJob(r, "Classes", ["Root"]); addJob(r, "Coding", ["Root"]);
  addJob(r, "Shared", ["Classes", "Coding"]);
  addSession(r, "Shared", "2026-11-07T08:00Z", "2026-11-07T09:00Z");
  classes.archivedAt = "2026-11-07T10:00Z";
  eraseJob(r, "Classes");
  assert.deepEqual(new Set(r.sessions[0]!.jobPath), new Set(["Shared", "Coding", "Root"]));
  assert.equal(report(r).jobReports.find(j => j.jobId === "Root")!.totalSeconds, 3600);
  assert.equal(report(r).jobReports.find(j => j.jobId === "Coding")!.totalSeconds, 3600);
});
test("erasing one branch never recomputes an unrelated legacy historical path", () => {
  const r = initialRecords("UTC");
  addJob(r, "Parent"); addJob(r, "Unrelated");
  addSession(r, "Unrelated", "2026-11-07T08:00Z", "2026-11-07T09:00Z");
  // A moved legacy record retains its historical parents even if its old
  // graph cannot be inferred from the current configuration.
  r.sessions[0]!.jobPath = ["Unrelated", "Parent"];
  r.sessions[0]!.jobEdges = { Unrelated: [], Parent: [] };
  const bridge = addJob(r, "Bridge", ["Parent"]); addJob(r, "Leaf", ["Bridge"]);
  addSession(r, "Leaf", "2026-11-07T09:00Z", "2026-11-07T09:30Z");
  bridge.archivedAt = "2026-11-07T10:00Z"; eraseJob(r, "Bridge");
  assert.deepEqual(r.sessions[0]!.jobPath, ["Unrelated", "Parent"]);
  assert.equal(report(r).jobReports.find(j => j.jobId === "Parent")!.totalSeconds, 3600);
  assert.equal(report(r).jobReports.find(j => j.jobId === "Leaf")!.totalSeconds, 1800);
});
test("past sessions may predate creation; date validation still rejects overlap and future", () => {
  const r = initialRecords("UTC"); addJob(r, "Class");
  validateSessionTimes(r, "2026-10-01T10:00Z", "2026-10-01T11:00Z");
  addSession(r, "Class", "2026-10-01T10:00Z", "2026-10-01T11:00Z");
  assert.equal(report(r).jobReports[0]!.totalSeconds, 3600);
  assert.throws(() => validateSessionTimes(r, "2026-10-01T10:30Z", "2026-10-01T11:30Z"), /overlaps/);
  assert.throws(() => validateSessionTimes(r, "2100-01-01T10:00Z", "2100-01-01T11:00Z"), /future/);
});
test("64-minute and 3/5-week goal boundaries use exact anchored intervals", () => {
  const r = initialRecords("UTC"); addJob(r, "Class");
  const goal = addGoal(r, "Class", 30, "day");
  goal.recurrence = { count: 64, unit: "minute", anchor: "2026-11-07T18:00:00Z" };
  addSession(r, "Class", "2026-11-07T18:30Z", "2026-11-07T19:20Z");
  const history = report(r).jobReports[0]!.goals[0]!.history;
  assert.equal(history[0]!.seconds, 34 * 60); assert.equal(history[1]!.seconds, 16 * 60);
  assert.equal(history[0]!.status, "met"); assert.equal(history[1]!.status, "pending");
  goal.recurrence = { count: 3, unit: "week", anchor: "2026-10-01T00:00:00Z" };
  assert.equal(goalWindow(goal, NOW, "UTC").from, "2026-10-22T00:00:00.000Z");
  goal.recurrence.count = 5;
  assert.equal(goalWindow(goal, NOW, "UTC").from, "2026-11-05T00:00:00.000Z");
});
test("363 minutes every 7 calendar months and month-end clamping", () => {
  const r = initialRecords("UTC"); addJob(r, "Class");
  const goal = addGoal(r, "Class", 363, "month");
  goal.recurrence = { count: 7, unit: "month", anchor: "2026-01-31T09:00:00Z" };
  assert.equal(new Date(occurrence(goal.recurrence, 1, "UTC")).toISOString(), "2026-08-31T09:00:00.000Z");
  assert.equal(new Date(occurrence(goal.recurrence, 2, "UTC")).toISOString(), "2027-03-31T09:00:00.000Z");
  assert.equal(recurrenceIndex(goal.recurrence, NOW, "UTC"), 1);
  goal.recurrence.count = 1;
  assert.equal(new Date(occurrence(goal.recurrence, 1, "UTC")).toISOString(), "2026-02-28T09:00:00.000Z");
  assert.equal(new Date(occurrence(goal.recurrence, 2, "UTC")).toISOString(), "2026-03-31T09:00:00.000Z");
});
test("calendar-day schedules preserve local clock across DST; elapsed hours do not", () => {
  const r = { count: 1, unit: "day" as const, anchor: "2026-03-07T15:00:00Z" };
  assert.equal(new Date(occurrence(r, 1, "America/Chicago")).toISOString(), "2026-03-08T14:00:00.000Z");
  assert.equal(occurrence({ ...r, unit: "hour", count: 24 }, 1, "America/Chicago") - Date.parse(r.anchor), 86400000);
});
test("frequency counts distinct days, combines checkins with time, not session count", () => {
  const r = initialRecords("UTC"); addJob(r, "Class");
  const goal = addGoal(r, "Class", 1); goal.kind = "checkbox"; goal.targets = []; goal.daysRequired = 3; goal.qualifyingMinutes = 30;
  addSession(r, "Class", "2026-11-02T09:00Z", "2026-11-02T09:20Z");
  addSession(r, "Class", "2026-11-02T10:00Z", "2026-11-02T10:20Z");
  addSession(r, "Class", "2026-11-03T10:00Z", "2026-11-03T11:00Z");
  let current = report(r).jobReports[0]!.goals[0]!.current;
  assert.equal(current.completedDays, 2); assert.equal(current.status, "pending");
  r.checkins!.push({ goalId: goal.id, date: "2026-11-04", completed: true, completedAt: "2026-11-04T12:00Z" });
  current = report(r).jobReports[0]!.goals[0]!.current;
  assert.equal(current.completedDays, 3); assert.equal(current.status, "met");
  assert.equal(report(r).jobReports[0]!.totalSeconds, 100 * 60);
});
test("explicit parent target overrides child sum; child-derived diamond is deduplicated", () => {
  const r = initialRecords("UTC");
  addJob(r, "Root"); addJob(r, "Coding", ["Root"]); addJob(r, "Classes", ["Root"]);
  addJob(r, "Class", ["Coding", "Classes"]); addGoal(r, "Class", 600);
  let parent = report(r).jobReports.find(j => j.jobId === "Root")!;
  assert.equal(parent.plannedWeekSeconds, 36000); assert.equal(parent.planSource, "children");
  addGoal(r, "Classes", 2400);
  addSession(r, "Class", "2026-11-07T09:00Z", "2026-11-07T14:00Z");
  addSession(r, "Classes", "2026-11-07T14:00Z", "2026-11-07T15:00Z");
  parent = report(r).jobReports.find(j => j.jobId === "Classes")!;
  assert.equal(parent.planSource, "explicit"); assert.equal(parent.plannedWeekSeconds, 40 * 3600);
  const child = parent.allocations!.find(a => !a.direct)!;
  assert.equal(child.plannedPercent, 25); assert.equal(child.actualOfPlanPercent, 12.5);
  assert.ok(Math.abs(child.actualPercent! - 5 / 6 * 100) < 0.001);
  assert.equal(parent.allocations!.find(a => a.direct)!.seconds, 3600);
});
test("scheduled sessions only materialize after ending and are idempotent after deletion", () => {
  const r = initialRecords("UTC"); addJob(r, "Class"); schedule(r);
  materialize(r, Date.parse("2026-11-07T18:26:00Z")); assert.equal(r.sessions.length, 0);
  materialize(r, NOW); assert.equal(r.sessions.length, 1);
  assert.equal(Date.parse(r.sessions[0]!.end!) - Date.parse(r.sessions[0]!.start), 27 * 60000);
  assert.equal(r.sessions[0]!.source, "scheduled");
  assert.equal(r.schedules![0]!.nextStart, "2026-11-08T17:00:00.000Z");
  materialize(r, NOW); assert.equal(r.sessions.length, 1);
  r.sessions = []; materialize(r, NOW); assert.equal(r.sessions.length, 0);
});
test("scheduled conflicts skip visibly; archive/direct restrictions pause scheduling", () => {
  const r = initialRecords("UTC"); const job = addJob(r, "Class"); schedule(r);
  addSession(r, "Class", "2026-11-07T18:01Z", "2026-11-07T18:05Z");
  materialize(r, NOW);
  assert.equal(r.sessions.length, 1); assert.equal(r.schedules![0]!.skipped, 1);
  assert.match(r.schedules![0]!.lastIssue!, /overlaps/);
  job.archivedAt = "2026-11-07T19:00Z"; materialize(r, NOW);
  assert.equal(r.schedules![0]!.enabled, false);
});
test("migration preserves historical paths and changes future completion to all selected", () => {
  const r = initialRecords("UTC"); const j = addJob(r, "Class");
  j.goalMode = "any" as "all"; addSession(r, "Class", "2026-11-07T08:00Z", "2026-11-07T09:00Z");
  upgradeJobModel(r);
  assert.equal(j.goalMode, "all"); assert.deepEqual(j.parentIds, []);
  const snapshot = structuredClone(r); upgradeJobModel(r); assert.deepEqual(r, snapshot);
});
