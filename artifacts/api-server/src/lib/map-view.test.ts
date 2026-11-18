import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords, type Records } from "./tracker-records";
import { effectiveLocation, normalizePlace } from "./location-model";
import { mapView } from "./map-view";

const HOME = { name: "Home", latitude: 41.8781, longitude: -87.6298 };
const OFFICE = { name: "Office", latitude: 41.8819, longitude: -87.6278 };
const NOW = Date.parse("2026-01-01T00:00:00.000Z");

function fixture(): Records {
  const records = initialRecords("UTC");
  records.jobs!.push({
    id: "job", name: "Study", color: "#123456", kind: "focused", parentId: null,
    goalMode: "all", createdAt: "2025-01-01T00:00:00.000Z", archivedAt: null,
    defaultLocation: OFFICE,
  });
  records.sessions.push({
    id: "past", activityId: "job", start: "2025-12-30T10:00:00.000Z",
    end: "2025-12-30T11:00:00.000Z", task: "Math", notes: "", afterNotes: "",
    kind: "focused", groupId: null, source: "manual", location: HOME,
  });
  records.sessions.push({
    id: "unlocated", activityId: "job", start: "2025-12-30T12:00:00.000Z",
    end: "2025-12-30T13:00:00.000Z", task: "", notes: "", kind: "focused", groupId: null,
  });
  return records;
}

test("place normalization trims names and omits blank details", () => {
  assert.deepEqual(normalizePlace({ ...HOME, name: "  Home  ", details: "   " }), HOME);
  assert.equal(normalizePlace(null), null);
  assert.throws(() => normalizePlace({ ...HOME, name: "   " }), /place name/i);
  assert.equal(effectiveLocation(fixture(), "job", undefined)?.name, "Office");
  assert.equal(effectiveLocation(fixture(), "job", null), null);
});

test("map keeps session location snapshots and resolves pending plans and bounded repeats", () => {
  const records = fixture();
  const tomorrow = "2026-01-02T12:00:00.000Z";
  records.plannedSessions = [
    {
      id: "event-inherits", kind: "event", jobId: "job", name: "Review",
      start: "2026-01-01T02:00:00.000Z", end: "2026-01-01T03:00:00.000Z",
      noteEntries: [], askForReview: true, publishToCalendar: true, status: "planned",
      scheduleId: null, occurrenceIndex: null, sessionId: null,
      createdAt: "2025-12-31T00:00:00.000Z", lastIssue: null,
    },
    {
      id: "event-no-location", kind: "event", jobId: "job", name: "No location",
      start: "2026-01-01T04:00:00.000Z", end: "2026-01-01T05:00:00.000Z",
      noteEntries: [], askForReview: true, publishToCalendar: true, status: "planned",
      scheduleId: null, occurrenceIndex: null, sessionId: null,
      createdAt: "2025-12-31T00:00:00.000Z", lastIssue: null, location: null,
    },
    {
      id: "scheduled-plan", kind: "schedule", jobId: "job", name: "Recurring class",
      start: tomorrow, end: "2026-01-02T13:00:00.000Z", noteEntries: [],
      askForReview: true, publishToCalendar: true, status: "planned",
      scheduleId: "repeat", occurrenceIndex: 0, sessionId: null,
      createdAt: "2025-12-31T00:00:00.000Z", lastIssue: null,
    },
  ];
  records.schedules = [{
    id: "repeat", jobId: "job", name: "Recurring class", start: tomorrow,
    durationMinutes: 60, every: { count: 1, unit: "day", anchor: tomorrow }, timezone: "UTC",
    notes: "", enabled: true, askForReview: true, publishToCalendar: true,
    nextStart: tomorrow, skipped: 0, lastIssue: null, cancelledOccurrences: [2], location: HOME,
  }];
  records.scheduleCursors = { repeat: 0 };

  const result = mapView(records, NOW);
  const past = result.items.find(item => item.id === "past")!;
  assert.deepEqual(past.location, HOME);
  assert.equal(result.items.some(item => item.id === "unlocated"), false);
  assert.equal(result.items.find(item => item.id === "event-inherits")?.location.name, "Office");
  assert.equal(result.items.some(item => item.id === "event-no-location"), false);
  assert.equal(result.items.some(item => item.id === "scheduled-plan"), true);
  assert.equal(result.items.find(item => item.id === "scheduled-plan")?.location.name, "Home");
  assert.equal(result.items.some(item => item.id === "schedule:repeat:0"), false);
  assert.equal(result.items.some(item => item.id === "schedule:repeat:2"), false);
  assert.ok(result.items.some(item => item.kind === "scheduled"));
  assert.equal(result.recurringTruncated, false);
  assert.ok(result.items.every(item => item.location.latitude >= -90 && item.location.latitude <= 90));
  assert.ok(Date.parse(result.recurringHorizonEnd) > NOW);
  assert.equal(new Set(result.items.map(item => item.id)).size, result.items.length);
});

