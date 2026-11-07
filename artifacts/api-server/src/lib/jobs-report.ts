import type { Records, Snapshot, SessionRecord } from "./tracker-records";
import { type Goal, type GoalStatus, type GoalPeriodResult, jobPath } from "./jobs-model";
import { dayKey, monday, addDays, midnight, eachDay, overlap } from "./tracker-time";

export function periodBounds(date: string, period: Goal["period"]): [string, string] {
  if (period === "day") return [date, addDays(date, 1)];
  if (period === "week") { const start = monday(date); return [start, addDays(start, 7)]; }
  const start = `${date.slice(0, 7)}-01`;
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return [start, d.toISOString().slice(0, 10)];
}

export function combineStatuses(statuses: GoalStatus[], mode: "any" | "all"): GoalStatus {
  const scored = statuses.filter(s => s !== "reference" && s !== "inactive");
  if (!scored.length) return statuses.includes("reference") ? "reference" : "inactive";
  if (mode === "any") {
    if (scored.includes("met")) return "met";
    if (scored.includes("pending")) return "pending";
  } else {
    if (scored.every(s => s === "met")) return "met";
    if (scored.includes("above-limit")) return "above-limit";
    if (scored.includes("missed")) return "missed";
    if (scored.includes("pending")) return "pending";
  }
  return scored.includes("above-limit") ? "above-limit" : "missed";
}

