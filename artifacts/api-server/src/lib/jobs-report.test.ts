import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords, type Records, type SessionRecord } from "./tracker-records";
import { jobsReport, combineStatuses } from "./jobs-report";
import { type Goal, type Job, jobPath, migrateJobs, validateParent, validateTargets } from "./jobs-model";
import { addDays, dayKey, midnight, monday } from "./tracker-time";

const NOW = Date.parse("2026-11-07T18:00:00Z");
const TODAY = "2026-11-07";
function fixture(): Records { return initialRecords("UTC"); }
function job(r: Records, id: string, parentId: string | null = null, mode: "any" | "all" = "all"): Job {
  const j: Job = { id, name: id, parentId, goalMode: mode, kind: "focused", color: "#638470",
    createdAt: "2026-09-01T00:00:00Z", archivedAt: null };
  r.jobs!.push(j);
  r.activePeriods[id] = [{ start: j.createdAt, end: null }];
  return j;
}
function goal(r: Records, jobId: string, id: string, minutes: number, role: "minimum" | "maximum" | "reference" = "minimum",
  period: Goal["period"] = "day", startsOn = "2026-09-01"): Goal {
  const g: Goal = { id, jobId, name: id, kind: "duration", period, targets: [{ minutes, role }],
    selected: true, startsOn, archivedAt: null };
  r.goals!.push(g);
  r.goalVersions![id] = [{ effectiveOn: startsOn, selected: true, targets: structuredClone(g.targets) }];
  r.goalPeriods![id] = [{ start: startsOn, end: null }];
  return g;
}
function session(r: Records, jobId: string, day: string, hours: number, startHour = 8): SessionRecord {
  const start = Date.parse(`${day}T00:00:00Z`) + startHour * 3600000;
  const s: SessionRecord = {
    id: `${r.sessions.length}`, activityId: jobId, start: new Date(start).toISOString(),
    end: new Date(start + hours * 3600000).toISOString(), task: "", notes: "", kind: "focused", groupId: null,
    jobPath: jobPath(r, jobId),
  };
  r.sessions.push(s); return s;
}
function result(r: Records, id: string, now = NOW) {
  return jobsReport(r, monday(dayKey(now, r.timezone)), now).jobReports.find(j => j.jobId === id)!;
}

