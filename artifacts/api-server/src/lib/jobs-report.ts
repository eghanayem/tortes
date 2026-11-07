import type { Records, Snapshot, SessionRecord } from "./tracker-records";
import { type Goal, type GoalStatus, type GoalPeriodResult, jobPath, parentIds } from "./jobs-model";
import { dayKey, startOfWeek, addDays, midnight, eachDay, overlap } from "./tracker-time";
import { goalWindow, occurrence, recurrenceIndex } from "./recurrence";
import { allocationReports } from "./job-allocations";
import { goalEligibleOn } from "./date-eligibility";

export function periodBounds(date: string, period: Goal["period"], weekStartsOn = 0): [string, string] {
  if (period === "day") return [date, addDays(date, 1)];
  if (period === "week") { const start = startOfWeek(date, weekStartsOn); return [start, addDays(start, 7)]; }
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
  Pick<Snapshot, "jobs" | "goals" | "checkins" | "goalEntries" | "jobReports" | "insights" | "schedules"> {
  const jobs = records.jobs ?? [], goals = records.goals ?? [], checkins = records.checkins ?? [];
  const goalEntries = records.goalEntries ?? [];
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
  const instant = (value: string) => value.length === 10 ? bound(value) : Date.parse(value);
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
      versions[0] ?? {
        effectiveOn: from, targets: goal.targets, selected: goal.selected,
        quantityTarget: goal.quantityTarget, quantityUnit: goal.quantityUnit,
      };
  };
  const evaluative = (goal: Goal, targets: Goal["targets"]) =>
    goal.kind === "checkbox" || goal.kind === "quantity" || targets.some(t => t.role !== "reference");
  const modeAt = (jobId: string, date: string) => {
    const versions = records.jobModes?.[jobId] ?? [];
    return [...versions].reverse().find(v => v.effectiveOn <= date)?.mode ??
      versions[0]?.mode ?? jobs.find(j => j.id === jobId)!.goalMode;
  };
  const cache = new Map<string, GoalPeriodResult>();
  const evaluate = (goal: Goal, asOf: string): GoalPeriodResult => {
    const key = `${goal.id}:${asOf}`;
    if (cache.has(key)) return cache.get(key)!;
    const asOfDay = asOf.length === 10 ? asOf : dayKey(asOf, records.timezone);
    const cutoff = asOf.length === 10 ? Math.min(bound(addDays(asOfDay, 1)), now) : Math.min(Date.parse(asOf) + 1, now);
    // Date-only snapshots represent the live instant, including an exact
    // recurrence boundary. Historical snapshots are the final millisecond of
    // their window, so keep them on the window that was just evaluated.
    const windowInstant = asOf.length === 10 ? Math.min(cutoff, now) : Math.min(cutoff - 1, now);
    const window = goalWindow(goal, windowInstant, records.timezone, records);
    const { from, to, start, end } = window;
    const closed = end <= cutoff;
    const version = versionAt(goal, from, to, asOfDay);
    const { targets } = version;
    const quantityTarget = version.quantityTarget ?? goal.quantityTarget;
    const quantityUnit = version.quantityUnit ?? goal.quantityUnit;
    const firstDay = dayKey(start, records.timezone), lastDay = dayKey(end - 1, records.timezone);
    const dates = eachDay(firstDay, dayKey(Math.min(end, cutoff) - 1, records.timezone))
      .filter(d => activeGoalOn(goal, d) && goalEligibleOn(records, goal, d));
    const sessions = associated.get(goal.jobId) ?? [];
    const chunks: { start: number; end: number; date: string }[] = [];
    for (const date of dates) for (const session of sessions) {
      const [left, right] = sessionBounds.get(session)!;
      const begin = Math.max(left, start, bound(date));
      const finish = Math.min(right, end, bound(addDays(date, 1)), cutoff);
      if (finish > begin) chunks.push({ start: begin, end: finish, date });
    }
    const seconds = chunks.reduce((n, c) => n + (c.end - c.start) / 1000, 0);
    const completedCheckins = checkins.filter(c => c.goalId === goal.id && c.completed &&
      c.date >= firstDay && c.date <= lastDay && c.date <= asOfDay && activeGoalOn(goal, c.date) &&
      goalEligibleOn(records, goal, c.date) &&
      (!goal.recurrence || !["minute", "hour"].includes(goal.recurrence.unit) ||
        (!!c.completedAt && Date.parse(c.completedAt) >= start && Date.parse(c.completedAt) < end)));
    const completedEntries = goalEntries.filter(entry => entry.goalId === goal.id && goal.kind === "checkbox" &&
      Date.parse(entry.occurredAt) >= start && Date.parse(entry.occurredAt) < Math.min(end, cutoff) &&
      dayKey(entry.occurredAt, records.timezone) <= asOfDay &&
      activeGoalOn(goal, dayKey(entry.occurredAt, records.timezone)) &&
      goalEligibleOn(records, goal, dayKey(entry.occurredAt, records.timezone)) &&
      (!goal.recurrence || !["minute", "hour"].includes(goal.recurrence.unit) ||
        (Date.parse(entry.occurredAt) >= start && Date.parse(entry.occurredAt) < end)));
    const qualifiedDays = new Set([
      ...completedCheckins.map(c => c.date),
      ...completedEntries.map(entry => dayKey(entry.occurredAt, records.timezone)),
    ]);
    if (goal.daysRequired !== undefined) {
      const byDay = new Map<string, number>();
      for (const chunk of chunks) byDay.set(chunk.date, (byDay.get(chunk.date) ?? 0) + (chunk.end - chunk.start) / 60_000);
      for (const [date, minutes] of byDay) if (minutes > 0 && minutes >= (goal.qualifyingMinutes ?? 0)) qualifiedDays.add(date);
    }
    const requiredDays = goal.daysRequired ?? 1, completedDays = qualifiedDays.size;
    const checked = completedDays >= requiredDays;
    const min = targets.find(t => t.role === "minimum")?.minutes;
    const max = targets.find(t => t.role === "maximum")?.minutes;
    const reference = targets.find(t => t.role === "reference")?.minutes;
    const quantityEntries = goal.kind === "quantity" ? goalEntries.filter(entry => entry.goalId === goal.id &&
      Date.parse(entry.occurredAt) >= start && Date.parse(entry.occurredAt) < Math.min(end, cutoff) &&
      dayKey(entry.occurredAt, records.timezone) <= asOfDay &&
      activeGoalOn(goal, dayKey(entry.occurredAt, records.timezone)) &&
      goalEligibleOn(records, goal, dayKey(entry.occurredAt, records.timezone))) : [];
    const quantity = quantityEntries.reduce((sum, entry) => sum + entry.amount, 0);
    let status: GoalStatus = "pending";
    const scheduled = dates.length > 0 && (!goal.recurrence || start >= Date.parse(goal.recurrence.anchor));
    // Closed partial starting/archived periods are visible but unscored, rather
    // than counted as failures against a full week's/month's requirement.
    const fullSchedule = !window.partial && eachDay(firstDay, lastDay).filter(d => goalEligibleOn(records, goal, d)).every(d =>
      activeGoalOn(goal, d) && activeJobOn(goal.jobId, d));
    if (!scheduled || (closed && !fullSchedule)) status = "inactive";
    else if (!evaluative(goal, targets)) status = "reference";
    else if (goal.kind === "quantity") status = quantity >= (quantityTarget ?? Infinity) ? "met" : closed ? "missed" : "pending";
    else if (goal.kind === "checkbox") status = checked ? "met" : closed ? "missed" : "pending";
    else if (max !== undefined && seconds > max * 60) status = "above-limit";
    else if (min !== undefined && seconds < min * 60) status = closed ? "missed" : "pending";
    else if (max !== undefined) status = closed ? "met" : "pending";
    else status = "met";

    let reachedAt: string | null = null;
    if (goal.kind === "checkbox") {
      if (checked) {
        const completions = [...qualifiedDays].sort().map(date => {
          const check = completedCheckins.find(c => c.date === date)?.completedAt;
          const dayChunks = chunks.filter(c => c.date === date).sort((a, b) => a.start - b.start);
          let remaining = (goal.qualifyingMinutes ?? 0) * 60000;
          let time: number | null = null;
          for (const chunk of dayChunks) {
            if (chunk.end - chunk.start >= remaining) { time = chunk.start + Math.max(1, remaining); break; }
            remaining -= chunk.end - chunk.start;
          }
          const values = [check ? Date.parse(check) : null, time].filter((n): n is number => n !== null);
          return values.length ? Math.min(...values) : null;
        }).filter((n): n is number => n !== null).sort((a, b) => a - b);
        reachedAt = completions[requiredDays - 1] ? new Date(completions[requiredDays - 1]!).toISOString() : null;
      }
    } else if (goal.kind === "quantity" && status === "met") {
      let accumulated = 0;
      for (const entry of [...quantityEntries].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))) {
        accumulated += entry.amount;
        if (accumulated >= (quantityTarget ?? Infinity)) { reachedAt = entry.occurredAt; break; }
      }
    } else if (status === "met" && max !== undefined) {
      reachedAt = new Date(end).toISOString();
    } else if (min !== undefined && seconds >= min * 60) {
      let accumulated = 0;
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
    const progressPercent = goal.kind === "checkbox" ? Math.min(100, completedDays / requiredDays * 100) :
      goal.kind === "quantity" ? Math.min(100, quantity / (quantityTarget ?? 1) * 100) :
        denominator ? Math.min(100, seconds / (denominator * 60) * 100) : 0;
    const result = { periodStart: from, periodEnd: to, seconds, checked, status, progressPercent, closed, reachedAt,
      completedDays, requiredDays, ...(goal.kind === "quantity" ? {
        quantity, quantityTarget, quantityUnit,
      } : {}) };
    cache.set(key, result);
    return result;
  };

  const recentStart = addDays(today, -28), previousStart = addDays(today, -56);
  const allocations = allocationReports(records, selectedWeek, now);
  const jobReports: Snapshot["jobReports"] = jobs.map(job => {
    const sessions = associated.get(job.id) ?? [];
    const jobGoals = goals.filter(g => g.jobId === job.id);
    const goalReports = jobGoals.map(goal => {
      const history: GoalPeriodResult[] = [];
      let window = goalWindow(goal, goal.recurrence ? Date.parse(goal.recurrence.anchor) : bound(goal.startsOn), records.timezone, records);
      if (goal.recurrence) {
        const currentIndex = recurrenceIndex(goal.recurrence, now, records.timezone);
        const firstIndex = recurrenceIndex(goal.recurrence, bound(goal.startsOn), records.timezone);
        window = goalWindow(goal, occurrence(goal.recurrence, Math.max(0, firstIndex, currentIndex - 4999), records.timezone), records.timezone, records);
      }
      while (window.start <= now) {
        history.push(evaluate(goal, new Date(Math.min(window.end, now + 1) - 1).toISOString()));
        window = goalWindow(goal, window.end, records.timezone, records);
      }
      const scored = history.filter(h => h.closed && ["met", "missed", "above-limit"].includes(h.status));
      const completedPeriods = scored.filter(h => h.status === "met").length;
      return {
        goalId: goal.id, current: evaluate(goal, today), history,
        completedPeriods, eligiblePeriods: scored.length,
        consistencyRate: scored.length ? completedPeriods / scored.length * 100 : null,
        streaks: summarizeStreaks(history),
      };
    });
    const reviewBuckets = new Map<string, { period: Goal["period"]; start: string; end: string; statuses: GoalStatus[] }>();
    for (const goalReport of goalReports) {
      const goal = jobGoals.find(g => g.id === goalReport.goalId)!;
      for (const item of goalReport.history) {
        const closingDay = dayKey(instant(item.periodEnd) - 1, records.timezone);
        const version = versionAt(goal, item.periodStart, item.periodEnd, closingDay);
        if (!item.closed || !version.selected || !["met", "missed", "above-limit"].includes(item.status)) continue;
        const key = `${goal.recurrence ? `${goal.recurrence.count}:${goal.recurrence.unit}` : goal.period}:${item.periodStart}`;
        const bucket = reviewBuckets.get(key) ?? { period: goal.period, start: item.periodStart, end: item.periodEnd, statuses: [] };
        bucket.statuses.push(item.status);
        reviewBuckets.set(key, bucket);
      }
    }
    const reviews: Snapshot["jobReports"][number]["reviews"] = [...reviewBuckets.values()].map(bucket => ({
      period: bucket.period, periodStart: bucket.start, periodEnd: bucket.end,
      status: combineStatuses(bucket.statuses, modeAt(job.id, dayKey(instant(bucket.end) - 1, records.timezone))) as "met" | "missed" | "above-limit",
    })).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.period.localeCompare(b.period));
    const recent = reviews.filter(r => instant(r.periodEnd) > bound(recentStart) && instant(r.periodEnd) <= now);
    const previous = reviews.filter(r => instant(r.periodEnd) > bound(previousStart) && instant(r.periodEnd) <= bound(recentStart));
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
      const dailyGoals = jobGoals.filter(g => {
        const window = goalWindow(g, bound(date), records.timezone, records);
        return activeGoalOn(g, date) && goalEligibleOn(records, g, date) && versionAt(g, window.from, window.to, date).selected;
      });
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
      ...allocations.get(job.id),
    };
  });
  const reportsById = new Map(jobReports.map(r => [r.jobId, r]));
  // Without selected, evaluative goals a container's completion comes from its
  // immediate sub-jobs. A visited set prevents shared branches being repeated.
  const inheritStatus = (id: string, visiting = new Set<string>()): GoalStatus => {
    const row = reportsById.get(id)!, job = jobs.find(j => j.id === id)!;
    if (job.archivedAt || visiting.has(id)) return row.status;
    if (goals.some(g => g.jobId === id && g.selected && !g.archivedAt)) return row.status;
    const next = new Set([...visiting, id]);
    const childStatuses = jobs.filter(j => !j.archivedAt && parentIds(j).includes(id)).map(j => inheritStatus(j.id, next));
    if (childStatuses.length) row.status = combineStatuses(childStatuses, "all");
    return row.status;
  };
  for (const job of jobs) inheritStatus(job.id);
  const ranked = jobReports.filter(r => !jobs.find(j => j.id === r.jobId)!.archivedAt &&
    r.consistencyRate !== null && r.recentPeriods >= 4)
    .map(r => ({
      jobId: r.jobId, consistencyRate: r.consistencyRate!, improvementPoints: r.improvementPoints,
      eligiblePeriods: r.eligiblePeriods, recentPeriods: r.recentPeriods, previousPeriods: r.previousPeriods,
    }));
  return {
    jobs, goals, checkins, goalEntries, jobReports, schedules: records.schedules ?? [],
    insights: {
      mostImproved: ranked.filter(r => r.improvementPoints !== null && r.improvementPoints > 0)
        .sort((a, b) => b.improvementPoints! - a.improvementPoints!),
      mostConsistent: [...ranked].sort((a, b) => b.consistencyRate - a.consistencyRate),
      needsAttention: ranked.filter(r => r.consistencyRate < 100).sort((a, b) => a.consistencyRate - b.consistencyRate),
      methodology: "Consistency is the share of fully scheduled, completed goal-period reviews met in the last 28 days. " +
        "Selected goals with the same cadence are all required (earlier reviews retain the rule in effect then); reviews across cadences are pooled, " +
        "not treated as equivalent daily requirements. Current and partial starting/archived periods, references and unselected goals are unscored. " +
        "Rankings need at least 4 recent reviews. Improvement compares the last 28 days with the preceding 28 days, " +
        "requires at least 4 reviews in each window, and is measured in percentage points. " +
         "Excluded dates contribute no goal credit and are not missed reviews; actual work remains in time totals. " +
         "Daily status is a snapshot using each goal's period-to-date, not another completion. " +
        "For custom intervals, history and ranking samples use up to the latest 5,000 native periods per goal. " +
        "Allocation plans prorate other cadences over the displayed week; those references are not equivalent completion requirements. " +
        "Shared sub-jobs can overlap allocation rows, so their percentages need not sum to 100%.",
    },
  };
}

