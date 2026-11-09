import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { PlannedSessionRecord, Records, SessionRecord } from "./tracker-records";
import { migrateRecordNotes } from "./session-notes";
import { occurrence, recurrenceIndex } from "./recurrence";
import { scheduleCutoff } from "./schedule-ending";

export type GoogleEvent = {
  summary: string; description: string; start: { dateTime: string }; end: { dateTime: string };
  visibility: "private"; transparency: "transparent"; reminders: { useDefault: false };
  extendedProperties: { private: { steadySession: string; steadyOwner: string } };
};
export type Delivery = { body: GoogleEvent | null; hash: string; attempts: number; nextAt: number; error?: string };
export type Mapping = { eventId: string; generation: number; hash: string | null };
export type CalendarState = {
  mode: "automatic" | "manual"; refresh?: string; access?: string; accessExpires?: number;
  needsReauth: boolean; ready: boolean; destination?: { id: string; name: string };
  publishFrom?: string; excluded: string[]; mappings: Record<string, Mapping>;
  queue: Record<string, Delivery>; lastSyncedAt?: string; lastError?: string;
  oauth?: { hash: string; verifier: string; expires: number; sessionId: string; redirect: string };
};
export const initialCalendar = (): CalendarState => ({
  mode: "manual", needsReauth: false, ready: false, excluded: [], mappings: {}, queue: {},
});
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function key() {
  if (!process.env.SESSION_SECRET) throw new Error("Calendar encryption is not configured");
  return createHash("sha256").update(`steady-calendar-v1:${process.env.SESSION_SECRET}`).digest();
}
export function seal(value: string, owner: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(owner));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}
export function unseal(value: string, owner: string): string {
  const bytes = Buffer.from(value, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(owner)); decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}