test("new workspace is empty, with no activities, jobs, habits or goals", () => {
  const r = fixture();
  assert.deepEqual([r.activities, r.jobs, r.habits, r.goals, r.groups], [[], [], [], [], []]);
});
test("arbitrary-depth hierarchy counts each session once per ancestor", () => {
  const r = fixture(); job(r, "Classes"); job(r, "Math", "Classes"); job(r, "Algebra", "Math");
  session(r, "Classes", TODAY, 1); session(r, "Math", TODAY, 3, 9); session(r, "Algebra", TODAY, 2, 12);
  assert.equal(result(r, "Classes").todaySeconds, 6 * 3600);
  assert.equal(result(r, "Math").todaySeconds, 5 * 3600);
  assert.equal(result(r, "Classes").ownSeconds, 3600);
  assert.equal(result(r, "Algebra").todaySeconds, 2 * 3600);
});
test("either/all compare the same work, not additive requirements", () => {
  const r = fixture(); const j = job(r, "Math", null, "any");
  goal(r, j.id, "two", 120); goal(r, j.id, "three", 180);
  const s = session(r, j.id, TODAY, 2.5);
  assert.equal(result(r, j.id).status, "met");
  j.goalMode = "all";
  assert.equal(result(r, j.id).status, "pending");
  s.end = new Date(Date.parse(s.start) + 3 * 3600000).toISOString();
  assert.equal(result(r, j.id).status, "met");
});
test("maximum-only and ranged targets wait until the period closes", () => {
  const r = fixture(); job(r, "Math");
  goal(r, "Math", "ceiling", 180, "maximum");
  session(r, "Math", TODAY, 2);
  assert.equal(result(r, "Math").goals[0]!.current.status, "pending");
  session(r, "Math", "2026-11-06", 2);
  assert.equal(result(r, "Math").goals[0]!.history.find(h => h.periodStart === "2026-11-06")!.status, "met");
  const g = r.goals![0]!;
  g.targets.push({ role: "minimum", minutes: 120 });
  r.goalVersions![g.id]![0]!.targets = structuredClone(g.targets);
  assert.equal(result(r, "Math").goals[0]!.current.status, "pending");
  session(r, "Math", TODAY, 2, 12);
  assert.equal(result(r, "Math").status, "above-limit");
});
test("references are visible but never impose a minimum or qualify completion", () => {
  const r = fixture(); job(r, "Reading");
  goal(r, "Reading", "reference", 120, "reference");
  assert.equal(result(r, "Reading").status, "reference");
  assert.equal(result(r, "Reading").consistencyRate, null);
  goal(r, "Reading", "required", 30);
  session(r, "Reading", TODAY, 0.5);
  assert.equal(result(r, "Reading").status, "met");
});
test("checkbox completion requires no timer and creates no duration", () => {
  const r = fixture(); job(r, "Journal");
  const g = goal(r, "Journal", "check", 1); g.kind = "checkbox"; g.targets = [];
  r.goalVersions![g.id]![0]!.targets = [];
  r.checkins!.push({ goalId: g.id, date: TODAY, completed: true, completedAt: new Date(NOW).toISOString() });
  const report = result(r, "Journal");
  assert.equal(report.status, "met");
  assert.equal(report.todaySeconds, 0);
  assert.equal(report.goals[0]!.current.reachedAt, new Date(NOW).toISOString());
});
test("session time splits at local day/week boundaries and DST", () => {
  const r = fixture(); job(r, "Math");
  const s = session(r, "Math", "2026-11-01", 2, 23);
  const report = result(r, "Math");
  assert.equal(report.weekSeconds, 3600);
  assert.equal(report.days.find(d => d.date === "2026-11-01")!.seconds, 3600);
  assert.equal(report.days.find(d => d.date === "2026-11-02")!.seconds, 3600);
  assert.equal((midnight("2026-11-02", "America/Chicago") - midnight("2026-11-01", "America/Chicago")) / 3600000, 25);
  assert.equal((midnight("2026-03-09", "America/Chicago") - midnight("2026-03-08", "America/Chicago")) / 3600000, 23);
  s.kind = "obligation";
  assert.equal(result(r, "Math").totalSeconds, 0);
});
test("target edits preserve historical closed goal definitions", () => {
  const r = fixture(); job(r, "Math");
  const g = goal(r, "Math", "study", 120);
  session(r, "Math", "2026-11-06", 2);
  session(r, "Math", TODAY, 2);
  g.targets = [{ role: "minimum", minutes: 240 }];
  r.goalVersions![g.id]!.push({ effectiveOn: TODAY, selected: true, targets: structuredClone(g.targets) });
  const report = result(r, "Math");
  assert.equal(report.goals[0]!.history.find(h => h.periodStart === "2026-11-06")!.status, "met");
  assert.equal(report.goals[0]!.current.status, "pending");
});
test("unselected goals and archived gaps are unscored in consistency", () => {
  const r = fixture(); job(r, "Math");
  const g = goal(r, "Math", "daily", 60, "minimum", "day", "2026-11-01");
  r.goalPeriods![g.id] = [{ start: "2026-11-01", end: "2026-11-02" }, { start: TODAY, end: null }];
  const report = result(r, "Math");
  assert.equal(report.eligiblePeriods, 2);
  r.goalVersions![g.id]![0]!.selected = false; g.selected = false;
  assert.equal(result(r, "Math").eligiblePeriods, 0);
});
test("partial first months do not count as full failed monthly reviews", () => {
  const r = fixture(); job(r, "Math");
  goal(r, "Math", "monthly", 600, "minimum", "month", "2026-09-15");
  const report = result(r, "Math");
  assert.equal(report.goals[0]!.history[0]!.status, "inactive");
  assert.equal(report.goals[0]!.eligiblePeriods, 1);
  assert.equal(report.goals[0]!.current.closed, false);
});
test("rankings require evidence and improvement uses two distinct completed windows", () => {
  const r = fixture(); job(r, "Math"); goal(r, "Math", "daily", 60);
  const recentStart = addDays(TODAY, -28), prevStart = addDays(TODAY, -56);
  for (let n = 0; n < 20; n++) session(r, "Math", addDays(recentStart, n), 1);
  for (let n = 0; n < 4; n++) session(r, "Math", addDays(prevStart, n), 1);
  const report = result(r, "Math");
  assert.equal(report.recentPeriods, 28);
  assert.equal(report.previousPeriods, 28);
  assert.ok(Math.abs(report.improvementPoints! - 16 / 28 * 100) < 1e-8);
  assert.equal(jobsReport(r, monday(TODAY), NOW).insights.mostImproved[0]!.jobId, "Math");
  const fresh = fixture(); job(fresh, "New"); goal(fresh, "New", "daily", 60, "minimum", "day", TODAY);
  assert.equal(jobsReport(fresh, monday(TODAY), NOW).insights.mostConsistent.length, 0);
});
test("session corrections recompute both descendant and parent goals", () => {
  const r = fixture(); job(r, "Classes"); job(r, "Math", "Classes");
  goal(r, "Classes", "parent", 180); goal(r, "Math", "child", 120);
  const s = session(r, "Math", TODAY, 3);
  assert.equal(result(r, "Classes").status, "met");
  s.end = new Date(Date.parse(s.start) + 3600000).toISOString();
  assert.equal(result(r, "Classes").status, "pending");
  assert.equal(result(r, "Math").status, "pending");
});
test("cycle prevention rejects reparenting into a descendant", () => {
  const r = fixture(); job(r, "Classes"); job(r, "Math", "Classes");
  assert.throws(() => validateParent(r, "Classes", "Math"), /cannot be placed/);
  assert.deepEqual(jobPath(r, "Math"), ["Math", "Classes"]);
});
test("target validation supports independent reference markers", () => {
  assert.doesNotThrow(() => validateTargets("duration", [{ minutes: 600, role: "minimum" }, { minutes: 720, role: "reference" }]));
  assert.throws(() => validateTargets("duration", [{ minutes: 720, role: "minimum" }, { minutes: 600, role: "maximum" }]));
  assert.equal(combineStatuses(["met", "above-limit"], "any"), "met");
  assert.equal(combineStatuses(["met", "above-limit"], "all"), "above-limit");
});
test("migration removes only unused default templates and preserves recorded work", () => {
  const r = fixture(); delete r.schemaVersion;
  r.activities = [
    { id: "reading", name: "Reading", color: "#BA9368", kind: "focused", groupId: null, allocationHours: null,
      createdAt: "2026-09-01T00:00:00Z", archivedAt: null },
  ];
  const empty = structuredClone(r);
  migrateJobs(empty);
  assert.equal(empty.jobs!.length, 0);
  assert.equal(empty.legacyBeforeJobs!.activities.length, 1);
  r.sessions.push({ id: "saved", activityId: "reading", start: "2026-11-06T08:00:00Z", end: "2026-11-06T09:00:00Z",
    task: "real work", notes: "", kind: "focused", groupId: null });
  migrateJobs(r);
  assert.equal(r.jobs![0]!.id, "reading");
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0]!.task, "real work");
  assert.deepEqual(r.sessions[0]!.jobPath, ["reading"]);
  migrateJobs(r);
  assert.equal(r.jobs!.length, 1);
});