export function summarizeStreaks(history: GoalPeriodResult[]): Snapshot["jobReports"][number]["goals"][number]["streaks"] {
  const scored = history.filter(period => period.closed &&
    ["met", "missed", "above-limit"].includes(period.status));
  const successfulRuns: { start: string; end: string; periods: number }[] = [];
  let runStart: string | null = null, runEnd: string | null = null, runLength = 0;
  let currentSuccessful = 0, longestMissed = 0, missedRun = 0;
  const flushSuccess = () => {
    if (runStart && runEnd) successfulRuns.push({ start: runStart, end: runEnd, periods: runLength });
    runStart = null; runEnd = null; runLength = 0;
  };
  for (const period of scored) {
    if (period.status === "met") {
      if (!runStart) runStart = period.periodStart;
      runEnd = period.periodEnd;
      runLength++;
      missedRun = 0;
    } else {
      flushSuccess();
      missedRun++;
      longestMissed = Math.max(longestMissed, missedRun);
    }
  }
  currentSuccessful = runLength;
  flushSuccess();
  const lengths = successfulRuns.map(run => run.periods);
  return {
    currentSuccessful,
    bestSuccessful: Math.max(0, ...lengths),
    successfulRunCount: successfulRuns.length,
    successfulRuns,
    shortestSuccessful: lengths.length ? Math.min(...lengths) : null,
    longestMissed,
    periodPending: history.at(-1)?.closed === false,
  };
}
