import { createHash, randomUUID } from "node:crypto";
import type { Records, SessionRecord } from "./tracker-records";
import { requireValue } from "./tracker-records";

export type Note = NonNullable<SessionRecord["noteEntries"]>[number];
type NoteOwner = { notes: string; noteEntries?: Note[]; afterNotes?: string; notesRevision?: number };
const migrationId = (id: string, phase: string) =>
  createHash("sha256").update(`steady-note:${id}:${phase}`).digest("hex");
// JSONB preserves array order, not object key order. Compare ordered scalar
// values so a database round trip cannot turn unchanged fixed notes into edits.
const noteKey = (entries: Note[]) => JSON.stringify(entries.map(n => [n.id, n.phase, n.text]));

// Strings with ambiguous historical provenance stay ambiguous. Never infer
// "before" or "during" from the time at which the migration runs.
export function migrateNotes(owner: NoteOwner, id: string): void {
  if (owner.noteEntries === undefined) {
    owner.noteEntries = [
      ...(owner.notes ? [{ id: migrationId(id, "legacy"), phase: "legacy" as const, text: owner.notes }] : []),
      ...(owner.afterNotes ? [{ id: migrationId(id, "after"), phase: "after" as const, text: owner.afterNotes }] : []),
    ];
  }
  owner.notesRevision ??= 0;
}

export function migrateRecordNotes(records: Records): void {
  for (const session of records.sessions) migrateNotes(session, session.id);
  for (const schedule of records.schedules ?? []) migrateNotes(schedule, schedule.id);
}

export function validateNotes(entries: Note[], phases: Note["phase"][] = ["before", "during", "after", "legacy"]): void {
  requireValue(entries.length <= 100, "Keep each session or schedule to 100 notes.");
  requireValue(new Set(entries.map(n => n.id)).size === entries.length, "Each note needs its own unique ID.");
  requireValue(entries.every(n => phases.includes(n.phase)), `Only ${phases.join(" or ")} notes are allowed here.`);
  requireValue(entries.every(n => n.id.length > 0 && n.id.length <= 100 && n.text.length > 0 && n.text.length <= 5000),
    "Each note needs an ID and 1–5,000 characters.");
  requireValue(entries.reduce((total, n) => total + n.text.length, 0) <= 50000, "Notes can contain at most 50,000 characters in total.");
}

export function notesProjection(owner: NoteOwner): void {
  owner.notes = (owner.noteEntries ?? []).filter(n => n.phase === "legacy").map(n => n.text).join("\n\n");
  if ("afterNotes" in owner) owner.afterNotes = (owner.noteEntries ?? []).filter(n => n.phase === "after").map(n => n.text).join("\n\n");
}

export function replaceSessionNotes(session: SessionRecord, entries: Note[], expectedRevision: number | undefined,
  expectedActiveId?: string): void {
  migrateNotes(session, session.id);
  requireValue(expectedRevision === session.notesRevision, "These notes changed. Reload the latest notes before saving; your draft has not been applied.", 409);
  validateNotes(entries);
  if (session.end === null) {
    requireValue(expectedActiveId === session.id, "The active session changed. Refresh before saving notes.", 409);
    const fixed = (list: Note[]) => list.filter(n => n.phase !== "during");
    requireValue(noteKey(fixed(entries)) === noteKey(fixed(session.noteEntries!)),
      "While clocked in, only during notes can change. Before and after notes can be edited once the session is completed.");
  } else {
    requireValue(expectedActiveId === undefined, "This session has already ended. Edit its completed notes in Sessions.", 409);
  }
  if (noteKey(session.noteEntries!) !== noteKey(entries)) {
    session.noteEntries = structuredClone(entries);
    session.notesRevision!++;
    notesProjection(session);
  }
}

export function clockInNotes(entries?: Note[], oldBeforeText?: string): Note[] {
  const result = entries ?? (oldBeforeText ? [{ id: randomUUID(), phase: "before" as const, text: oldBeforeText }] : []);
  validateNotes(result, ["before"]);
  return structuredClone(result);
}

export function appendAfterNotes(session: SessionRecord, entries?: Note[], oldAfterText?: string): void {
  migrateNotes(session, session.id);
  const additions = entries ?? (oldAfterText ? [{ id: randomUUID(), phase: "after" as const, text: oldAfterText }] : []);
  validateNotes(additions, ["after"]);
  const combined = [...session.noteEntries!, ...additions];
  validateNotes(combined);
  if (additions.length) {
    session.noteEntries = structuredClone(combined);
    session.notesRevision!++;
    notesProjection(session);
  }
}

export function setScheduleNotes(schedule: NoteOwner, entries: Note[]): void {
  validateNotes(entries, ["before", "legacy"]);
  schedule.noteEntries = structuredClone(entries);
  notesProjection(schedule);
}
