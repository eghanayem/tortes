import type { Records, Snapshot, Session } from "./tracker-records";
import { dayKey, midnight, startOfWeek, addDays, overlap, eachDay } from "./tracker-time";
import { jobsReport } from "./jobs-report";
import { focusReport } from "./focus-routines";

export function report(records: Records, selectedWeek?: string): Snapshot {
  const now = Date.now(), timezone = records.timezone;
  const today = dayKey(now, timezone);
  const weekStartsOn = records.weekStartsOn ?? 0;
  const weekOf = (date: string) => startOfWeek(date, weekStartsOn);
  const currentWeek = weekOf(today);
  const weekStart = selectedWeek ? weekOf(selectedWeek) : currentWeek;
  const weekEnd = addDays(weekStart, 7);
  const boundaries = new Map<string, number>();
  const bound = (date: string) => {
    if (!boundaries.has(date)) boundaries.set(date, midnight(date, timezone));
    return boundaries.get(date)!;
  };
  const todayStart = bound(today), todayEnd = bound(addDays(today, 1));
  const weekFrom = bound(weekStart), weekTo = bound(weekEnd);
  const secondsIn = (s: Session, from: number, to: number) =>
    overlap(Date.parse(s.start), s.end ? Date.parse(s.end) : now, from, to);
  const allSeconds = (s: Session) => Math.max(0, ((s.end ? Date.parse(s.end) : now) - Date.parse(s.start)) / 1000);

  const activityTotals = records.activities.map(activity => {
    const sessions = records.sessions.filter(s => s.activityId === activity.id);
    const periods = (records.activePeriods[activity.id] ?? [{ start: activity.createdAt, end: activity.archivedAt }])
      .map(p => ({ ...p }));
    // A forgotten historical session establishes the beginning of tracking,
    // but does not add zero-work weeks before its first recorded date.
    const earliest = sessions.reduce((min, s) => s.start < min ? s.start : min, activity.createdAt);
    if (periods[0] && earliest < periods[0].start) periods[0].start = earliest;
    const weeks = new Set<string>();
    for (const period of periods) {
      const last = period.end ? weekOf(dayKey(period.end, timezone)) : currentWeek;
      for (let wk = weekOf(dayKey(period.start, timezone)); wk <= last && wk < currentWeek; wk = addDays(wk, 7)) {
        if (bound(addDays(wk, 7)) > Date.parse(period.start) &&
            bound(wk) < (period.end ? Date.parse(period.end) : now)) weeks.add(wk);
      }
    }
    let completedSeconds = 0;
    for (const wk of weeks) {
      for (const session of sessions) completedSeconds += secondsIn(session, bound(wk), bound(addDays(wk, 7)));
    }
    return {
      activityId: activity.id,
      todaySeconds: sessions.reduce((n, s) => n + secondsIn(s, todayStart, todayEnd), 0),
      weekSeconds: sessions.reduce((n, s) => n + secondsIn(s, weekFrom, weekTo), 0),
      totalSeconds: sessions.reduce((n, s) => n + allSeconds(s), 0),
      completedWeekAverageSeconds: weeks.size ? completedSeconds / weeks.size : 0,
      completedWeekCount: weeks.size,
    };
  });

  const dayTotals = eachDay(weekStart, addDays(weekEnd, -1)).map(date => {
    const from = bound(date), to = bound(addDays(date, 1));
    return {
      date,
      focusedSeconds: records.sessions.filter(s => s.kind === "focused").reduce((n, s) => n + secondsIn(s, from, to), 0),
      obligationSeconds: records.sessions.filter(s => s.kind === "obligation").reduce((n, s) => n + secondsIn(s, from, to), 0),
    };
  });

  const budgets = records.groups.map(group => {
    const actualSeconds = records.sessions.filter(s => s.kind === "focused" && s.groupId === group.id)
      .reduce((n, s) => n + secondsIn(s, weekFrom, weekTo), 0);
    return {
      groupId: group.id, actualSeconds,
      remainingLowerSeconds: Math.max(0, group.lowerHours * 3600 - actualSeconds),
      remainingUpperSeconds: Math.max(0, group.upperHours * 3600 - actualSeconds),
      status: actualSeconds < group.lowerHours * 3600 ? "below-range" as const :
        actualSeconds <= group.upperHours * 3600 ? "within-range" as const : "above-range" as const,
    };
  });

  const habitProgress = records.habits.map(habit => {
    const archivedDay = habit.archivedAt ? dayKey(habit.archivedAt, timezone) : today;
    const lastDay = archivedDay < today ? archivedDay : today;
    const sessions = records.sessions.filter(s => s.activityId === habit.activityId)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const periods = records.habitPeriods?.[habit.id] ?? [{ start: habit.startDate, end: archivedDay }];
    const days = eachDay(habit.startDate, lastDay)
      .filter(date => periods.some(period => date >= period.start && (!period.end || date <= period.end)))
      .map(date => {
      const from = bound(date), to = bound(addDays(date, 1));
      let seconds = 0, reachedAt: string | null = null;
      for (const session of sessions) {
        const contribution = secondsIn(session, from, to);
        if (!reachedAt && seconds + contribution >= habit.goalMinutes * 60) {
          reachedAt = new Date(Math.max(Date.parse(session.start), from) +
            (habit.goalMinutes * 60 - seconds) * 1000).toISOString();
        }
        seconds += contribution;
      }
      return { date, seconds, completed: seconds >= habit.goalMinutes * 60, reachedAt };
    });
    // One durable record per habit/date. Edits replace the recomputed result,
    // never append a second achievement for a second session.
    records.habitHistory[habit.id] = days;
    const completedDays = days.filter(d => d.completed).length;
    const weekly = days.filter(d => d.date >= currentWeek && d.date <= today);
    return {
      habitId: habit.id, todaySeconds: days.find(d => d.date === today)?.seconds ?? 0,
      completedDays, scheduledDays: days.length,
      consistencyRate: days.length ? completedDays / days.length * 100 : 0,
      weeklyCompletionRate: weekly.length ? weekly.filter(d => d.completed).length / weekly.length * 100 : 0,
      totalSeconds: days.reduce((n, d) => n + d.seconds, 0), days,
    };
  });
  const starts = records.activities.map(a => a.createdAt).concat(records.sessions.map(s => s.start));
  const earliest = starts.sort()[0] ?? new Date(now).toISOString();
  const weekHistory = [];
  for (let wk = weekOf(dayKey(earliest, timezone)); wk <= currentWeek; wk = addDays(wk, 7)) {
    weekHistory.push({
      weekStart: wk, partial: wk === currentWeek,
      focusedSeconds: records.sessions.filter(s => s.kind === "focused").reduce((n, s) =>
        n + secondsIn(s, bound(wk), bound(addDays(wk, 7))), 0),
    });
  }
  return {
    ...jobsReport(records, weekStart, now),
    ...focusReport(records),
    timezone, today, weekStart, weekEnd, weekStartsOn, sessionGoalPresets: records.sessionGoalPresets ?? {},
    generatedAt: new Date(now).toISOString(),
    activities: records.activities, groups: records.groups, habits: records.habits,
    plannedSessions: records.plannedSessions ?? [],
    sessions: records.sessions.filter(s => s.end !== null).sort((a, b) => Date.parse(b.start) - Date.parse(a.start)),
    activeSession: records.sessions.find(s => s.end === null) ?? null,
    dayTotals, activityTotals, budgets, habitProgress, weekHistory,
  };
}
