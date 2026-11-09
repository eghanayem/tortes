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
  const path: string[] = [], visited = new Set<string>(), visiting = new Set<string>();
  const stack: { id: string; leave: boolean }[] = [{ id, leave: false }];
  while (stack.length) {
    const entry = stack.pop()!;
    if (entry.leave) { visiting.delete(entry.id); continue; }
    requireValue(!visiting.has(entry.id), "A job cannot be its own ancestor.");
    if (visited.has(entry.id)) continue;
    visiting.add(entry.id); visited.add(entry.id); path.push(entry.id);
    stack.push({ id: entry.id, leave: true });
    const job = records.jobs?.find(j => j.id === entry.id);
    for (const parent of parentIds(job)) stack.push({ id: parent, leave: false });
  }
  return path;
}

export function parentIds(job: Job | undefined): string[] {
  return job?.parentIds ?? (job?.parentId ? [job.parentId] : []);
}
export function sessionJobPath(records: Records, id: string): string[] {
  return jobPath(records, id).filter(jobId => !records.jobs?.find(j => j.id === jobId)?.archivedAt);
}
export function sessionJobEdges(records: Records, id: string, path = sessionJobPath(records, id)): Record<string, string[]> {
  return Object.fromEntries(path.map(jobId => [jobId,
    parentIds(records.jobs?.find(j => j.id === jobId)).filter(parent => path.includes(parent))]));
}
export function canTrackJob(records: Records, id: string): Job {
  const job = jobById(records, id);
  requireValue(job.trackDirect !== false || !records.jobs!.some(j => !j.archivedAt && parentIds(j).includes(id)),
    "Choose a sub-job. Direct tracking is disabled for this parent.");
  return job;
}
export function canClockInJob(records: Records, id: string): Job {
  const job = canTrackJob(records, id);
  requireValue(job.clockInEnabled !== false, "Clock-in is disabled for this job. You can still log checkbox or quantity completions.");
  return job;
}
export function upgradeJobModel(records: Records): void {
  records.goalEntries ??= [];
  for (const job of records.jobs ?? []) job.clockInEnabled ??= true;
  if ((records.schemaVersion ?? 0) >= 3) {
    for (const session of records.sessions) session.jobEdges ??=
      sessionJobEdges(records, session.activityId, session.jobPath ?? jobPath(records, session.activityId));
    return;
  }
  const today = dayKey(Date.now(), records.timezone);
  for (const job of records.jobs ?? []) {
    job.parentIds = parentIds(job); job.trackDirect ??= true;
    if (job.goalMode !== "all") {
      const versions = (records.jobModes ??= {})[job.id] ??= [
        { effectiveOn: dayKey(job.createdAt, records.timezone), mode: job.goalMode },
      ];
      const existing = versions.find(v => v.effectiveOn === today);
      if (existing) existing.mode = "all"; else versions.push({ effectiveOn: today, mode: "all" });
      job.goalMode = "all";
    }
  }
  // The older model was a tree and stored its exact ordered ancestry. Keep
  // those historical edges rather than reconstructing them after a move.
  for (const session of records.sessions) {
    const path = session.jobPath ?? jobPath(records, session.activityId);
    session.jobEdges ??= Object.fromEntries(path.map((id, index) => [id, path[index + 1] ? [path[index + 1]!] : []]));
  }
  records.schedules ??= []; records.scheduleCursors ??= {};
  records.schemaVersion = 3;
}