export function sessionTitle(records: Records, session: SessionRecord): string {
  const name = records.jobs?.find(j => j.id === session.activityId)?.name
    ?? records.activities.find(j => j.id === session.activityId)?.name ?? "Deleted job";
  return session.task.trim() ? `${name}: ${session.task.trim()}` : name;
}
export function sessionDescription(session: SessionRecord, records?: Records): string {
  const sections = (["before", "during", "after", "legacy"] as const).map(phase => {
    const entries = session.noteEntries?.filter(n => n.phase === phase) ?? [];
    if (phase === "legacy" && !entries.length) return null;
    const heading = phase === "legacy" ? "Legacy notes (previously combined)"
      : phase[0].toUpperCase() + phase.slice(1);
    return `${heading}\n${entries.length ? entries.map(n => n.text).join("\n\n") : "(No notes)"}`;
  }).filter(Boolean);
  const achievements = (records?.goalEntries ?? [])
    .filter(entry => entry.sessionId === session.id)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
    .map(entry => {
      const goal = records?.goals?.find(g => g.id === entry.goalId);
      if (!goal) return null;
      return goal.kind === "quantity"
        ? `${goal.name}: ${entry.amount} ${goal.quantityUnit}`
        : `${goal.name}: completed`;
    }).filter((item): item is string => !!item);
  if (achievements.length) sections.push(`Habit completions\n${achievements.join("\n")}`);
  return sections.join("\n\n");
}
function sessionFromPlan(records: Records, plan: PlannedSessionRecord): SessionRecord {
  const job = records.jobs?.find(item => item.id === plan.jobId);
  const activity = records.activities.find(item => item.id === plan.jobId);
  return {
    id: plan.id,
    activityId: plan.jobId,
    start: plan.start,
    end: plan.end,
    task: plan.name,
    notes: "",
    afterNotes: "",
    noteEntries: structuredClone(plan.noteEntries ?? []),
    notesRevision: 0,
    kind: job?.kind ?? activity?.kind ?? "focused",
    groupId: null,
    source: plan.kind === "schedule" ? "scheduled" : "planned",
    scheduleId: plan.scheduleId,
    plannedSessionId: plan.id,
    publishToCalendar: plan.publishToCalendar ?? true,
    ...(plan.occurrenceIndex === null ? {} : { scheduleOccurrenceIndex: plan.occurrenceIndex }),
    jobPath: [],
    jobEdges: {},
  };
}
function publishedPlans(records: Records, now: number): PlannedSessionRecord[] {
  const pending = (records.plannedSessions ?? [])
    .filter(plan => ["planned", "needs_review"].includes(plan.status) && plan.publishToCalendar !== false);
  const persisted = new Set([
    ...(records.plannedSessions ?? [])
      .filter(plan => plan.kind === "schedule" && plan.scheduleId && plan.occurrenceIndex !== null)
      .map(plan => `${plan.scheduleId}:${plan.occurrenceIndex}`),
    ...records.sessions
      .filter(session => session.scheduleId && session.scheduleOccurrenceIndex !== undefined)
      .map(session => `${session.scheduleId}:${session.scheduleOccurrenceIndex}`),
  ]);
  const upcoming: PlannedSessionRecord[] = [];
  const horizon = now + 366 * 24 * 60 * 60 * 1000;
  for (const schedule of records.schedules ?? []) {
    if (!schedule.enabled) continue;
    schedule.publishToCalendar ??= true;
    schedule.publishOverrides ??= {};
    schedule.cancelledOccurrences ??= [];
    const duration = schedule.durationMinutes * 60000;
    const cutoff = scheduleCutoff(schedule);
    let index = Math.max(records.scheduleCursors?.[schedule.id] ?? 0,
      recurrenceIndex(schedule.every, now - duration, schedule.timezone));
    for (let count = 0; count < 1000 && index < 100000; count++, index++) {
      const start = occurrence(schedule.every, index, schedule.timezone);
      if (start > cutoff || start > horizon) break;
      if (start + duration <= now || schedule.cancelledOccurrences.includes(index) ||
        persisted.has(`${schedule.id}:${index}`)) continue;
      const publishToCalendar = schedule.publishOverrides[String(index)] ?? schedule.publishToCalendar;
      if (!publishToCalendar) continue;
      const id = createHash("sha256").update(`${schedule.id}:${index}`).digest("hex");
      upcoming.push({
        id,
        kind: "schedule",
        jobId: schedule.jobId,
        name: schedule.name,
        start: new Date(start).toISOString(),
        end: new Date(start + duration).toISOString(),
        noteEntries: structuredClone(schedule.noteEntries ?? []),
        askForReview: schedule.askForReview,
        publishToCalendar,
        status: "planned",
        scheduleId: schedule.id,
        occurrenceIndex: index,
        sessionId: null,
        createdAt: new Date(now).toISOString(),
        lastIssue: null,
      });
    }
  }
  return [...pending, ...upcoming];
}
export function eventBody(owner: string, records: Records, session: SessionRecord, now = Date.now()): GoogleEvent {
  const provisional = Math.max(Date.parse(session.start) + 30 * 60000,
    (Math.floor(now / (15 * 60000)) + 2) * 15 * 60000);
  const plan = records.plannedSessions?.find(item => item.id === session.id);
  const waiting = (plan && ["planned", "needs_review"].includes(plan.status)) ||
    !records.sessions.some(item => item.id === session.id);
  const planPreamble = waiting
    ? "Planned session — awaiting confirmation.\n\n" : "";
  const description = planPreamble + sessionDescription(session, records) + (!session.end
    ? "\n\nIn progress — the end is a provisional calendar display only. Tortes records actual elapsed time and replaces this end when you clock out." : "");
  return {
    summary: sessionTitle(records, session),
    // Google descriptions can render HTML. Notes remain literal text.
    description: description.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
    start: { dateTime: session.start }, end: { dateTime: session.end ?? new Date(provisional).toISOString() },
    visibility: "private", transparency: "transparent", reminders: { useDefault: false },
    extendedProperties: { private: { steadySession: session.id, steadyOwner: hash(owner) } },
  };
}
export const bodyHash = (body: GoogleEvent) => hash(JSON.stringify([
  body.summary, body.description, body.start.dateTime, body.end.dateTime,
  body.visibility, body.transparency, body.reminders.useDefault,
  body.extendedProperties.private.steadySession, body.extendedProperties.private.steadyOwner,
]));
export function desiredChanges(owner: string, state: CalendarState, records: Records, now = Date.now()): Record<string, Delivery> {
  const changes: Record<string, Delivery> = {};
  if (!state.destination || !state.ready) return changes;
  const excluded = new Set(state.excluded);
  const pendingPlans = publishedPlans(records, now).map(plan => sessionFromPlan(records, plan));
  const sessions = [
    ...records.sessions.filter(session => session.publishToCalendar !== false),
    ...pendingPlans,
  ];
  const ids = new Set(sessions.map(session => session.id));
  for (const session of sessions) {
    if (excluded.has(session.id) && session.start < (state.publishFrom ?? "") && !state.mappings[session.id]) continue;
    const body = eventBody(owner, records, session, now), digest = bodyHash(body);
    if (state.mappings[session.id]?.hash !== digest)
      changes[session.id] = { body, hash: digest, attempts: 0, nextAt: now };
  }
  for (const id of Object.keys(state.mappings)) if (!ids.has(id))
    changes[id] = { body: null, hash: "deleted", attempts: 0, nextAt: now };
  return changes;
}
export function accountDeletionEventIds(state: CalendarState, records: Records, deleteCompletedEvents: boolean, now = Date.now()): string[] {
  if (deleteCompletedEvents) return Object.keys(state.mappings);
  const pendingPlans = new Set((records.plannedSessions ?? [])
    .filter(plan => ["planned", "needs_review"].includes(plan.status)).map(plan => plan.id));
  const completed = new Set(records.sessions
    .filter(session => session.end && Date.parse(session.end) <= now && !pendingPlans.has(session.id))
    .map(session => session.id));
  // Any mapping without a completed session is unfinished, planned, or stale;
  // those events must be removed even when the user keeps completed history.
  return Object.keys(state.mappings).filter(id => !completed.has(id));
}
export function enqueue(owner: string, state: CalendarState, records: Records, now = Date.now()): void {
  const changes = desiredChanges(owner, state, records, now);
  // The latest automatic state supersedes unsent changes. Manual queues are
  // immutable snapshots of a deliberate Sync now request, including deletions.
  for (const id of Object.keys(state.queue)) if (!changes[id]) delete state.queue[id];
  for (const [id, next] of Object.entries(changes)) {
    const old = state.queue[id];
    state.queue[id] = old?.hash === next.hash ? old : next;
  }
}
export function mappedEventId(owner: string, calendar: string, session: string, generation = 0): string {
  // Hex is a subset of Google's base32hex alphabet. Persisted generations allow
  // replacing externally deleted/tombstoned events without retry duplicates.
  return `s${hash(JSON.stringify([owner, calendar, session, generation]))}`;
}
export function normalizeNotes(records: Records): Records { migrateRecordNotes(records); return records; }

