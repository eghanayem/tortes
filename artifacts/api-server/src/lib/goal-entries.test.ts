import { test } from "node:test";
import assert from "node:assert/strict";
import type { Request } from "express";
import { initialRecords, type Records, type Snapshot } from "./tracker-records";
import { dayKey } from "./tracker-time";
import { jobPath, sessionJobEdges, syncJobActivities, type Goal } from "./jobs-model";
import { jobsReport, summarizeStreaks } from "./jobs-report";
import { occurrence, recurrenceIndex } from "./recurrence";
import { installJobRoutes, type MutationRegistrar } from "../routes/jobs";
import { eventBody, renderIcs } from "./calendar-model";

type GoalPeriod = Snapshot["jobReports"][number]["goals"][number]["history"][number];

type Route = {
  method: string; path: string; parse: (input: unknown) => unknown;
  run: (records: Records, input: unknown, req: Request) => void;
};
const routes: Route[] = [];
const register: MutationRegistrar = (method, path, schema, fn) => {
  routes.push({
    method, path, parse: schema.parse,
    run: fn as (records: Records, input: unknown, req: Request) => void,
  });
};
installJobRoutes(register);

function invoke(method: string, path: string, records: Records, input: unknown, params: Record<string, string> = {}) {
  const route = routes.find(r => r.method === method && r.path === path);
  assert.ok(route, `Route ${method} ${path} is installed`);
  route.run(records, route.parse(input), { params } as unknown as Request);
}

function fixture(kind: "quantity" | "checkbox" = "quantity") {
  const records = initialRecords("UTC");
  const startsOn = dayKey(Date.now() - 2 * 86400000, "UTC");
  records.jobs!.push({
    id: "job", name: "Practice", color: "#2F6B73", kind: "focused", parentId: null, parentIds: [],
    trackDirect: true, clockInEnabled: true, goalMode: "all", createdAt: `${startsOn}T00:00:00.000Z`, archivedAt: null,
  });
  records.activePeriods.job = [{ start: `${startsOn}T00:00:00.000Z`, end: null }];
  syncJobActivities(records);
  const goal: Goal = {
    id: "goal", jobId: "job", name: "Solve problems", kind, period: "day" as const,
    targets: [], quantityTarget: kind === "quantity" ? 5 : undefined,
    quantityUnit: kind === "quantity" ? "problems" : undefined,
    daysRequired: kind === "checkbox" ? 1 : undefined,
    startsOn, selected: true, archivedAt: null,
  };
  records.goals!.push(goal);
  records.goalPeriods!.goal = [{ start: startsOn, end: null }];
  records.goalVersions!.goal = [{
    effectiveOn: startsOn, selected: true, targets: [],
    ...(goal.quantityTarget !== undefined ? { quantityTarget: goal.quantityTarget, quantityUnit: goal.quantityUnit } : {}),
  }];
  return { records, goal, startsOn };
}

function addJob(records: Records, id: string, parents: string[] = []) {
  const createdAt = new Date(Date.now() - 3600000).toISOString();
  const job = {
    id, name: id, color: "#2F6B73", kind: "focused" as const,
    parentId: parents[0] ?? null, parentIds: parents, trackDirect: true, clockInEnabled: true,
    goalMode: "all" as const, createdAt, archivedAt: null,
  };
  records.jobs!.push(job);
  records.activePeriods[id] = [{ start: createdAt, end: null }];
  syncJobActivities(records);
  return job;
}

function addSession(records: Records, activityId: string, start: string, end: string | null) {
  const id = `session-${records.sessions.length + 1}`;
  const session = {
    id, activityId, start, end, task: "Practice", notes: "", afterNotes: "", noteEntries: [], notesRevision: 0,
    kind: "focused" as const, groupId: null, source: "timer" as const,
    jobPath: jobPath(records, activityId), jobEdges: sessionJobEdges(records, activityId),
  };
  records.sessions.push(session);
  return session;
}

function goalReport(records: Records, at = Date.now()) {
  const state = jobsReport(records, dayKey(at, records.timezone), at);
  return state.jobReports.flatMap(job => job.goals).find(report => report.goalId === "goal")!;
}

test("quantity entries aggregate integer amounts per daily goal without adding time", () => {
  const { records } = fixture();
  const now = new Date(Date.now() - 2 * 60000).toISOString();
  invoke("post", "/steady/goal-entries", records, { goalId: "goal", amount: 3, occurredAt: now });
  invoke("post", "/steady/goal-entries", records, { goalId: "goal", amount: 2, occurredAt: new Date(Date.now() - 60000).toISOString() });
  const report = goalReport(records);
  assert.equal(report.current.quantity, 5);
  assert.equal(report.current.quantityTarget, 5);
  assert.equal(report.current.quantityUnit, "problems");
  assert.equal(report.current.status, "met");
  assert.equal(records.sessions.length, 0);
  assert.equal(records.goalEntries!.length, 2);
});

