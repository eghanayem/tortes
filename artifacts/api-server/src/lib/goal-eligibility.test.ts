import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords, type Records, type SessionRecord } from "./tracker-records";
import { type Goal, type Job, correctGoalStart, eraseGoal } from "./jobs-model";
import { jobsReport } from "./jobs-report";
import { ALL_DATES, eligibleDate, goalEligibility, validateEligibility, eligibleSeconds } from "./date-eligibility";
import { materializeSchedules } from "./scheduled-sessions";
import { materializePlannedSessions } from "./planned-sessions";
import { validateScheduleEnding, scheduleCutoff } from "./schedule-ending";
import { installJobRoutes, type MutationRegistrar } from "../routes/jobs";
import { installScheduleRoutes } from "../routes/schedules";
import type { Request } from "express";

const NOW = Date.parse("2026-11-07T18:00:00Z");
const weekdays = { weekdays: [1, 2, 3, 4, 5], excludedMonthDays: [], excludedYearDates: [] };
function fixture(zone = "UTC"): Records {
  const r = initialRecords(zone);
  r.schemaVersion = 3;
  const job: Job = { id: "j", name: "Work", color: "#638470", kind: "focused", parentId: null,
    goalMode: "all", createdAt: "2026-09-01T00:00:00Z", archivedAt: null };
  r.jobs!.push(job); r.activePeriods.j = [{ start: job.createdAt, end: null }];
  return r;
}
function goal(r: Records, startsOn = "2026-10-01", period: Goal["period"] = "day"): Goal {
  const g: Goal = { id: "g", jobId: "j", name: "Goal", kind: "duration", period, startsOn, selected: true,
    targets: [{ minutes: 60, role: "minimum" }], archivedAt: null };
  r.goals!.push(g); r.goalPeriods!.g = [{ start: startsOn, end: null }];
  r.goalVersions!.g = [{ effectiveOn: startsOn, selected: true, targets: structuredClone(g.targets) }];
  return g;
}
function session(r: Records, start: string, minutes: number): SessionRecord {
  const s: SessionRecord = { id: String(r.sessions.length), activityId: "j", start,
    end: new Date(Date.parse(start) + minutes * 60000).toISOString(),
    kind: "focused", groupId: null, task: "", notes: "", jobPath: ["j"] };
  r.sessions.push(s); return s;
}
function report(r: Records, now = NOW, week = "2026-11-01") {
  return jobsReport(r, week, now).jobReports.find(j => j.jobId === "j")!;
}
function schedule(r: Records, start = "2026-11-07T10:00:00Z") {
  const s: NonNullable<Records["schedules"]>[number] = {
    id: "sch", name: "Block", jobId: "j", start, durationMinutes: 15,
    every: { count: 1, unit: "hour", anchor: start }, timezone: r.timezone, notes: "", askForReview: false, publishToCalendar: true,
    enabled: true, nextStart: start, skipped: 0, lastIssue: null,
  };
  r.schedules = [s]; r.scheduleCursors = { sch: 0 }; return s;
}
function materialize(r: Records, now: number) {
  materializeSchedules(r, now);
  materializePlannedSessions(r, now);
}
const mutations = new Map<string, (r: Records, body: unknown, id?: string) => void>();
const register: MutationRegistrar = (method, path, schema, fn) => {
  mutations.set(`${method} ${path}`, (r, body, id = "") =>
    fn(r, schema.parse(body), { params: { id } } as unknown as Request));
};
installJobRoutes(register); installScheduleRoutes(register);
function mutate(key: string, r: Records, body: unknown, id = "") {
  const fn = mutations.get(key);
  assert.ok(fn, `Registered ${key}`); fn(r, body, id);
}