export function jobsReport(records: Records, selectedWeek: string, now = Date.now()):
  Pick<Snapshot, "jobs" | "goals" | "checkins" | "jobReports" | "insights"> {
  const jobs = records.jobs ?? [], goals = records.goals ?? [], checkins = records.checkins ?? [];
  const today = dayKey(now, records.timezone);
  const bounds = new Map<string, number>();
  const bound = (date: string) => {
    if (!bounds.has(date)) bounds.set(date, midnight(date, records.timezone));
    return bounds.get(date)!;
  };
  const sessionBounds = new Map<SessionRecord, [number, number]>(records.sessions.map(s =>
    [s, [Date.parse(s.start), s.end ? Date.parse(s.end) : now]]));
  const sessionPaths = new Map(records.sessions.map(s => [s, s.jobPath ?? jobPath(records, s.activityId)]));
  const associated = new Map(jobs.map(j => [j.id, records.sessions.filter(s =>
    s.kind === "focused" && sessionPaths.get(s)!.includes(j.id))]));
  const duration = (sessions: SessionRecord[], from: string, to: string, cutoff = now) =>
    sessions.reduce((n, s) => {
      const [start, end] = sessionBounds.get(s)!;
      return n + overlap(start, Math.min(end, cutoff), bound(from), bound(to));
    }, 0);
  const activeGoalOn = (goal: Goal, date: string) => {
    const periods = records.goalPeriods?.[goal.id] ?? [{
      start: goal.startsOn, end: goal.archivedAt ? dayKey(goal.archivedAt, records.timezone) : null,
    }];
    return date >= goal.startsOn && periods.some(p => date >= p.start && (!p.end || date <= p.end));
  };
  const activeJobOn = (jobId: string, date: string) => {
    const job = jobs.find(j => j.id === jobId)!;
    const periods = records.activePeriods[jobId] ?? [{ start: job.createdAt, end: job.archivedAt }];
    const firstWork = (associated.get(jobId) ?? []).map(s => dayKey(s.start, records.timezone)).sort()[0];
    const firstGoal = goals.filter(g => g.jobId === jobId).map(g => g.startsOn).sort()[0];
    const earliest = [dayKey(job.createdAt, records.timezone), firstWork, firstGoal]
      .filter((d): d is string => !!d).sort()[0]!;
    return periods.some((p, index) => date >= (index === 0 ? earliest : dayKey(p.start, records.timezone)) &&
      (!p.end || date <= dayKey(p.end, records.timezone)));
  };
  const versionAt = (goal: Goal, from: string, to: string, asOf: string) => {
    const versions = records.goalVersions?.[goal.id] ?? [];
    return [...versions].reverse().find(v => v.effectiveOn < to && v.effectiveOn <= asOf) ??
      { effectiveOn: from, targets: goal.targets, selected: goal.selected };
  };
  const evaluative = (goal: Goal, targets: Goal["targets"]) =>
    goal.kind === "checkbox" || targets.some(t => t.role !== "reference");
  const modeAt = (jobId: string, date: string) => {
    const versions = records.jobModes?.[jobId] ?? [];
    return [...versions].reverse().find(v => v.effectiveOn <= date)?.mode ??
      versions[0]?.mode ?? jobs.find(j => j.id === jobId)!.goalMode;
  };
  const cache = new Map<string, GoalPeriodResult>();
  const evaluate = (goal: Goal, asOf: string): GoalPeriodResult => {
    const key = `${goal.id}:${asOf}`;
    if (cache.has(key)) return cache.get(key)!;
    const [from, to] = periodBounds(asOf, goal.period);
    const closed = to <= addDays(asOf, 1) && to <= today;
    const through = addDays(asOf < today ? asOf : today, 1);
    const cutoff = Math.min(bound(through), now);
    const { targets } = versionAt(goal, from, to, asOf);
    const dates = eachDay(from, addDays(to < through ? to : through, -1))
      .filter(d => activeGoalOn(goal, d));
    const sessions = associated.get(goal.jobId) ?? [];
    const seconds = dates.reduce((n, d) => n + duration(sessions, d, addDays(d, 1), cutoff), 0);
    const completedCheckins = checkins.filter(c => c.goalId === goal.id && c.completed &&
      c.date >= from && c.date < to && c.date <= asOf && activeGoalOn(goal, c.date));
    const checked = completedCheckins.length > 0;
    const min = targets.find(t => t.role === "minimum")?.minutes;
    const max = targets.find(t => t.role === "maximum")?.minutes;
    const reference = targets.find(t => t.role === "reference")?.minutes;
    let status: GoalStatus = "pending";
    const scheduled = dates.length > 0;
    // Closed partial starting/archived periods are visible but unscored, rather
    // than counted as failures against a full week's/month's requirement.
    const fullSchedule = eachDay(from, addDays(to, -1)).every(d =>
      activeGoalOn(goal, d) && activeJobOn(goal.jobId, d));
    if (!scheduled || (closed && !fullSchedule)) status = "inactive";
    else if (!evaluative(goal, targets)) status = "reference";
    else if (goal.kind === "checkbox") status = checked ? "met" : closed ? "missed" : "pending";
    else if (max !== undefined && seconds > max * 60) status = "above-limit";
    else if (min !== undefined && seconds < min * 60) status = closed ? "missed" : "pending";
    else if (max !== undefined) status = closed ? "met" : "pending";
    else status = "met";

    let reachedAt: string | null = null;
    if (goal.kind === "checkbox") {
      reachedAt = completedCheckins.map(c => c.completedAt).filter((s): s is string => !!s).sort()[0] ?? null;
    } else if (status === "met" && max !== undefined) {
      reachedAt = new Date(bound(to)).toISOString();
    } else if (min !== undefined && seconds >= min * 60) {
      let accumulated = 0;
      const chunks: { start: number; end: number }[] = [];
      for (const d of dates) for (const s of sessions) {
        const [start, end] = sessionBounds.get(s)!;
        const left = Math.max(start, bound(d)), right = Math.min(end, bound(addDays(d, 1)), cutoff);
        if (right > left) chunks.push({ start: left, end: right });
      }
      chunks.sort((a, b) => a.start - b.start);
      for (const chunk of chunks) {
        const contribution = (chunk.end - chunk.start) / 1000;
        if (accumulated + contribution >= min * 60) {
          reachedAt = new Date(chunk.start + (min * 60 - accumulated) * 1000).toISOString(); break;
        }
        accumulated += contribution;
      }
    }
    const denominator = min ?? max ?? reference;
    const progressPercent = goal.kind === "checkbox" ? (checked ? 100 : 0) :
      denominator ? Math.min(100, seconds / (denominator * 60) * 100) : 0;
    const result = { periodStart: from, periodEnd: to, seconds, checked, status, progressPercent, closed, reachedAt };
    cache.set(key, result);
    return result;
  };

  const recentStart = addDays(today, -28), previousStart = addDays(today, -56);
  const jobReports: Snapshot["jobReports"] = jobs.map(job => {
    const sessions = associated.get(job.id) ?? [];
    const jobGoals = goals.filter(g => g.jobId === job.id);
    const goalReports = jobGoals.map(goal => {
      const history: GoalPeriodResult[] = [];
      let [from, to] = periodBounds(goal.startsOn, goal.period);
      while (from <= today) {
        const date = to <= today ? addDays(to, -1) : today;
        history.push(evaluate(goal, date));
        [from, to] = periodBounds(to, goal.period);
      }
      const scored = history.filter(h => h.closed && ["met", "missed", "above-limit"].includes(h.status));
      const completedPeriods = scored.filter(h => h.status === "met").length;
      return {
        goalId: goal.id, current: evaluate(goal, today), history,
        completedPeriods, eligiblePeriods: scored.length,
        consistencyRate: scored.length ? completedPeriods / scored.length * 100 : null,
      };
    });
    const reviewBuckets = new Map<string, { period: Goal["period"]; start: string; end: string; statuses: GoalStatus[] }>();
    for (const goalReport of goalReports) {
      const goal = jobGoals.find(g => g.id === goalReport.goalId)!;
      for (const item of goalReport.history) {
        const version = versionAt(goal, item.periodStart, item.periodEnd, addDays(item.periodEnd, -1));
        if (!item.closed || !version.selected || !["met", "missed", "above-limit"].includes(item.status)) continue;
        const key = `${goal.period}:${item.periodStart}`;
        const bucket = reviewBuckets.get(key) ?? { period: goal.period, start: item.periodStart, end: item.periodEnd, statuses: [] };
        bucket.statuses.push(item.status);
        reviewBuckets.set(key, bucket);
      }
    }
    const reviews: Snapshot["jobReports"][number]["reviews"] = [...reviewBuckets.values()].map(bucket => ({
      period: bucket.period, periodStart: bucket.start, periodEnd: bucket.end,
      status: combineStatuses(bucket.statuses, modeAt(job.id, addDays(bucket.end, -1))) as "met" | "missed" | "above-limit",
    })).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.period.localeCompare(b.period));
    const recent = reviews.filter(r => r.periodEnd > recentStart && r.periodEnd <= today);
    const previous = reviews.filter(r => r.periodEnd > previousStart && r.periodEnd <= recentStart);
    const completedPeriods = recent.filter(r => r.status === "met").length;
    const consistencyRate = recent.length ? completedPeriods / recent.length * 100 : null;
    const previousRate = previous.length ? previous.filter(r => r.status === "met").length / previous.length * 100 : null;
    const improvementPoints = recent.length >= 4 && previous.length >= 4 && consistencyRate !== null &&
      previousRate !== null ? consistencyRate - previousRate : null;
    const selectedCurrent = jobGoals.filter(g => g.selected && !g.archivedAt &&
      g.startsOn <= today).map(g => evaluate(g, today).status);
    const earliestWork = sessions.map(s => dayKey(s.start, records.timezone)).sort()[0] ?? today;
    const earliestGoal = jobGoals.map(g => g.startsOn).sort()[0] ?? today;
    const first = [dayKey(job.createdAt, records.timezone), earliestWork, earliestGoal].sort()[0]!;
    const last = job.archivedAt ? dayKey(job.archivedAt, records.timezone) : today;
    const days = eachDay(first, last < today ? last : today).map(date => {
      const dailyGoals = jobGoals.filter(g => activeGoalOn(g, date) &&
        versionAt(g, ...periodBounds(date, g.period), date).selected);
      return {
        date, seconds: duration(sessions, date, addDays(date, 1)),
        status: combineStatuses(dailyGoals.map(g => evaluate(g, date).status), modeAt(job.id, date)),
      };
    });
    const [monthStart, monthEnd] = periodBounds(today, "month");
    return {
      jobId: job.id,
      ownSeconds: sessions.filter(s => s.activityId === job.id).reduce((n, s) => {
        const [start, end] = sessionBounds.get(s)!; return n + Math.max(0, (end - start) / 1000);
      }, 0),
      totalSeconds: sessions.reduce((n, s) => {
        const [start, end] = sessionBounds.get(s)!; return n + Math.max(0, (end - start) / 1000);
      }, 0),
      todaySeconds: duration(sessions, today, addDays(today, 1)),
      weekSeconds: duration(sessions, selectedWeek, addDays(selectedWeek, 7)),
      monthSeconds: duration(sessions, monthStart, monthEnd),
      status: job.archivedAt ? "inactive" : combineStatuses(selectedCurrent, job.goalMode),
      goals: goalReports, days, reviews, consistencyRate, previousRate, improvementPoints,
      completedPeriods, eligiblePeriods: recent.length, recentPeriods: recent.length, previousPeriods: previous.length,
    };
  });
  const ranked = jobReports.filter(r => !jobs.find(j => j.id === r.jobId)!.archivedAt &&
    r.consistencyRate !== null && r.recentPeriods >= 4)
    .map(r => ({
      jobId: r.jobId, consistencyRate: r.consistencyRate!, improvementPoints: r.improvementPoints,
      eligiblePeriods: r.eligiblePeriods, recentPeriods: r.recentPeriods, previousPeriods: r.previousPeriods,
    }));
  return {
    jobs, goals, checkins, jobReports,
    insights: {
      mostImproved: ranked.filter(r => r.improvementPoints !== null && r.improvementPoints > 0)
        .sort((a, b) => b.improvementPoints! - a.improvementPoints!),
      mostConsistent: [...ranked].sort((a, b) => b.consistencyRate - a.consistencyRate),
      needsAttention: ranked.filter(r => r.consistencyRate < 100).sort((a, b) => a.consistencyRate - b.consistencyRate),
      methodology: "Consistency is the share of fully scheduled, completed goal-period reviews met in the last 28 days. " +
        "Goals with the same cadence are combined using that job's Either/All rule; daily, weekly and monthly reviews are then pooled, " +
        "not treated as equivalent daily requirements. Current and partial starting/archived periods, references and unselected goals are unscored. " +
        "Rankings need at least 4 recent reviews. Improvement compares the last 28 days with the preceding 28 days, " +
        "requires at least 4 reviews in each window, and is measured in percentage points. " +
        "Daily status is a snapshot using each goal's period-to-date, not a new completion of a weekly or monthly goal.",
    },
  };
}