test("quantity entries count in exact 26-minute windows and an event on the boundary moves forward", () => {
  const { records, goal } = fixture();
  const now = Date.now();
  const anchor = new Date(now - 5 * 26 * 60000 - 10000).toISOString();
  const recurrence = { count: 26, unit: "minute" as const, anchor };
  goal.recurrence = recurrence;
  goal.startsOn = dayKey(anchor, "UTC");
  records.goalPeriods!.goal = [{ start: goal.startsOn, end: null }];
  records.goalVersions!.goal![0]!.effectiveOn = goal.startsOn;
  const index = recurrenceIndex(recurrence, now, "UTC");
  const previousStart = occurrence(recurrence, index - 1, "UTC");
  const boundary = occurrence(recurrence, index, "UTC");
  records.goalEntries!.push(
    { id: "a", goalId: "goal", amount: 1, occurredAt: new Date(previousStart + 60000).toISOString(), sessionId: null, ownsSession: false },
    { id: "b", goalId: "goal", amount: 1, occurredAt: new Date(previousStart + 25 * 60000).toISOString(), sessionId: null, ownsSession: false },
    { id: "c", goalId: "goal", amount: 1, occurredAt: new Date(boundary).toISOString(), sessionId: null, ownsSession: false },
  );
  const report = goalReport(records);
  const closed = report.history.find(p => Date.parse(p.periodStart) === previousStart)!;
  assert.equal(closed.quantity, 2);
  assert.equal(closed.status, "missed"); // Five is still the configured target.
  const current = report.current;
  assert.equal(Date.parse(current.periodStart), boundary);
  assert.equal(current.quantity, 1);
  assert.equal(current.closed, false);
});

test("legacy checkbox history and new checkbox entries count one day once", () => {
  const { records, goal } = fixture("checkbox");
  const today = dayKey(Date.now(), "UTC");
  records.checkins!.push({ goalId: goal.id, date: today, completed: true, completedAt: new Date().toISOString() });
  records.goalEntries!.push({
    id: "new-checkbox", goalId: goal.id, amount: 1, occurredAt: new Date().toISOString(), sessionId: null, ownsSession: false,
  });
  const current = goalReport(records).current;
  assert.equal(current.completedDays, 1);
  assert.equal(current.checked, true);
  assert.equal(current.status, "met");
});

test("counting during a running child session links once, rolls to parents once and appears in calendar text", () => {
  const { records, goal } = fixture();
  const parent = records.jobs![0]!;
  const child = addJob(records, "child", [parent.id]);
  const now = Date.now();
  const session = addSession(records, child.id, new Date(now - 30 * 60000).toISOString(), null);
  invoke("post", "/steady/goal-entries", records, {
    goalId: goal.id, amount: 2, sessionId: session.id, occurredAt: new Date(now - 5 * 60000).toISOString(),
  });
  assert.equal(records.sessions.length, 1);
  assert.equal(records.goalEntries!.length, 1);
  assert.equal(records.goalEntries![0]!.ownsSession, false);
  const parentReport = jobsReport(records, dayKey(now, "UTC"), now).jobReports.find(r => r.jobId === parent.id)!;
  const childReport = jobsReport(records, dayKey(now, "UTC"), now).jobReports.find(r => r.jobId === child.id)!;
  assert.equal(parentReport.totalSeconds, 30 * 60);
  assert.equal(childReport.totalSeconds, 30 * 60);
  assert.equal(goalReport(records).current.quantity, 2);
  assert.match(eventBody("owner", records, session, now).description, /2 problems/);
  session.end = new Date(now).toISOString();
  const ics = renderIcs("owner", records, new Date(now));
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 1);
  assert.match(ics, /2 problems/);
});

test("timing an existing completion creates one session; removing timing retains the achievement", () => {
  const { records } = fixture();
  const now = Date.parse(`${dayKey(Date.now() - 24 * 60 * 60_000, "UTC")}T12:00:00.000Z`);
  const occurredAt = new Date(now - 60 * 60000).toISOString();
  invoke("post", "/steady/goal-entries", records, { goalId: "goal", amount: 3, occurredAt });
  const entry = records.goalEntries![0]!;
  const start = new Date(now - 90 * 60000).toISOString();
  const end = new Date(now - 70 * 60000).toISOString();
  invoke("patch", "/steady/goal-entries/:id", records, { start, end, occurredAt: start }, { id: entry.id });
  assert.equal(records.goalEntries!.length, 1);
  assert.equal(records.goalEntries![0]!.ownsSession, true);
  assert.equal(records.sessions.length, 1);
  assert.equal(Date.parse(records.sessions[0]!.end!) - Date.parse(records.sessions[0]!.start), 20 * 60000);
  assert.equal(goalReport(records, Date.parse(end)).current.quantity, 3);

  invoke("patch", "/steady/goal-entries/:id", records, { start: null, end: null }, { id: entry.id });
  assert.equal(records.sessions.length, 0);
  assert.equal(records.goalEntries!.length, 1);
  assert.equal(goalReport(records, Date.parse(end)).current.quantity, 3);
});

