import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords, type SessionRecord } from "./tracker-records";
import { appendAfterNotes, clockInNotes, migrateNotes, migrateRecordNotes, replaceSessionNotes, setScheduleNotes, validateNotes, type Note } from "./session-notes";
import { materializeSchedules } from "./scheduled-sessions";
import { materializePlannedSessions } from "./planned-sessions";

const before: Note = { id: "b1", phase: "before", text: "Read the questions" };
const during: Note = { id: "d1", phase: "during", text: "Found another approach" };
const after: Note = { id: "a1", phase: "after", text: "Continue tomorrow" };
function session(active = true): SessionRecord {
  return {
    id: "session", activityId: "study", start: "2026-11-06T10:00:00Z",
    end: active ? null : "2026-11-06T11:00:00Z", task: "Label", notes: "", afterNotes: "",
    kind: "focused", groupId: null, jobPath: ["study", "classes"], jobEdges: { study: ["classes"], classes: [] },
    noteEntries: [structuredClone(before)], notesRevision: 0,
  };
}
test("migration preserves ambiguous combined notes as legacy and after notes as after", () => {
  const owner = { notes: "Old before / during\n  exact spacing", afterNotes: "Old after" };
  migrateNotes(owner, "stable");
  assert.deepEqual((owner as SessionRecord).noteEntries?.map(n => [n.phase, n.text]), [
    ["legacy", "Old before / during\n  exact spacing"], ["after", "Old after"],
  ]);
  const first = structuredClone(owner);
  migrateNotes(owner, "stable");
  assert.deepEqual(owner, first);
  const another = { notes: first.notes, afterNotes: first.afterNotes };
  migrateNotes(another, "stable");
  assert.deepEqual(another, first);
});
test("empty legacy values do not create empty notes", () => {
  const old = { notes: "", afterNotes: "" };
  migrateNotes(old, "empty");
  assert.deepEqual((old as SessionRecord).noteEntries, []);
});
test("new clock-ins accept multiple before notes only and isolate caller objects", () => {
  const entries = [structuredClone(before), { ...before, id: "b2", text: "Bring notes" }];
  const result = clockInNotes(entries);
  entries[0]!.text = "Local edit";
  assert.equal(result[0]!.text, before.text);
  assert.equal(result.length, 2);
  for (const entry of [during, after, { ...before, phase: "legacy" as const }]) assert.throws(() => clockInNotes([entry]));
  assert.equal(clockInNotes(undefined, "Text supplied before clock-in")[0]!.phase, "before");
});
test("live during-note edits preserve fixed phases, timestamps, label, classification and ancestor snapshots", () => {
  const active = session();
  const original = structuredClone(active);
  replaceSessionNotes(active, [before, during], 0, active.id);
  assert.equal(active.end, null); assert.equal(active.notesRevision, 1);
  for (const key of ["start", "end", "task", "kind", "jobPath", "jobEdges"] as const) assert.deepEqual(active[key], original[key]);
  replaceSessionNotes(active, [before, { ...during, text: "Edited during" }, { ...during, id: "d2" }], 1, active.id);
  replaceSessionNotes(active, [before, { ...during, id: "d2" }], 2, active.id);
  assert.equal(active.notesRevision, 3);
  assert.deepEqual(active.noteEntries?.map(n => n.id), ["b1", "d2"]);
});
test("running sessions reject before/after/legacy changes and wrong or missing active IDs", () => {
  for (const entries of [[{ ...before, text: "changed" }], [before, after], [before, { ...before, id: "l1", phase: "legacy" as const }]]) {
    const active = session(), original = structuredClone(active);
    assert.throws(() => replaceSessionNotes(active, entries, 0, active.id));
    assert.deepEqual(active, original);
  }
  for (const id of [undefined, "stale"]) assert.throws(() => replaceSessionNotes(session(), [before, during], 0, id));
});
test("stale note revision cannot overwrite another tab's saved work", () => {
  const active = session();
  replaceSessionNotes(active, [before, during], 0, active.id);
  const saved = structuredClone(active);
  assert.throws(() => replaceSessionNotes(active, [before, { ...during, text: "Stale local draft" }], 0, active.id), /changed/);
  assert.deepEqual(active, saved);
});
test("unchanged note saves do not increase the revision", () => {
  const active = session();
  replaceSessionNotes(active, [before], 0, active.id);
  assert.equal(active.notesRevision, 0);
});
test("JSONB object key reordering does not block live note saves or create false revisions", () => {
  const active = session();
  active.noteEntries = [{ text: before.text, phase: before.phase, id: before.id }];
  replaceSessionNotes(active, [before], 0, active.id);
  assert.equal(active.notesRevision, 0);
  replaceSessionNotes(active, [before, during], 0, active.id);
  assert.equal(active.notesRevision, 1);
});
test("clock-out appends several after notes without overwriting before or during notes", () => {
  const active = session();
  replaceSessionNotes(active, [before, during], 0, active.id);
  const entries = [after, { ...after, id: "a2", text: "Also saved the draft" }];
  appendAfterNotes(active, entries);
  assert.deepEqual(active.noteEntries, [before, during, ...entries]);
  assert.equal(active.notesRevision, 2);
  assert.equal(active.afterNotes, "Continue tomorrow\n\nAlso saved the draft");
  assert.equal(active.start, "2026-11-06T10:00:00Z");
});
test("invalid after entries do not modify saved notes", () => {
  for (const entries of [[during], [{ ...after, id: before.id }]]) {
    const active = session(), saved = structuredClone(active);
    assert.throws(() => appendAfterNotes(active, entries));
    assert.deepEqual(active, saved);
  }
});
test("completed sessions allow all phases to be edited/removed and reject a stale live-note save", () => {
  const saved = session(false), times = [saved.start, saved.end];
  replaceSessionNotes(saved, [before, during, after, { id: "legacy", phase: "legacy", text: "Ambiguous" }], 0);
  assert.equal(saved.notes, "Ambiguous");
  replaceSessionNotes(saved, [], 1);
  assert.deepEqual(saved.noteEntries, []); assert.equal(saved.notes, ""); assert.equal(saved.afterNotes, "");
  assert.deepEqual([saved.start, saved.end], times);
  assert.throws(() => replaceSessionNotes(saved, [during], 2, saved.id), /already ended/);
});
test("duplicate IDs, oversized lists/text and invalid phases are rejected", () => {
  assert.throws(() => validateNotes([before, before]));
  assert.throws(() => validateNotes(Array.from({ length: 101 }, (_, i) => ({ ...before, id: String(i) }))));
  assert.throws(() => validateNotes([{ ...before, text: "" }]));
  assert.throws(() => validateNotes([{ ...before, text: "x".repeat(5001) }]));
  assert.throws(() => validateNotes(Array.from({ length: 11 }, (_, i) => ({ ...before, id: String(i), text: "x".repeat(5000) }))));
});
test("schedule templates keep legacy provenance, allow before notes and reject invented during/after notes", () => {
  const schedule = { notes: "Existing template" };
  migrateNotes(schedule, "schedule");
  const legacy = (schedule as SessionRecord).noteEntries!;
  setScheduleNotes(schedule, [...legacy, before]);
  assert.equal(schedule.notes, "Existing template");
  for (const entry of [during, after]) assert.throws(() => setScheduleNotes(schedule, [entry]));
});
test("generated sessions copy template notes independently; template edits do not change history", () => {
  const records = initialRecords("UTC");
  records.jobs!.push({
    id: "study", name: "Study", color: "#123456", kind: "focused", parentId: null,
    goalMode: "all", createdAt: "2026-11-01T00:00:00Z", archivedAt: null,
  });
  records.schedules = [{
    id: "schedule", jobId: "study", name: "Block", start: "2026-11-06T10:00:00Z",
    durationMinutes: 30, every: { count: 1, unit: "day", anchor: "2026-11-06T10:00:00Z" },
     timezone: "UTC", notes: "", noteEntries: [structuredClone(before)], enabled: true, askForReview: false, publishToCalendar: true,
    nextStart: "2026-11-06T10:00:00Z", skipped: 0, lastIssue: null,
  }];
  materializeSchedules(records, Date.parse("2026-11-06T11:00:00Z"));
  materializePlannedSessions(records, Date.parse("2026-11-06T11:00:00Z"));
  const saved = records.sessions[0]!;
  assert.equal(saved.source, "scheduled"); assert.deepEqual(saved.noteEntries, [before]);
  records.schedules![0]!.noteEntries![0]!.text = "New future instructions";
  assert.equal(saved.noteEntries![0]!.text, before.text);
  migrateRecordNotes(records);
  assert.deepEqual(saved.noteEntries, [before]);
});
