import { randomUUID } from "node:crypto";
import { GetTrackerStateResponse } from "@workspace/api-zod";
import { dayKey } from "./tracker-time";

export type Snapshot = ReturnType<typeof GetTrackerStateResponse.parse>;
export type Activity = Snapshot["activities"][number];
export type Session = Snapshot["sessions"][number];
export type Group = Snapshot["groups"][number];
export type Habit = Snapshot["habits"][number];
export type ActivePeriod = { start: string; end: string | null };
export type Records = {
  timezone: string;
  activities: Activity[];
  groups: Group[];
  habits: Habit[];
  sessions: Session[];
  activePeriods: Record<string, ActivePeriod[]>;
  habitPeriods: Record<string, { start: string; end: string | null }[]>;
  habitHistory: Record<string, Snapshot["habitProgress"][number]["days"]>;
};

export class TrackerError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function requireValue(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new TrackerError(message, status);
}

export function initialRecords(timezone: string): Records {
  const now = new Date().toISOString();
  const schoolId = randomUUID();
  const groups: Group[] = [{
    id: schoolId, name: "Schoolwork", color: "#638470", lowerHours: 48, upperHours: 50,
  }];
  const activities: Activity[] = [
    { id: randomUUID(), name: "Studying", color: "#769482", kind: "focused", groupId: schoolId, allocationHours: null, createdAt: now, archivedAt: null },
    { id: randomUUID(), name: "Reading", color: "#BA9368", kind: "focused", groupId: null, allocationHours: null, createdAt: now, archivedAt: null },
    { id: randomUUID(), name: "Personal project", color: "#8B84AC", kind: "focused", groupId: null, allocationHours: null, createdAt: now, archivedAt: null },
  ];
  const habitId = randomUUID();
  const habitStart = dayKey(now, timezone);
  return {
    timezone, activities, groups, sessions: [], habitHistory: {},
    habitPeriods: { [habitId]: [{ start: habitStart, end: null }] },
    activePeriods: Object.fromEntries(activities.map(a => [a.id, [{ start: now, end: null }]])),
    habits: [{
      id: habitId, activityId: activities[1]!.id, name: "A little reading, every day",
      goalMinutes: 20, startDate: habitStart, archivedAt: null,
    }],
  };
}

export function activityById(records: Records, id: string, allowArchived = false): Activity {
  const activity = records.activities.find(a => a.id === id);
  requireValue(activity, "Activity not found.", 404);
  requireValue(allowArchived || !activity.archivedAt, "Restore this activity before starting a session.");
  return activity;
}

export function validateGroup(records: Records, id: string | null | undefined): void {
  requireValue(id == null || records.groups.some(g => g.id === id), "Group not found.");
}

export function activeSession(records: Records): Session | undefined {
  return records.sessions.find(s => s.end === null);
}

export function assertNoOverlap(records: Records, start: number, end: number, excludeId?: string): void {
  requireValue(!records.sessions.some(s =>
    s.id !== excludeId && Date.parse(s.start) < end && (s.end ? Date.parse(s.end) : Infinity) > start,
  ), "This time overlaps another session. Correct the existing session first.", 409);
}

export function validateSessionTimes(records: Records, start: string, end: string, excludeId?: string): void {
  const begin = Date.parse(start), finish = Date.parse(end);
  requireValue(Number.isFinite(begin) && Number.isFinite(finish), "Enter valid start and end times.");
  requireValue(finish > begin, "End time must be after start time.");
  requireValue(finish <= Date.now(), "Sessions cannot end in the future.");
  requireValue(begin >= Date.UTC(2000, 0, 1), "Session start must be in 2000 or later.");
  assertNoOverlap(records, begin, finish, excludeId);
}

export function checkName(value: string): string {
  const name = value.trim();
  requireValue(name.length > 0, "Enter a name.");
  return name;
}

export function checkColor(value: string): string {
  requireValue(/^#[0-9a-f]{6}$/i.test(value), "Choose a valid six-digit color.");
  return value;
}
