import { test } from "node:test";
import assert from "node:assert/strict";
import type { Request } from "express";
import { initialRecords, type Records } from "./tracker-records";
import { syncJobActivities } from "./jobs-model";
import { installPlannedSessionRoutes } from "../routes/planned-sessions";
import type { MutationRegistrar } from "../routes/jobs";
import { materializeSchedules } from "./scheduled-sessions";
import { materializePlannedSessions } from "./planned-sessions";
import { calendarView } from "./calendar-view";
import { addDays, dayKey } from "./tracker-time";

const mutations = new Map<string, (records: Records, body: unknown, id?: string) => void>();
const register: MutationRegistrar = (method, path, schema, fn) => {
  mutations.set(`${method} ${path}`, (records, body, id = "") =>
    fn(records, schema.parse(body), { params: { id } } as unknown as Request));
};
installPlannedSessionRoutes(register);

function mutate(method: string, path: string, records: Records, body: unknown, id = "") {
  const handler = mutations.get(`${method} ${path}`);
  assert.ok(handler, `Registered ${method} ${path}`);
  handler(records, body, id);
}

function fixture(): Records {
  const records = initialRecords("UTC");
  const createdAt = "2026-11-01T00:00:00.000Z";
  records.jobs!.push({
    id: "study", name: "Study", color: "#123456", kind: "focused", parentId: null,
    goalMode: "all", createdAt, archivedAt: null,
  });
  records.activePeriods.study = [{ start: createdAt, end: null }];
  syncJobActivities(records);
  return records;
}

function createEvent(records: Records, overrides: Record<string, unknown> = {}): string {
  const end = Date.now() - 60_000 - (records.plannedSessions?.length ?? 0) * 60 * 60_000;
  const start = end - 30 * 60_000;
  mutate("post", "/steady/planned-sessions", records, {
    jobId: "study",
    name: "Review notes",
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    ...overrides,
  });
  return records.plannedSessions!.at(-1)!.id;
}

test("past plans wait for review and confirmation creates a separate actual session", () => {
  const records = fixture();
  const id = createEvent(records);
  const plan = records.plannedSessions!.find(item => item.id === id)!;
  assert.equal(plan.askForReview, true);
  assert.equal(records.sessions.length, 0);

  materializePlannedSessions(records, Date.now());
  assert.equal(plan.status, "needs_review");
  assert.equal(records.sessions.length, 0);

  const noteEntries = [
    { id: "before", phase: "before" as const, text: "What I planned" },
    { id: "during", phase: "during" as const, text: "What happened" },
    { id: "after", phase: "after" as const, text: "What I learned" },
  ];
  mutate("post", "/steady/planned-sessions/:id/confirm", records, {
    jobId: "study", name: "Focused review", start: plan.start, end: plan.end, noteEntries,
  }, id);

  assert.equal(plan.status, "confirmed");
  assert.equal(records.sessions.length, 1);
  assert.equal(records.sessions[0]!.source, "planned");
  assert.equal(records.sessions[0]!.plannedSessionId, id);
  assert.deepEqual(records.sessions[0]!.noteEntries, noteEntries);
});

test("plans can auto-save after their end, while skipped reviews never become actual time", () => {
  const records = fixture();
  const autoId = createEvent(records, { askForReview: false });
  const auto = records.plannedSessions!.find(item => item.id === autoId)!;
  assert.equal(records.sessions.length, 0);
  materializePlannedSessions(records, Date.now());
  assert.equal(auto.status, "auto_saved");
  assert.equal(records.sessions[0]!.source, "planned");

  const skippedId = createEvent(records);
  const skipped = records.plannedSessions!.find(item => item.id === skippedId)!;
  materializePlannedSessions(records, Date.now());
  mutate("post", "/steady/planned-sessions/:id/skip", records, { expectedStatus: "needs_review" }, skippedId);
  assert.equal(skipped.status, "skipped");
  assert.equal(records.sessions.length, 1);
});

test("due repeating occurrences enter review; disabling prompts auto-saves due plans", () => {
  const records = fixture();
  const start = Date.now() - 60 * 60_000;
  const schedule = {
    id: "schedule", jobId: "study", name: "Class", start: new Date(start).toISOString(),
    durationMinutes: 30, every: { count: 1, unit: "hour" as const, anchor: new Date(start).toISOString() },
    timezone: "UTC", notes: "", enabled: true, askForReview: true,
    nextStart: new Date(start).toISOString(), skipped: 0, lastIssue: null,
  };
  records.schedules = [schedule];
  records.scheduleCursors = { schedule: 0 };
  materializeSchedules(records, Date.now());
  materializePlannedSessions(records, Date.now());
  const plan = records.plannedSessions![0]!;
  assert.equal(plan.status, "needs_review");
  assert.equal(plan.kind, "schedule");
  assert.equal(records.sessions.length, 0);

  schedule.askForReview = false;
  materializePlannedSessions(records, Date.now());
  assert.equal(plan.status, "auto_saved");
  assert.equal(records.sessions.length, 1);
  assert.equal(records.sessions[0]!.source, "scheduled");
});

test("calendar view separates actual work, pending plans, and future schedule projections", () => {
  const records = fixture();
  const today = dayKey(Date.now(), "UTC");
  const startOfDay = Date.parse(`${today}T12:00:00.000Z`) - 12 * 60 * 60_000;
  records.sessions.push({
    id: "actual", activityId: "study",
    start: new Date(startOfDay + 60 * 60_000).toISOString(),
    end: new Date(startOfDay + 90 * 60_000).toISOString(),
    task: "Actual work", notes: "", kind: "focused", groupId: null,
  });
  const plannedStart = Date.now() + 2 * 60 * 60_000;
  records.plannedSessions!.push({
    id: "pending", kind: "event", jobId: "study", name: "Upcoming review",
    start: new Date(plannedStart).toISOString(), end: new Date(plannedStart + 30 * 60_000).toISOString(),
    noteEntries: [], askForReview: true, status: "planned", scheduleId: null,
    occurrenceIndex: null, sessionId: null, createdAt: new Date().toISOString(), lastIssue: null,
  });
  const repeatStart = Date.now() + 3 * 60 * 60_000;
  records.schedules = [{
    id: "future", jobId: "study", name: "Scheduled class", start: new Date(repeatStart).toISOString(),
    durationMinutes: 30, every: { count: 1, unit: "day", anchor: new Date(repeatStart).toISOString() },
    timezone: "UTC", notes: "", enabled: true, askForReview: true,
    nextStart: new Date(repeatStart).toISOString(), skipped: 0, lastIssue: null,
  }];
  records.scheduleCursors = { future: 0 };

  const view = calendarView(records, today, addDays(today, 2), "UTC");
  assert.ok(view.entries.some(entry => entry.entryType === "session" && entry.status === "actual"));
  assert.ok(view.entries.some(entry => entry.entryType === "plan" && entry.status === "planned" && entry.source === "event"));
  assert.ok(view.entries.some(entry => entry.entryType === "plan" && entry.source === "schedule"));
});