export function eraseJob(records: Records, id: string): void {
  const job = jobById(records, id, true);
  requireValue(job.archivedAt, "Archive this job before permanently deleting it.");
  requireValue(!records.sessions.some(s => !s.end && s.activityId === id), "Clock out before deleting this job.");
  requireValue(!(records.breakIntervals ?? []).some(b => !b.end && (b.jobId === id || b.jobPath?.includes(id))),
    "Stop the active break before deleting a job used by it.");
  const goalIds = new Set(records.goals!.filter(g => g.jobId === id).map(g => g.id));
  const scheduleIds = records.schedules?.filter(s => s.jobId === id).map(s => s.id) ?? [];
  const removedSessionIds = new Set(records.sessions.filter(s => s.activityId === id).map(s => s.id));
  records.sessions = records.sessions.filter(s => s.activityId !== id);
  for (const interval of records.breakIntervals ?? []) if (interval.sessionId && removedSessionIds.has(interval.sessionId)) {
    interval.sessionId = null;
    interval.jobId = null;
  }
  for (const entry of records.goalEntries ?? []) if (entry.sessionId && removedSessionIds.has(entry.sessionId)) {
    entry.sessionId = null;
    entry.ownsSession = false;
  }
  for (const session of records.sessions) {
    const oldPath = session.jobPath ?? jobPath(records, session.activityId);
    // Erasure must not re-evaluate unrelated historical paths. In particular,
    // old records may predate edge snapshots or have been moved since recording.
    if (!oldPath.includes(id) && !Object.values(session.jobEdges ?? {}).some(parents => parents.includes(id))) continue;
    const edges = session.jobEdges ?? sessionJobEdges(records, session.activityId,
      oldPath);
    delete edges[id];
    for (const node of Object.keys(edges)) edges[node] = edges[node]!.filter(p => p !== id);
    const reachable = new Set<string>(), stack = [session.activityId];
    while (stack.length) {
      const node = stack.pop()!;
      if (reachable.has(node)) continue;
      reachable.add(node); stack.push(...(edges[node] ?? []));
    }
    session.jobPath = oldPath.filter(node => reachable.has(node));
    session.jobEdges = Object.fromEntries(Object.entries(edges).filter(([node]) => reachable.has(node)));
  }
  records.jobs = records.jobs!.filter(j => j.id !== id);
  for (const child of records.jobs) {
    child.parentIds = parentIds(child).filter(p => p !== id);
    child.parentId = child.parentIds[0] ?? null;
  }
  records.goals = records.goals!.filter(g => !goalIds.has(g.id));
  records.checkins = records.checkins!.filter(c => !goalIds.has(c.goalId));
  records.goalEntries = (records.goalEntries ?? []).filter(entry => !goalIds.has(entry.goalId));
  records.schedules = records.schedules?.filter(s => s.jobId !== id);
  const removedRoutines = new Set((records.routines ?? [])
    .filter(routine => routine.jobId === id || routine.blocks?.some(block => block.kind === "work" && block.jobId === id))
    .map(routine => routine.id));
  requireValue(!records.sessions.some(session => !session.end && session.routineId && removedRoutines.has(session.routineId)),
    "Advance or stop the active routine before deleting a job used by it.", 409);
  requireValue(!(records.breakIntervals ?? []).some(interval => !interval.end && interval.routineId && removedRoutines.has(interval.routineId)),
    "Advance or stop the active routine before deleting a job used by it.", 409);
  records.routines = (records.routines ?? []).filter(routine => !removedRoutines.has(routine.id));
  records.routineProgress = (records.routineProgress ?? []).filter(progress => !removedRoutines.has(progress.routineId));
  if (records.defaultBreakJobId === id) records.defaultBreakJobId = null;
  for (const goalId of goalIds) {
    delete records.goalVersions?.[goalId]; delete records.goalPeriods?.[goalId];
    delete records.habitHistory[goalId]; delete records.habitPeriods[goalId];
  }
  for (const scheduleId of scheduleIds) delete records.scheduleCursors?.[scheduleId];
  delete records.activePeriods[id]; delete records.jobModes?.[id];
  // Do not retain an erased job in the obsolete migration backup.
  if (records.legacyBeforeJobs) {
    records.legacyBeforeJobs.activities = records.legacyBeforeJobs.activities.filter(a => a.id !== id);
    records.legacyBeforeJobs.habits = records.legacyBeforeJobs.habits.filter(h => h.activityId !== id && !goalIds.has(h.id));
  }
  syncJobActivities(records);
}

export function initializeDefaultBreakJob(records: Records): void {
  if (records.defaultBreakJobId && records.jobs?.some(job => job.id === records.defaultBreakJobId)) return;
  if (records.defaultBreakJobSeeded) {
    const existing = records.jobs?.find(job => job.name.trim().toLocaleLowerCase() === "break");
    if (existing) records.defaultBreakJobId = existing.id;
    return;
  }
  const existing = records.jobs?.find(job => job.name.trim().toLocaleLowerCase() === "break");
  if (existing) {
    records.defaultBreakJobSeeded = true;
    records.defaultBreakJobId = existing.id;
    return;
  }
  const now = new Date().toISOString();
  const id = randomUUID();
  records.jobs ??= [];
  records.jobs.push({
    id,
    name: "Break",
    description: "Time intentionally set aside to rest, recharge, eat, move, or enjoy free time. Track it here only when you want these periods represented as a job.",
    color: "#4E9C96",
    kind: "focused",
    parentId: null,
    parentIds: [],
    trackDirect: true,
    clockInEnabled: true,
    goalMode: "all",
    createdAt: now,
    archivedAt: null,
  });
  (records.activePeriods ??= {})[id] = [{ start: now, end: null }];
  (records.jobModes ??= {})[id] = [{ effectiveOn: dayKey(now, records.timezone), mode: "all" }];
  records.defaultBreakJobSeeded = true;
  records.defaultBreakJobId = id;
}