const icsText = (text: string) => text.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n")
  .replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
export function foldLine(line: string): string {
  const lines: string[] = []; let current = "", bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    if (bytes + size > 75) { lines.push(current); current = " "; bytes = 1; }
    current += char; bytes += size;
  }
  lines.push(current); return lines.join("\r\n");
}
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
export function renderIcs(owner: string, records: Records, modified: Date): string {
  normalizeNotes(records);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tortes//Personal sessions//EN",
    "CALSCALE:GREGORIAN", "X-WR-CALNAME:Tortes sessions", "REFRESH-INTERVAL;VALUE=DURATION:PT1H"];
  const pendingPlans = publishedPlans(records, modified.getTime()).map(plan => sessionFromPlan(records, plan));
  const sessions = [
    ...records.sessions.filter(session => session.end && session.publishToCalendar !== false),
    ...pendingPlans,
  ].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  for (const session of sessions) {
    lines.push("BEGIN:VEVENT", `UID:${session.id}.${hash(owner).slice(0, 20)}@steady`,
      `DTSTAMP:${icsDate(modified.toISOString())}`, `LAST-MODIFIED:${icsDate(modified.toISOString())}`,
      `DTSTART:${icsDate(session.start)}`, `DTEND:${icsDate(session.end!)}`,
      `SUMMARY:${icsText(sessionTitle(records, session))}`, `DESCRIPTION:${icsText(sessionDescription(session, records))}`,
      "CLASS:PRIVATE", "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR"); return lines.map(foldLine).join("\r\n") + "\r\n";
}