test("deleting an owned timed entry removes its session, while unlinking a real session preserves its time", () => {
  const { records } = fixture();
  const now = Date.now();
  invoke("post", "/steady/goal-entries", records, {
    goalId: "goal", amount: 1, start: new Date(now - 20 * 60000).toISOString(),
    end: new Date(now - 10 * 60000).toISOString(),
  });
  const owned = records.goalEntries![0]!;
  assert.equal(records.sessions.length, 1);
  invoke("delete", "/steady/goal-entries/:id", records, {}, { id: owned.id });
  assert.equal(records.sessions.length, 0);

  const existing = addSession(records, "job", new Date(now - 30 * 60000).toISOString(), new Date(now).toISOString());
  invoke("post", "/steady/goal-entries", records, {
    goalId: "goal", amount: 2, sessionId: existing.id, occurredAt: new Date(now - 5 * 60000).toISOString(),
  });
  const linked = records.goalEntries![0]!;
  invoke("delete", "/steady/goal-entries/:id", records, {}, { id: linked.id });
  assert.equal(records.sessions.length, 1);
  assert.equal(records.goalEntries!.length, 0);
});

test("routes reject invalid amounts, future events, ineligible dates, and links outside the job tree", () => {
  const { records, goal } = fixture();
  const now = Date.now();
  assert.throws(() => invoke("post", "/steady/goal-entries", records, { goalId: goal.id, amount: 0 }), /greater than or equal to 1/);
  assert.throws(() => invoke("post", "/steady/goal-entries", records, {
    goalId: goal.id, amount: 1, occurredAt: new Date(now + 3600000).toISOString(),
  }), /future/);
  records.jobs![0]!.eligibility = { weekdays: [], excludedMonthDays: [], excludedYearDates: [] };
  assert.throws(() => invoke("post", "/steady/goal-entries", records, { goalId: goal.id, amount: 1 }), /excluded/);
  records.jobs![0]!.eligibility = { weekdays: [0, 1, 2, 3, 4, 5, 6], excludedMonthDays: [], excludedYearDates: [] };
  const outsider = addJob(records, "outsider");
  const session = addSession(records, outsider.id, new Date(now - 20 * 60000).toISOString(), null);
  assert.throws(() => invoke("post", "/steady/goal-entries", records, {
    goalId: goal.id, amount: 1, sessionId: session.id, occurredAt: new Date(now - 5 * 60000).toISOString(),
  }), /hierarchy/);
});

test("quantity-target edits keep earlier closed periods on the target that judged them", () => {
  const { records, goal } = fixture();
  const now = Date.now();
  const previous = dayKey(now - 86400000, "UTC");
  records.goalEntries!.push({
    id: "previous-count", goalId: goal.id, amount: 5, occurredAt: `${previous}T12:00:00.000Z`, sessionId: null, ownsSession: false,
  });
  invoke("patch", "/steady/goals/:id", records, { quantityTarget: 8, quantityUnit: "exercises" }, { id: goal.id });
  const report = goalReport(records);
  const past = report.history.find(p => p.periodStart === `${previous}T00:00:00.000Z` || p.periodStart === previous);
  assert.ok(past);
  assert.equal(past.quantityTarget, 5);
  assert.equal(past.quantityUnit, "problems");
  assert.equal(past.status, "met");
  assert.equal(report.current.quantityTarget, 8);
  assert.equal(report.current.quantityUnit, "exercises");
});

test("streaks skip inactive and open periods, count closed runs, and expose the longest missed run", () => {
  const period = (periodStart: string, status: GoalPeriod["status"], closed: boolean): GoalPeriod => ({
    periodStart, periodEnd: periodStart, seconds: 0, checked: false, status, progressPercent: 0, closed, reachedAt: null,
  });
  const result = summarizeStreaks([
    period("a", "met", true), period("b", "inactive", false), period("c", "met", true),
    period("d", "missed", true), period("e", "above-limit", true), period("f", "met", true),
    period("g", "pending", false),
  ]);
  assert.equal(result.currentSuccessful, 1);
  assert.equal(result.bestSuccessful, 2);
  assert.equal(result.successfulRunCount, 2);
  assert.equal(result.shortestSuccessful, 1);
  assert.equal(result.longestMissed, 2);
  assert.equal(result.periodPending, true);
});
