import type { Records, Snapshot } from "./tracker-records";
import { parentIds, type Job, type Goal, jobPath } from "./jobs-model";
import { addDays, dayKey, eachDay, midnight, overlap, startOfWeek } from "./tracker-time";
import { goalWindow } from "./recurrence";
import { eligibleDate, eligibleSeconds, goalEligibility } from "./date-eligibility";

// This is a planning comparison, not a conversion of different recurrence
// requirements into equivalent achievements. Calendar windows are prorated
// by their real elapsed time, including DST and variable-length months.
export function allocationReports(records: Records, week: string, now: number):
  Map<string, Pick<Snapshot["jobReports"][number], "plannedWeekSeconds" | "planSource" | "allocations">> {
  const jobs = records.jobs ?? [], goals = records.goals ?? [];
  const from = midnight(week, records.timezone), to = midnight(addDays(week, 7), records.timezone);
  const ownPlans = new Map<string, number | null>();
  function goalPlan(goal: Goal): number | null {
    if (goal.kind !== "duration") return null;
    const rules = goalEligibility(records, goal);
    let window = goalWindow(goal, from, records.timezone, records), total = 0, present = false;
    while (window.start < to) {
      const date = dayKey(Math.min(window.end - 1, to - 1), records.timezone);
      const versions = records.goalVersions?.[goal.id] ?? [];
      const version = [...versions].reverse().find(v => v.effectiveOn <= date) ?? versions[0] ?? goal;
      const target = version.targets.find(t => t.role === "minimum") ??
        version.targets.find(t => t.role === "reference") ?? version.targets.find(t => t.role === "maximum");
      if (version.selected && target) {
        let nominalStart = window.start, nominalEnd = window.end;
        if (window.partial && !goal.recurrence && goal.period === "week") {
          const firstDay = dayKey(window.start, records.timezone);
          const revision = [...(records.weekStartHistory ?? [])].reverse().find(v => v.effectiveOn <= firstDay);
          const nominalDay = startOfWeek(firstDay, revision?.day ?? records.weekStartsOn ?? 0);
          nominalStart = midnight(nominalDay, records.timezone);
          nominalEnd = midnight(addDays(nominalDay, 7), records.timezone);
        }
        // Redistribute the full target over eligible dates, not over excluded
        // dates. A five-day weekly calendar still plans the full weekly target.
        const eligibleWindow = eligibleSeconds(nominalStart, nominalEnd, records.timezone, rules);
        const active = eachDay(dayKey(Math.max(from, window.start), records.timezone),
          dayKey(Math.min(to, window.end) - 1, records.timezone)).reduce((n, day) => {
          if (!eligibleDate(day, rules)) return n;
          const periods = records.goalPeriods?.[goal.id] ?? [{ start: goal.startsOn,
            end: goal.archivedAt ? dayKey(goal.archivedAt, records.timezone) : null }];
          if (day < goal.startsOn || !periods.some(p => day >= p.start && (!p.end || day <= p.end))) return n;
          const job = jobs.find(j => j.id === goal.jobId);
          const activePeriods = records.activePeriods[goal.jobId] ?? [];
          if (activePeriods.length && !activePeriods.some((p, i) =>
            day >= (i === 0 ? goal.startsOn : dayKey(p.start, records.timezone)) &&
            (!p.end || day <= dayKey(p.end, records.timezone)))) return n;
          if (!activePeriods.length && job?.archivedAt && day > dayKey(job.archivedAt, records.timezone)) return n;
          if (goal.recurrence && window.start < Date.parse(goal.recurrence.anchor)) return n;
          return n + overlap(window.start, window.end,
            Math.max(from, midnight(day, records.timezone)), Math.min(to, midnight(addDays(day, 1), records.timezone)));
        }, 0);
        if (active > 0 && eligibleWindow > 0) { total += target.minutes * 60 * active / eligibleWindow; present = true; }
      }
      window = goalWindow(goal, window.end, records.timezone, records);
    }
    return present ? total : null;
  }
  for (const job of jobs) {
    const plans = goals.filter(g => g.jobId === job.id).map(goalPlan).filter((v): v is number => v !== null);
    // Selected goals share time; never sum two alternative descriptions of
    // the same job's required work.
    ownPlans.set(job.id, plans.length ? Math.max(...plans) : null);
  }
  const memo = new Map<string, Map<string, number>>();
  function sources(job: Job, visiting = new Set<string>()): Map<string, number> {
    if (memo.has(job.id)) return memo.get(job.id)!;
    if (visiting.has(job.id)) return new Map();
    const own = ownPlans.get(job.id);
    if (own !== null && own !== undefined) {
      const result = new Map([[job.id, own]]); memo.set(job.id, result); return result;
    }
    const result = new Map<string, number>(), next = new Set([...visiting, job.id]);
    for (const child of jobs.filter(j => parentIds(j).includes(job.id))) {
      for (const [id, value] of sources(child, next)) result.set(id, value);
    }
    memo.set(job.id, result); return result;
  }
  const paths = new Map(records.sessions.map(s => [s, s.jobPath ?? jobPath(records, s.activityId)]));
  const actual = (jobId: string, parentId?: string, direct = false) => records.sessions.reduce((n, s) => {
    const path = paths.get(s)!;
    if (s.kind !== "focused" || (direct ? s.activityId !== jobId : !path.includes(jobId)) ||
      (parentId && !path.includes(parentId))) return n;
    return n + overlap(Date.parse(s.start), s.end ? Date.parse(s.end) : now, from, to);
  }, 0);
  return new Map(jobs.map(job => {
    const source = sources(job), planned = source.size ? [...source.values()].reduce((a, b) => a + b, 0) : null;
    const own = ownPlans.get(job.id) ?? null, seconds = actual(job.id);
    const children = jobs.filter(j => parentIds(j).includes(job.id));
    const childSources = new Map<string, number>();
    for (const child of children) for (const [id, value] of sources(child)) childSources.set(id, value);
    const childTotal = [...childSources.values()].reduce((a, b) => a + b, 0);
    const rows = [{ job, direct: true, planned: planned === null ? null : Math.max(0, planned - childTotal) },
      ...children.map(child => ({ job: child, direct: false,
        planned: sources(child).size ? [...sources(child).values()].reduce((a, b) => a + b, 0) : null }))];
    return [job.id, {
      plannedWeekSeconds: planned,
      planSource: own !== null ? "explicit" as const : planned !== null ? "children" as const : "none" as const,
      allocations: rows.map(row => {
        const value = actual(row.job.id, job.id, row.direct);
        return {
          jobId: row.job.id, name: row.direct ? "Directly on this job" : row.job.name, direct: row.direct,
          seconds: value, plannedSeconds: row.planned,
          plannedPercent: planned && row.planned !== null ? row.planned / planned * 100 : null,
          actualPercent: seconds ? value / seconds * 100 : null,
          actualOfPlanPercent: planned ? value / planned * 100 : null,
        };
      }),
    }];
  }));
}