test("map caps dense recurring projections and reports truncation", () => {
  const records = fixture();
  const start = new Date(NOW).toISOString();
  records.schedules = [{
    id: "minute-repeat", jobId: "job", name: "Frequent", start, durationMinutes: 1,
    every: { count: 1, unit: "minute", anchor: start }, timezone: "UTC",
    notes: "", enabled: true, askForReview: true, publishToCalendar: true,
    nextStart: start, skipped: 0, lastIssue: null, location: HOME,
  }];
  records.scheduleCursors = { "minute-repeat": 0 };
  const result = mapView(records, NOW);
  assert.equal(result.items.filter(item => item.kind === "scheduled").length, 5000);
  assert.equal(result.recurringTruncated, true);
});

test("map filters by job, item kind, and inclusive date range without changing projection metadata", () => {
  const records = fixture();
  records.jobs!.push({
    id: "other-job", name: "Writing", color: "#654321", kind: "focused", parentId: null,
    goalMode: "all", createdAt: "2025-01-01T00:00:00.000Z", archivedAt: null,
  });
  records.sessions.push({
    id: "in-range-session", activityId: "job", start: "2026-01-02T10:00:00.000Z",
    end: "2026-01-02T11:00:00.000Z", task: "Read", notes: "", afterNotes: "",
    kind: "focused", groupId: null, source: "manual", location: HOME,
  });
  records.plannedSessions = [{
    id: "future-plan", kind: "event", jobId: "job", name: "Review",
    start: "2026-01-02T12:00:00.000Z", end: "2026-01-02T13:00:00.000Z",
    noteEntries: [], askForReview: true, publishToCalendar: true, status: "planned",
    scheduleId: null, occurrenceIndex: null, sessionId: null,
    createdAt: "2025-12-31T00:00:00.000Z", lastIssue: null, location: HOME,
  }, {
    id: "other-job-plan", kind: "event", jobId: "other-job", name: "Draft",
    start: "2026-01-02T12:00:00.000Z", end: "2026-01-02T13:00:00.000Z",
    noteEntries: [], askForReview: true, publishToCalendar: true, status: "planned",
    scheduleId: null, occurrenceIndex: null, sessionId: null,
    createdAt: "2025-12-31T00:00:00.000Z", lastIssue: null, location: HOME,
  }, {
    id: "after-range-plan", kind: "event", jobId: "job", name: "Later",
    start: "2026-01-03T00:00:00.000Z", end: "2026-01-03T01:00:00.000Z",
    noteEntries: [], askForReview: true, publishToCalendar: true, status: "planned",
    scheduleId: null, occurrenceIndex: null, sessionId: null,
    createdAt: "2025-12-31T00:00:00.000Z", lastIssue: null, location: HOME,
  }];
  const result = mapView(records, NOW, {
    jobId: "job",
    from: "2026-01-02T00:00:00.000Z",
    to: "2026-01-03T00:00:00.000Z",
    kind: "planned",
  });
  assert.deepEqual(result.items.map(item => item.id), ["future-plan"]);
  assert.equal(result.recurringTruncated, false);
  assert.ok(Date.parse(result.recurringHorizonEnd) > NOW);
});