export function validateParent(records: Records, id: string | null, parentId: string | null): void {
  if (!parentId) return;
  jobById(records, parentId);
  requireValue(!id || !jobPath(records, parentId).includes(id), "A job cannot be placed inside itself or one of its sub-jobs.");
}

export function validateTargets(kind: Goal["kind"], targets: Target[]): void {
  if (kind !== "duration") {
    requireValue(targets.length === 0, "Checkbox and quantity goals do not need duration targets."); return;
  }
  requireValue(targets.length > 0, "Add at least one duration target.");
  const minimum = targets.filter(t => t.role === "minimum");
  const maximum = targets.filter(t => t.role === "maximum");
  requireValue(minimum.length <= 1 && maximum.length <= 1, "Use at most one minimum and one maximum per goal.");
  for (const target of targets) {
    requireValue(Number.isFinite(target.minutes) && target.minutes > 0 && target.minutes <= 5256000,
      "Duration must be greater than zero and no more than 5,256,000 minutes.");
  }
  requireValue(!minimum[0] || !maximum[0] || minimum[0].minutes <= maximum[0].minutes,
    "Maximum must be at least the minimum.");
}

export function validateQuantityGoal(kind: Goal["kind"], quantityTarget?: number, quantityUnit?: string): void {
  if (kind !== "quantity") {
    requireValue(quantityTarget === undefined && quantityUnit === undefined,
      "Only quantity goals can have a count target and unit.");
    return;
  }
  requireValue(Number.isSafeInteger(quantityTarget) && quantityTarget! >= 1 && quantityTarget! <= 1_000_000,
    "A quantity target must be a whole number from 1 to 1,000,000.");
  requireValue(typeof quantityUnit === "string" && quantityUnit.trim().length > 0 && quantityUnit.trim().length <= 40,
    "Enter a unit name of 1 to 40 characters.");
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
  if ((records.schemaVersion ?? 0) >= 2) return;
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
  const version = {
    effectiveOn, targets: structuredClone(goal.targets), selected: goal.selected,
    ...(goal.quantityTarget !== undefined ? { quantityTarget: goal.quantityTarget } : {}),
    ...(goal.quantityUnit !== undefined ? { quantityUnit: goal.quantityUnit } : {}),
  };
  const existing = versions.findIndex(v => v.effectiveOn === effectiveOn);
  if (existing >= 0) versions[existing] = version; else versions.push(version);
  versions.sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
}

export function validateGoalStart(day: string): void {
  requireValue(validDay(day) && day >= "2000-01-01", "Choose a valid start date in 2000 or later.");
}

// Correcting the initial boundary preserves later archive/restore gaps and all
// historical target revisions. An empty initial interval may be restored by a
// later correction; never discard it just because the new start is after it.
export function correctGoalStart(records: Records, goal: Goal, startsOn: string): void {
  validateGoalStart(startsOn);
  if (startsOn === goal.startsOn) return;
  const periods = (records.goalPeriods ??= {})[goal.id] ??= [{
    start: goal.startsOn, end: goal.archivedAt ? dayKey(goal.archivedAt, records.timezone) : null,
  }];
  if (periods[0]) periods[0].start = startsOn;
  goal.startsOn = startsOn;
}

export function eraseGoal(records: Records, id: string): void {
  const goal = goalById(records, id);
  requireValue(goal.archivedAt, "Archive this goal before permanently deleting it.");
  const removedSessionIds = new Set((records.goalEntries ?? [])
    .filter(entry => entry.goalId === id && entry.ownsSession && entry.sessionId)
    .map(entry => entry.sessionId!));
  records.sessions = records.sessions.filter(session => !removedSessionIds.has(session.id));
  for (const entry of records.goalEntries ?? []) if (entry.goalId !== id && entry.sessionId &&
    removedSessionIds.has(entry.sessionId)) {
    entry.sessionId = null;
    entry.ownsSession = false;
  }
  records.goals = records.goals!.filter(g => g.id !== id);
  records.checkins = records.checkins?.filter(c => c.goalId !== id);
  records.goalEntries = (records.goalEntries ?? []).filter(entry => entry.goalId !== id);
  delete records.goalVersions?.[id]; delete records.goalPeriods?.[id];
  delete records.habitHistory[id]; delete records.habitPeriods[id];
  records.habits = records.habits.filter(h => h.id !== id);
  if (records.legacyBeforeJobs)
    records.legacyBeforeJobs.habits = records.legacyBeforeJobs.habits.filter(h => h.id !== id);
}