test("eligibility validates leap dates, impossible dates, duplicates and bounds", () => {
  assert.doesNotThrow(() => validateEligibility({ ...ALL_DATES, excludedYearDates: ["02-29", "03-03"] }));
  assert.throws(() => validateEligibility({ ...ALL_DATES, excludedYearDates: ["02-30"] }));
  assert.throws(() => validateEligibility({ ...ALL_DATES, excludedYearDates: ["03-03", "03-03"] }));
  assert.throws(() => validateEligibility({ ...ALL_DATES, weekdays: [1, 1] }));
  assert.throws(() => validateEligibility({ ...ALL_DATES, excludedMonthDays: [0, 32] }));
  assert.equal(eligibleDate("2026-11-07", weekdays), false);
  assert.equal(eligibleDate("2026-11-09", weekdays), true);
  assert.equal(eligibleDate("2026-11-23", { ...ALL_DATES, excludedMonthDays: [23] }), false);
  assert.equal(eligibleDate("2026-03-03", { ...ALL_DATES, excludedYearDates: ["03-03"] }), false);
  assert.equal(eligibleDate("2028-02-29", { ...ALL_DATES, excludedYearDates: ["02-29"] }), false);
});
test("legacy defaults include every day; goal overrides replace only its own job default", () => {
  const r = fixture(), g = goal(r);
  assert.equal(goalEligibility(r, g), ALL_DATES);
  r.jobs![0]!.eligibility = weekdays;
  assert.equal(goalEligibility(r, g), weekdays);
  g.eligibility = { ...ALL_DATES, weekdays: [6] };
  assert.deepEqual(goalEligibility(r, g).weekdays, [6]);
  g.eligibility = null;
  assert.equal(goalEligibility(r, g), weekdays);
  r.jobs!.push({ ...r.jobs![0]!, id: "parent", eligibility: { ...ALL_DATES, weekdays: [] } });
  r.jobs![0]!.parentIds = ["parent"];
  assert.equal(goalEligibility(r, g), weekdays);
});
test("excluded daily work remains actual time but has inactive goal status and no credit", () => {
  const r = fixture(); r.jobs![0]!.eligibility = weekdays; goal(r);
  session(r, "2026-11-07T09:00:00Z", 60);
  const row = report(r);
  assert.equal(row.todaySeconds, 3600);
  assert.equal(row.days.find(d => d.date === "2026-11-07")!.status, "inactive");
  assert.equal(row.goals[0]!.current.seconds, 0);
  assert.equal(row.goals[0]!.current.status, "inactive");
  assert.equal(row.plannedWeekSeconds, 5 * 3600);
});
test("weekend exclusions do not make a closed weekly goal partial or reduce its target", () => {
  const r = fixture(); r.jobs![0]!.eligibility = weekdays;
  const g = goal(r, "2026-10-01", "week");
  g.targets[0]!.minutes = 120; r.goalVersions!.g![0]!.targets[0]!.minutes = 120;
  session(r, "2026-10-26T09:00:00Z", 120);
  session(r, "2026-10-31T09:00:00Z", 500);
  const row = report(r, Date.parse("2026-11-01T12:00:00Z"), "2026-10-25");
  const closed = row.goals[0]!.history.find(h => h.periodStart === "2026-10-25")!;
  assert.equal(closed.seconds, 7200); assert.equal(closed.status, "met");
  assert.equal(row.plannedWeekSeconds, 7200);
  assert.equal(row.weekSeconds, 620 * 60);
  r.sessions[0]!.end = r.sessions[0]!.start;
  assert.equal(report(r).goals[0]!.history.find(h => h.periodStart === "2026-10-25")!.status, "missed");
});
test("monthly and annual exclusions retain actual sessions and remove only goal credit", () => {
  const r = fixture(); const g = goal(r, "2026-10-01", "month");
  g.eligibility = { ...ALL_DATES, excludedMonthDays: [23], excludedYearDates: ["10-03"] };
  session(r, "2026-10-23T08:00:00Z", 90); session(r, "2026-10-03T08:00:00Z", 60);
  session(r, "2026-10-05T08:00:00Z", 60);
  const row = report(r);
  const october = row.goals[0]!.history.find(h => h.periodStart === "2026-10-01")!;
  assert.equal(october.status, "met"); assert.equal(october.seconds, 3600);
  assert.equal(row.totalSeconds, 210 * 60);
  g.eligibility.weekdays = [];
  assert.equal(report(r).goals[0]!.history[0]!.status, "inactive");
  assert.equal(report(r).goals[0]!.eligiblePeriods, 0);
});
test("frequency checks ignore excluded dates without discarding their retained achievements", () => {
  const r = fixture(); const g = goal(r, "2026-10-01", "week");
  g.kind = "checkbox"; g.targets = []; g.daysRequired = 2; g.eligibility = weekdays;
  r.checkins = [
    { goalId: "g", date: "2026-10-26", completed: true, completedAt: "2026-10-26T12:00:00Z" },
    { goalId: "g", date: "2026-10-31", completed: true, completedAt: "2026-10-31T12:00:00Z" },
  ];
  const closed = report(r).goals[0]!.history.find(h => h.periodStart === "2026-10-25")!;
  assert.equal(closed.completedDays, 1); assert.equal(closed.requiredDays, 2);
  assert.equal(closed.status, "missed"); assert.equal(r.checkins.length, 2);
});
test("custom sub-hour windows split goal credit at excluded local midnight", () => {
  const r = fixture(); const g = goal(r, "2026-11-07");
  g.recurrence = { count: 26, unit: "minute", anchor: "2026-11-07T23:50:00Z" };
  g.eligibility = { ...ALL_DATES, weekdays: [1, 2, 3, 4, 5, 6] };
  g.targets[0]!.minutes = 16; r.goalVersions!.g![0]!.targets[0]!.minutes = 16;
  session(r, "2026-11-07T23:50:00Z", 26);
  const row = report(r, Date.parse("2026-11-08T00:17:00Z"));
  assert.equal(row.totalSeconds, 26 * 60);
  assert.equal(row.goals[0]!.history[0]!.seconds, 10 * 60);
  assert.equal(row.goals[0]!.history[0]!.status, "missed");
  assert.equal(row.goals[0]!.current.status, "inactive");
});
test("full eligible monthly targets are redistributed over eligible dates for planning", () => {
  const r = fixture(); const g = goal(r, "2026-10-01", "month");
  g.targets[0]!.minutes = 290; r.goalVersions!.g![0]!.targets[0]!.minutes = 290;
  g.eligibility = { ...ALL_DATES, excludedMonthDays: [23] };
  assert.equal(report(r).plannedWeekSeconds, 70 * 60); // 7/29 of a 290-minute November target.
});
test("inherited planning sources deduplicate a shared branch with excluded weekdays", () => {
  const r = fixture(); r.jobs![0]!.eligibility = weekdays; goal(r, "2026-10-01");
  const base = r.jobs![0]!;
  r.jobs!.push({ ...base, id: "p1" }, { ...base, id: "p2" }, { ...base, id: "root" });
  r.jobs![0]!.parentIds = ["p1", "p2"];
  r.jobs![1]!.parentIds = ["root"]; r.jobs![2]!.parentIds = ["root"];
  const root = jobsReport(r, "2026-11-01", NOW).jobReports.find(j => j.jobId === "root")!;
  assert.equal(root.plannedWeekSeconds, 5 * 3600); assert.equal(root.planSource, "children");
});
test("eligibility counts real local-day durations across daylight-saving boundaries", () => {
  assert.equal(eligibleSeconds(Date.parse("2026-11-01T05:00:00Z"), Date.parse("2026-11-02T06:00:00Z"),
    "America/Chicago", { ...ALL_DATES, weekdays: [0] }), 25 * 3600);
  assert.equal(eligibleSeconds(Date.parse("2026-03-08T06:00:00Z"), Date.parse("2026-03-09T05:00:00Z"),
    "America/Chicago", { ...ALL_DATES, weekdays: [0] }), 23 * 3600);
});
test("correcting goal starts preserves archive gaps, recurrence anchors and original target revisions", () => {
  const r = fixture(); const g = goal(r, "2026-10-01");
  g.recurrence = { count: 3, unit: "day", anchor: "2026-10-01T12:00:00Z" };
  r.goalPeriods!.g = [{ start: "2026-10-01", end: "2026-10-05" }, { start: "2026-10-10", end: null }];
  const versions = structuredClone(r.goalVersions), anchor = g.recurrence.anchor;
  correctGoalStart(r, g, "2026-08-30");
  assert.equal(r.goalPeriods!.g![0]!.start, "2026-08-30"); assert.equal(g.recurrence.anchor, anchor);
  correctGoalStart(r, g, "2026-10-20");
  assert.equal(r.goalPeriods!.g![0]!.end, "2026-10-05");
  correctGoalStart(r, g, "2026-08-30");
  assert.equal(r.goalPeriods!.g![1]!.start, "2026-10-10");
  assert.deepEqual(r.goalVersions, versions);
  assert.throws(() => correctGoalStart(r, g, "2026-02-30"));
});
test("backdated starts use the earliest original targets, not the latest edited ones", () => {
  const r = fixture(); const g = goal(r);
  g.targets = [{ role: "minimum", minutes: 120 }];
  r.goalVersions!.g!.push({ effectiveOn: "2026-11-01", targets: structuredClone(g.targets), selected: true });
  session(r, "2026-09-29T08:00:00Z", 60);
  correctGoalStart(r, g, "2026-09-29");
  assert.equal(report(r).goals[0]!.history[0]!.status, "met");
  correctGoalStart(r, g, "2026-10-10");
  assert.equal(report(r).goals[0]!.history[0]!.periodStart, "2026-10-10");
  assert.equal(r.sessions.length, 1);
});
test("archived-goal deletion erases only that goal's history, preserving work and other goals", () => {
  const r = fixture(); const g = goal(r);
  session(r, "2026-11-06T08:00:00Z", 60);
  r.goals!.push({ ...g, id: "other" });
  r.checkins = [{ goalId: "g", date: "2026-11-06", completed: true, completedAt: "2026-11-06T12:00:00Z" },
    { goalId: "other", date: "2026-11-06", completed: true, completedAt: "2026-11-06T12:00:00Z" }];
  assert.throws(() => eraseGoal(r, "g"), /Archive/);
  g.archivedAt = "2026-11-07T00:00:00Z";
  const sessions = structuredClone(r.sessions);
  mutate("delete /steady/goals/:id", r, {}, "g");
  assert.deepEqual(r.sessions, sessions); assert.deepEqual(r.goals!.map(g => g.id), ["other"]);
  assert.deepEqual(r.checkins!.map(c => c.goalId), ["other"]);
  assert.equal(r.goalVersions!.g, undefined); assert.equal(r.goalPeriods!.g, undefined);
  assert.throws(() => mutate("delete /steady/goals/:id", r, {}, "g"), /not found/);
});
test("goal update endpoint saves starts and inheritance overrides, including explicit null reset", () => {
  const r = fixture(); goal(r); r.jobs![0]!.eligibility = weekdays;
  mutate("patch /steady/goals/:id", r, { startsOn: "2026-08-01", eligibility: { ...ALL_DATES, weekdays: [6] } }, "g");
  assert.equal(r.goals![0]!.startsOn, "2026-08-01");
  assert.equal(eligibleDate("2026-11-07", goalEligibility(r, r.goals![0]!)), true);
  mutate("patch /steady/goals/:id", r, { eligibility: null }, "g");
  assert.equal(eligibleDate("2026-11-07", goalEligibility(r, r.goals![0]!)), false);
  mutate("patch /steady/jobs/:id", r, { eligibility: ALL_DATES }, "j");
  assert.equal(eligibleDate("2026-11-07", goalEligibility(r, r.goals![0]!)), true);
});
test("check-in endpoint rejects excluded completions but permits clearing a retained record", () => {
  const r = fixture(); const g = goal(r); g.kind = "checkbox"; g.targets = []; g.eligibility = weekdays;
  assert.throws(() => mutate("put /steady/checkins", r, { goalId: "g", date: "2026-11-07", completed: true }), /excluded/);
  r.checkins!.push({ goalId: "g", date: "2026-11-07", completed: true, completedAt: "2026-11-07T10:00:00Z" });
  mutate("put /steady/checkins", r, { goalId: "g", date: "2026-11-07", completed: false });
  assert.equal(r.checkins![0]!.completed, false);
});
test("schedule ending validates impossible dates, conflicting fields and starts after ending", () => {
  const r = fixture(), s = schedule(r);
  assert.throws(() => validateScheduleEnding({ ...s, endsOn: "2026-02-30" }));
  assert.throws(() => validateScheduleEnding({ ...s, endsOn: "2026-11-06" }));
  assert.throws(() => validateScheduleEnding({ ...s, endsAt: "2026-11-07T09:00:00Z" }));
  assert.throws(() => validateScheduleEnding({ ...s, endsOn: "2026-11-07", endsAt: "2026-11-07T11:00:00Z" }));
  assert.throws(() => validateScheduleEnding({ ...s, endsAt: "2026-11-07T12:00:00" }));
  assert.doesNotThrow(() => validateScheduleEnding({ ...s, endsAt: s.start }));
  assert.equal(scheduleCutoff(s), Infinity);
});
test("date-only endings include the whole 25-hour local day and catch-up stops exactly once", () => {
  const r = fixture("America/Chicago"), s = schedule(r, "2026-11-01T05:00:00Z");
  s.endsOn = "2026-11-01";
  assert.equal(scheduleCutoff(s), Date.parse("2026-11-02T06:00:00Z") - 1);
  materialize(r, Date.parse("2026-11-04T00:00:00Z"));
  assert.equal(r.sessions.length, 25); assert.equal(s.exhausted, true);
  assert.equal(s.nextStart, "2026-11-02T06:00:00.000Z");
  materialize(r, Date.parse("2026-11-05T00:00:00Z"));
  assert.equal(r.sessions.length, 25);
});
test("datetime ending includes its start boundary and does not truncate the final session", () => {
  const r = fixture(), s = schedule(r);
  s.endsAt = s.start; s.durationMinutes = 45;
  materialize(r, Date.parse("2026-11-07T10:30:00Z"));
  assert.equal(r.sessions.length, 0); assert.equal(s.exhausted, false);
  materialize(r, Date.parse("2026-11-07T10:45:00Z"));
  assert.equal(r.sessions.length, 1); assert.equal(r.sessions[0]!.end, "2026-11-07T10:45:00.000Z");
  assert.equal(s.exhausted, true);
});
test("editing and clearing schedule endings reopens the same cursor without duplicating sessions", () => {
  const r = fixture(), s = schedule(r); s.endsAt = s.start;
  materialize(r, NOW); assert.equal(r.sessions.length, 1);
  mutate("patch /steady/schedules/:id", r, { endsOn: null, endsAt: "2026-11-07T12:00:00Z" }, "sch");
  assert.equal(s.exhausted, false);
  materialize(r, NOW); assert.equal(r.sessions.length, 3); assert.equal(s.exhausted, true);
  const oldSessions = structuredClone(r.sessions);
  mutate("patch /steady/schedules/:id", r, { endsOn: null, endsAt: null }, "sch");
  materialize(r, NOW);
  assert.deepEqual(r.sessions.slice(0, 3), oldSessions);
  assert.equal(r.sessions.length, 8); assert.equal(s.exhausted, false);
  mutate("patch /steady/schedules/:id", r, { endsOn: "2026-11-07", endsAt: null }, "sch");
  assert.equal(s.endsOn, "2026-11-07");
});
test("schedule creation validates and retains the end condition", () => {
  const r = fixture();
  const input = { jobId: "j", name: "Bounded", start: "2026-11-07T10:00:00Z", durationMinutes: 15,
    every: { count: 1, unit: "hour", anchor: "2026-11-07T10:00:00Z" }, timezone: "UTC", notes: "", endsOn: "2026-11-08" };
  mutate("post /steady/schedules", r, input);
  assert.equal(r.schedules![0]!.endsOn, "2026-11-08");
  assert.throws(() => mutate("post /steady/schedules", r, { ...input, endsOn: "2026-11-06" }));
});
