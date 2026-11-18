import { GetTrackerStateResponse } from "@workspace/api-zod";

export type Snapshot = ReturnType<typeof GetTrackerStateResponse.parse>;
export type Activity = Snapshot["activities"][number];
export type Session = Snapshot["sessions"][number];
export type SessionRecord = Session & { jobPath?: string[]; jobEdges?: Record<string, string[]> };
export type PlannedSessionRecord = Snapshot["plannedSessions"][number];
export type Group = Snapshot["groups"][number];
export type Habit = Snapshot["habits"][number];
export type ActivePeriod = { start: string; end: string | null };
export type BreakIntervalRecord = Snapshot["breakIntervals"][number] & {
  jobKind?: Session["kind"];
  jobGroupId?: string | null;
  jobPath?: string[];
  jobEdges?: Record<string, string[]>;
};
export type Records = {
  timezone: string;
  weekStartsOn?: number;
  weekStartHistory?: { effectiveOn: string; day: number }[];
  sessionGoalPresets?: Record<string, number[]>;
  activities: Activity[];
  groups: Group[];
  habits: Habit[];
  sessions: SessionRecord[];
  activePeriods: Record<string, ActivePeriod[]>;
  habitPeriods: Record<string, { start: string; end: string | null }[]>;
  habitHistory: Record<string, Snapshot["habitProgress"][number]["days"]>;
  schemaVersion?: number;
  jobs?: Snapshot["jobs"];
  goals?: Snapshot["goals"];
  checkins?: Snapshot["checkins"];
  goalEntries?: Snapshot["goalEntries"];
  goalVersions?: Record<string, {
    effectiveOn: string; targets: Snapshot["goals"][number]["targets"]; selected: boolean;
    quantityTarget?: number; quantityUnit?: string;
  }[]>;
  goalPeriods?: Record<string, { start: string; end: string | null }[]>;
  jobModes?: Record<string, { effectiveOn: string; mode: "any" | "all" }[]>;
  legacyBeforeJobs?: { activities: Activity[]; groups: Group[]; habits: Habit[] };
  schedules?: NonNullable<Snapshot["schedules"]>;
  scheduleCursors?: Record<string, number>;
  plannedSessions?: PlannedSessionRecord[];
  defaultBreakJobSeeded?: boolean;
  defaultBreakJobId?: string | null;
  routines?: Snapshot["routines"];
  routineProgress?: Snapshot["routineProgress"];
  breakIntervals?: BreakIntervalRecord[];
  savedPlaces?: { id: string; label: string; place: PlaceRecord }[];
  recentPlaces?: PlaceRecord[];
};

type PlaceRecord = NonNullable<Snapshot["jobs"][number]["defaultLocation"]>;

export class TrackerError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export function requireValue(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new TrackerError(message, status);
}

export function initialRecords(timezone: string): Records {
  return {
    timezone, weekStartsOn: 0, weekStartHistory: [{ effectiveOn: "2000-01-01", day: 0 }],
    sessionGoalPresets: {},
    activities: [], groups: [], sessions: [], habits: [],
    habitHistory: {}, habitPeriods: {}, activePeriods: {},
    schemaVersion: 2, jobs: [], goals: [], checkins: [], goalEntries: [], goalVersions: {},
    goalPeriods: {}, jobModes: {},
    routines: [], routineProgress: [], breakIntervals: [], plannedSessions: [],
    defaultBreakJobSeeded: false, defaultBreakJobId: null,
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

export function assertNoOverlap(records: Records, start: number, end: number, excludeId?: string, excludeBreakId?: string): void {
  requireValue(!records.sessions.some(s =>
    s.id !== excludeId && Date.parse(s.start) < end && (s.end ? Date.parse(s.end) : Infinity) > start,
  ) && !(records.breakIntervals ?? []).some(b =>
    b.id !== excludeBreakId && Date.parse(b.start) < end && (b.end ? Date.parse(b.end) : Infinity) > start,
  ), "This time overlaps another tracked interval. Correct the existing record first.", 409);
}

export function validateSessionTimes(records: Records, start: string, end: string, excludeId?: string, excludeBreakId?: string): void {
  const begin = Date.parse(start), finish = Date.parse(end);
  requireValue(Number.isFinite(begin) && Number.isFinite(finish), "Enter valid start and end times.");
  requireValue(finish > begin, "End time must be after start time.");
  requireValue(finish <= Date.now(), "Sessions cannot end in the future.");
  requireValue(begin >= Date.UTC(2000, 0, 1), "Session start must be in 2000 or later.");
  assertNoOverlap(records, begin, finish, excludeId, excludeBreakId);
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
