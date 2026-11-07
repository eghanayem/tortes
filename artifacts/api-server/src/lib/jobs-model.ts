import { randomUUID } from "node:crypto";
import { type Records, type Snapshot, requireValue } from "./tracker-records";
import { dayKey, validDay } from "./tracker-time";

export type Job = Snapshot["jobs"][number];
export type Goal = Snapshot["goals"][number];
export type Target = Goal["targets"][number];
export type GoalPeriodResult = Snapshot["jobReports"][number]["goals"][number]["current"];
export type GoalStatus = GoalPeriodResult["status"];

export function jobById(records: Records, id: string, allowArchived = false): Job {
  const job = records.jobs?.find(j => j.id === id);
  requireValue(job, "Job not found.", 404);
  requireValue(allowArchived || !job.archivedAt, "Restore this job before using it.");
  return job;
}

export function jobPath(records: Records, id: string): string[] {
  const path: string[] = [];
  let current: string | null = id;
  while (current) {
    requireValue(!path.includes(current), "A job cannot be its own ancestor.");
    path.push(current);
    current = records.jobs?.find(j => j.id === current)?.parentId ?? null;
  }
  return path;
}

export function validateParent(records: Records, id: string | null, parentId: string | null): void {
  if (!parentId) return;
  jobById(records, parentId);
  requireValue(!id || !jobPath(records, parentId).includes(id), "A job cannot be placed inside itself or one of its sub-jobs.");
}

export function validateTargets(kind: Goal["kind"], targets: Target[]): void {
  if (kind === "checkbox") {
    requireValue(targets.length === 0, "Checkbox goals do not need duration targets."); return;
  }
  requireValue(targets.length > 0, "Add at least one duration target.");
  const minimum = targets.filter(t => t.role === "minimum");
  const maximum = targets.filter(t => t.role === "maximum");
  requireValue(minimum.length <= 1 && maximum.length <= 1, "Use at most one minimum and one maximum per goal.");
  for (const target of targets) {
    requireValue(Number.isFinite(target.minutes) && target.minutes > 0 && target.minutes <= 44640,
      "Duration must be greater than zero and no more than 744 hours.");
  }
  requireValue(!minimum[0] || !maximum[0] || minimum[0].minutes <= maximum[0].minutes,
    "Maximum must be at least the minimum.");
}

export function syncJobActivities(records: Records): void {
  records.activities = (records.jobs ?? []).map(j => ({
    id: j.id, name: j.name, color: j.color, kind: j.kind, createdAt: j.createdAt,
    archivedAt: j.archivedAt, groupId: null, allocationHours: null,
  }));
}

// Migration runs once per locked workspace and keeps the original configuration
// as a backup. Only unchanged, never-used seed templates are hidden.
export function migrateJobs(records: Records): void {
  if (records.schemaVersion === 2) return;
  records.legacyBeforeJobs = structuredClone({
    activities: records.activities, groups: records.groups, habits: records.habits,
  });
  records.jobs = []; records.goals = []; records.checkins = [];
  records.goalVersions = {}; records.goalPeriods = {}; records.jobModes = {};
  const templates: Record<string, string> = {
    Studying: "#769482", Reading: "#BA9368", "Personal project": "#8B84AC",
  };
  const retained = records.activities.filter(a => {
    const used = records.sessions.some(s => s.activityId === a.id);
    const customHabit = records.habits.some(h => h.activityId === a.id &&
      (h.name !== "A little reading, every day" || h.goalMinutes !== 20));
    const original = templates[a.name] === a.color && a.kind === "focused" &&
      a.allocationHours == null && !a.archivedAt;
    const group = records.groups.find(g => g.id === a.groupId);
    const originalGroup = !group || (group.name === "Schoolwork" && group.lowerHours === 48 && group.upperHours === 50);
    return used || customHabit || !original || !originalGroup;
  });
  const groupJobs = new Map<string, string>();
  const now = new Date().toISOString();
  for (const group of records.groups) {
    const members = retained.filter(a => a.groupId === group.id);
    const originalGroup = group.name === "Schoolwork" && group.lowerHours === 48 &&
      group.upperHours === 50 && group.color === "#638470";
    if (!members.length && originalGroup) continue;
    const id = randomUUID();
    groupJobs.set(group.id, id);
    const createdAt = members.map(a => a.createdAt).sort()[0] ?? now;
    records.jobs.push({
      id, name: group.name, color: group.color, kind: "focused", parentId: null,
      goalMode: "all", createdAt, archivedAt: null,
    });
    records.activePeriods[id] = [{ start: createdAt, end: null }];
    // Existing planning budgets remain neutral references, not new obligations.
    const refs = [...new Set([group.lowerHours, group.upperHours])].filter(n => n > 0);
    if (refs.length) addMigratedGoal(records, {
      id: randomUUID(), jobId: id, name: "Weekly planning reference", kind: "duration", period: "week",
      targets: refs.map(hours => ({ role: "reference", minutes: hours * 60 })),
      startsOn: dayKey(createdAt, records.timezone), selected: true, archivedAt: null,
    });
  }
  for (const activity of retained) {
    records.jobs.push({
      id: activity.id, name: activity.name, color: activity.color, kind: activity.kind,
      parentId: activity.groupId ? groupJobs.get(activity.groupId) ?? null : null,
      goalMode: "all", createdAt: activity.createdAt, archivedAt: activity.archivedAt,
    });
    for (const habit of records.habits.filter(h => h.activityId === activity.id)) {
      addMigratedGoal(records, {
        id: habit.id, jobId: activity.id, name: habit.name, kind: "duration", period: "day",
        startsOn: habit.startDate, selected: true, archivedAt: habit.archivedAt,
        targets: [{ role: "minimum", minutes: habit.goalMinutes }],
      });
    }
  }
  for (const session of records.sessions) session.jobPath = jobPath(records, session.activityId);
  records.schemaVersion = 2;
  records.groups = []; records.habits = []; records.habitHistory = {};
  syncJobActivities(records);
}

function addMigratedGoal(records: Records, goal: Goal): void {
  records.goals!.push(goal);
  records.goalVersions![goal.id] = [{ effectiveOn: goal.startsOn, selected: goal.selected, targets: goal.targets }];
  records.goalPeriods![goal.id] = [{
    start: goal.startsOn, end: goal.archivedAt ? dayKey(goal.archivedAt, records.timezone) : null,
  }];
}

export function goalById(records: Records, id: string): Goal {
  const goal = records.goals?.find(g => g.id === id);
  requireValue(goal, "Goal not found.", 404);
  return goal;
}

export function saveGoalVersion(records: Records, goal: Goal): void {
  const effectiveOn = dayKey(Date.now(), records.timezone);
  const versions = (records.goalVersions ??= {})[goal.id] ??= [];
  const version = { effectiveOn, targets: structuredClone(goal.targets), selected: goal.selected };
  const existing = versions.findIndex(v => v.effectiveOn === effectiveOn);
  if (existing >= 0) versions[existing] = version; else versions.push(version);
  versions.sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
}

export function validateGoalStart(day: string): void {
  requireValue(validDay(day) && day >= "2000-01-01", "Choose a valid start date in 2000 or later.");
}
