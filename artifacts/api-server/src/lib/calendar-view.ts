import type { Records } from "./tracker-records";
import { requireValue } from "./tracker-records";
import { addDays, midnight, validDay, validTimezone } from "./tracker-time";
import { recurrenceIndex, occurrence } from "./recurrence";
import { scheduleCutoff } from "./schedule-ending";

type Entry = {
  id: string;
  entryType: "session" | "plan";
  status: "actual" | "planned" | "needs_review" | "skipped" | "skipped_conflict";
  source: "manual" | "timer" | "planned" | "scheduled" | "event" | "schedule";
  jobId: string;
  name: string;
  start: string;
  end: string;
  plannedSessionId: string | null;
  sessionId: string | null;
  scheduleId: string | null;
  occurrenceIndex: number | null;
  publishToCalendar: boolean;
};

export function calendarView(records: Records, from: string, to: string, timezone: string, now = Date.now()): { entries: Entry[] } {
  requireValue(validDay(from) && validDay(to) && to >= from, "Choose a valid calendar date range.");
  requireValue(validTimezone(timezone), "Choose a valid timezone.");
  requireValue((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000 <= 62,
    "Calendar ranges cannot be longer than 63 days.");
  const rangeStart = midnight(from, timezone);
  const rangeEnd = midnight(addDays(to, 1), timezone);
  const entries: Entry[] = [];
  const inRange = (start: number, end: number) => start < rangeEnd && end > rangeStart;

  for (const session of records.sessions) {
    const start = Date.parse(session.start);
    const end = session.end ? Date.parse(session.end) : now;
    if (!inRange(start, end)) continue;
    const activity = records.activities.find(item => item.id === session.activityId);
    const source = ["manual", "timer", "scheduled", "planned"].includes(session.source ?? "")
      ? session.source as Entry["source"]
      : "manual";
    entries.push({
      id: session.id,
      entryType: "session",
      status: "actual",
      source,
      jobId: session.activityId,
      name: session.task || activity?.name || "Session",
      start: session.start,
      end: session.end ?? new Date(now).toISOString(),
      plannedSessionId: session.plannedSessionId ?? null,
      sessionId: session.id,
      scheduleId: session.scheduleId ?? null,
      occurrenceIndex: session.scheduleOccurrenceIndex ?? null,
      publishToCalendar: session.publishToCalendar !== false,
    });
  }

  const persistedOccurrences = new Set<string>();
  for (const plan of records.plannedSessions ?? []) {
    if (plan.kind === "schedule" && plan.scheduleId && plan.occurrenceIndex !== null) {
      persistedOccurrences.add(`${plan.scheduleId}:${plan.occurrenceIndex}`);
    }
    if (!(plan.status === "planned" || plan.status === "needs_review" ||
      plan.status === "skipped" || plan.status === "skipped_conflict")) continue;
    const start = Date.parse(plan.start), end = Date.parse(plan.end);
    if (!inRange(start, end)) continue;
    entries.push({
      id: plan.id,
      entryType: "plan",
      status: plan.status,
      source: plan.kind === "event" ? "event" : "schedule",
      jobId: plan.jobId,
      name: plan.name,
      start: plan.start,
      end: plan.end,
      plannedSessionId: plan.id,
      sessionId: null,
      scheduleId: plan.scheduleId,
      occurrenceIndex: plan.occurrenceIndex,
      publishToCalendar: plan.publishToCalendar !== false,
    });
  }

  for (const schedule of records.schedules ?? []) {
    if (!schedule.enabled) continue;
    schedule.publishToCalendar ??= true;
    schedule.publishOverrides ??= {};
    schedule.cancelledOccurrences ??= [];
    const cutoff = scheduleCutoff(schedule);
    const cursor = records.scheduleCursors?.[schedule.id] ?? 0;
    const duration = schedule.durationMinutes * 60000;
    let index = Math.max(cursor, recurrenceIndex(schedule.every, rangeStart - duration, schedule.timezone));
    for (let count = 0; count < 500 && index < 100000; count++, index++) {
      const start = occurrence(schedule.every, index, schedule.timezone);
      if (start >= rangeEnd || start > cutoff) break;
      if (schedule.cancelledOccurrences.includes(index)) continue;
      if (start + duration <= rangeStart || persistedOccurrences.has(`${schedule.id}:${index}`)) continue;
      entries.push({
        id: `${schedule.id}:${index}`,
        entryType: "plan",
        status: "planned",
        source: "schedule",
        jobId: schedule.jobId,
        name: schedule.name,
        start: new Date(start).toISOString(),
        end: new Date(start + duration).toISOString(),
        plannedSessionId: null,
        sessionId: null,
        scheduleId: schedule.id,
        occurrenceIndex: index,
        publishToCalendar: schedule.publishOverrides[String(index)] ?? schedule.publishToCalendar,
      });
    }
  }

  entries.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.name.localeCompare(b.name));
  return { entries };
}
