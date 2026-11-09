import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetTrackerStateQueryKey,
  useCreateGoal,
  useCreateGoalEntry,
  useCreateJob,
  useCreateSchedule,
  useCreateSession,
  useCreateRoutine,
  useDeleteGoal,
  useDeleteGoalEntry,
  useDeleteJob,
  useDeleteRoutine,
  useAdvanceRoutine,
  useDeleteSchedule,
  useDeleteSession,
  useUpdateSchedule,
  useGetTrackerState,
  useStartTimer,
  useStartBreak,
  useStopBreak,
  useStopTimer,
  useSwitchTimer,
  useSetGoalCheckin,
  useUpdateGoal,
  useUpdateGoalEntry,
  useUpdateJob,
  useUpdateRoutine,
  useUpdateSession,
  useUpdateSessionNotes,
  useUpdatePreferences,
  type DateEligibility,
  type Goal,
  type GoalTarget,
  type Job,
  type Recurrence,
  type RecurrenceUnit,
  type TrackerState,
} from '@workspace/api-client-react';
import { useToast } from '@/hooks/use-toast';

export const browserTimezone: string = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

export function useTracker(week?: string) {
  const params = week
    ? { timezone: browserTimezone, week }
    : { timezone: browserTimezone };
  return useGetTrackerState(params, {
    query: {
      queryKey: getGetTrackerStateQueryKey(params),
      refetchInterval: 15000,
      placeholderData: (prev: TrackerState | undefined) => prev,
    },
  });
}

export function useSteadyActions() {
  const qc = useQueryClient();
  const opts = {
    mutation: {
      onSettled: () => {
        void qc.invalidateQueries({ queryKey: getGetTrackerStateQueryKey() });
      },
    },
  };
  return {
    createJob: useCreateJob(opts),
    createRoutine: useCreateRoutine(opts),
    updateRoutine: useUpdateRoutine(opts),
    deleteRoutine: useDeleteRoutine(opts),
    advanceRoutine: useAdvanceRoutine(opts),
    startBreak: useStartBreak(opts),
    stopBreak: useStopBreak(opts),
    updateJob: useUpdateJob(opts),
    deleteJob: useDeleteJob(opts),
    createSchedule: useCreateSchedule(opts),
    updateSchedule: useUpdateSchedule(opts),
    deleteSchedule: useDeleteSchedule(opts),
    createGoal: useCreateGoal(opts),
    updateGoal: useUpdateGoal(opts),
    createGoalEntry: useCreateGoalEntry(opts),
    updateGoalEntry: useUpdateGoalEntry(opts),
    deleteGoalEntry: useDeleteGoalEntry(opts),
    deleteGoal: useDeleteGoal(opts),
    setCheckin: useSetGoalCheckin(opts),
    createSession: useCreateSession(opts),
    updateSession: useUpdateSession(opts),
    deleteSession: useDeleteSession(opts),
    updateSessionNotes: useUpdateSessionNotes(opts),
    startTimer: useStartTimer(opts),
    stopTimer: useStopTimer(opts),
    switchTimer: useSwitchTimer(opts),
    updatePreferences: useUpdatePreferences(opts),
  };
}

export function errMsg(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === 'string') return e;
  return 'Something went wrong. Please try again.';
}

export function useNotify() {
  const { toast } = useToast();
  return {
    ok: (title: string, description?: string) => toast({ title, description }),
    fail: (e: unknown, title = 'That did not save') =>
      toast({ title, description: errMsg(e), variant: 'destructive' }),
  };
}

let baseTitle = 'Steady';
export const getBaseTitle = () => baseTitle;

export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    baseTitle = `${title} · Steady`;
    document.title = baseTitle;
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', description);
  }, [title, description]);
}

/* ---------- formatting ---------- */

export function fmtDur(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0 && m === 0) return s > 0 ? '<1m' : '0m';
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function dayInTimezone(instant: string, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(instant));
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    return instant.slice(0, 10);
  }
}

export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((n) => String(n).padStart(2, '0')).join(':');
}

export function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function ymdToDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function fmtDay(
  ymd: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' },
): string {
  return ymdToDate(ymd).toLocaleDateString([], { ...opts, timeZone: 'UTC' });
}

export function addDays(ymd: string, n: number): string {
  const d = ymdToDate(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function localYmd(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function toLocalInput(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function sessionSeconds(start: string, end: string | null): number {
  const e = end ? new Date(end).getTime() : Date.now();
  return Math.max(0, (e - new Date(start).getTime()) / 1000);
}

export const SWATCHES = [
  '#2F6B73',
  '#E08A5B',
  '#C9A13B',
  '#6E8F6A',
  '#B5657E',
  '#5B6FA8',
  '#8A6E5A',
  '#4E9C96',
];

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---------- jobs & goals ---------- */

export type TreeRow = { job: Job; depth: number; hasChildren: boolean; key: string; viaParentId: string | null };

/** All parents of a job. parentIds is authoritative; parentId is the legacy primary. */
export function parentsOf(job: Job): string[] {
  if (job.parentIds && job.parentIds.length) return job.parentIds;
  return job.parentId ? [job.parentId] : [];
}

/**
 * Depth-first ordering of jobs as a tree. A job with several parents appears under each of them
 * (unless unique=true, where only its first placement is kept). Children of missing parents become roots.
 */
export function jobTree(jobs: Job[], includeArchived = false, unique = false): TreeRow[] {
  const list = jobs.filter((j) => includeArchived || !j.archivedAt);
  const ids = new Set(list.map((j) => j.id));
  const kids = new Map<string | null, Job[]>();
  for (const j of list) {
    const ps = parentsOf(j).filter((p) => ids.has(p) && p !== j.id);
    if (ps.length === 0) kids.set(null, [...(kids.get(null) ?? []), j]);
    for (const p of ps) kids.set(p, [...(kids.get(p) ?? []), j]);
  }
  for (const arr of kids.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
  const out: TreeRow[] = [];
  const seen = new Set<string>();
  const walk = (pid: string | null, depth: number, path: string[]) => {
    for (const j of kids.get(pid) ?? []) {
      if (path.includes(j.id)) continue;
      if (unique && seen.has(j.id)) continue;
      seen.add(j.id);
      out.push({ job: j, depth, hasChildren: (kids.get(j.id) ?? []).length > 0, key: [...path, j.id].join('/'), viaParentId: pid });
      walk(j.id, depth + 1, [...path, j.id]);
    }
  };
  walk(null, 0, []);
  return out;
}

export function childrenOf(jobs: Job[], id: string): Job[] {
  return jobs.filter((j) => parentsOf(j).includes(id));
}

export function descendantIds(jobs: Job[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const j of jobs) if (parentsOf(j).includes(cur) && !out.has(j.id)) { out.add(j.id); stack.push(j.id); }
  }
  return out;
}

/** Primary ancestry chain (follows the first parent at each level). */
export function ancestry(jobs: Job[], id: string): Job[] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const out: Job[] = [];
  const first = byId.get(id);
  let cur = first ? parentsOf(first)[0] ?? null : null;
  const guard = new Set<string>();
  while (cur && !guard.has(cur)) {
    guard.add(cur);
    const j = byId.get(cur);
    if (!j) break;
    out.unshift(j);
    cur = parentsOf(j)[0] ?? null;
  }
  return out;
}

/** True when the job has at least one non-archived child. */
export function hasActiveChildren(jobs: Job[], id: string): boolean {
  return jobs.some((j) => !j.archivedAt && parentsOf(j).includes(id));
}

/** Can new work (timer, manual entry, schedule) be recorded directly on this job? */
export function isTrackable(jobs: Job[], job: Job): boolean {
  if (job.archivedAt) return false;
  if (job.trackDirect === false && hasActiveChildren(jobs, job.id)) return false;
  return true;
}

export const PERIOD_LABEL: Record<Goal['period'], { noun: string; adverb: string }> = {
  day: { noun: 'day', adverb: 'daily' },
  week: { noun: 'week', adverb: 'weekly' },
  month: { noun: 'month', adverb: 'monthly' },
};

export function fmtMinutes(min: number): string {
  return fmtDur(min * 60);
}

export function describeGoal(goal: Goal): string {
  if (goal.kind === 'checkbox') return describeFrequency(goal);
  if (goal.kind === 'quantity') return `${goalCadence(goal)} · ${goal.quantityTarget ?? 1} ${goal.quantityUnit ?? 'items'}`;
  return `${goalCadence(goal)} · ${describeTargets(goal.targets ?? [])}`;
}

export function describeTargets(targets: GoalTarget[]): string {
  if (!targets.length) return 'check off';
  const min = targets.find((t) => t.role === 'minimum');
  const max = targets.find((t) => t.role === 'maximum');
  const refs = targets.filter((t) => t.role === 'reference');
  const parts: string[] = [];
  if (min && max) parts.push(`${fmtMinutes(min.minutes)}–${fmtMinutes(max.minutes)}`);
  else if (min) parts.push(`at least ${fmtMinutes(min.minutes)}`);
  else if (max) parts.push(`at most ${fmtMinutes(max.minutes)}`);
  if (refs.length) parts.push(`reference ${refs.map((r) => fmtMinutes(r.minutes)).join(', ')}`);
  return parts.join(' · ');
}

export function isEvaluative(goal: Goal): boolean {
  return goal.kind === 'checkbox' || goal.kind === 'quantity' || (goal.targets ?? []).some((t) => t.role !== 'reference');
}

const isIsoTs = (s: string) => s.length > 10;

function fmtTs(iso: string): string {
  const d = new Date(iso);
  const midnight = d.getHours() === 0 && d.getMinutes() === 0;
  return d.toLocaleString([], midnight
    ? { month: 'short', day: 'numeric', year: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Short tick label for a period start, either YYYY-MM-DD or an ISO timestamp. */
export function fmtPeriodTick(start: string, period: Goal['period']): string {
  if (isIsoTs(start)) {
    const d = new Date(start);
    return d.toLocaleString([], d.getHours() === 0 && d.getMinutes() === 0 ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', hour: 'numeric' });
  }
  return fmtDay(start, period === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' });
}

export const UNIT_LABEL: Record<RecurrenceUnit, string> = { minute: 'minute', hour: 'hour', day: 'calendar day', week: 'week', month: 'calendar month' };

export function fmtEvery(r: Recurrence): string {
  const u = UNIT_LABEL[r.unit];
  return r.count === 1 ? `every ${u}` : `every ${r.count} ${u}s`;
}

/** Human cadence for a goal: preset period or custom recurrence. */
export function goalCadence(goal: Goal): string {
  return goal.recurrence ? fmtEvery(goal.recurrence) : `each ${PERIOD_LABEL[goal.period].noun}`;
}

export function goalWindowNoun(goal: Goal): string {
  return goal.recurrence ? 'window' : PERIOD_LABEL[goal.period].noun;
}

/** Describes a checkbox / frequency goal: "1 day each week", "3 days every 5 weeks". */
export function describeFrequency(goal: Goal): string {
  if (goal.daysRequired == null) return goal.recurrence ? `check off ${fmtEvery(goal.recurrence)}` : 'daily check-in';
  const n = goal.daysRequired ?? 1;
  const q = goal.qualifyingMinutes;
  const base = `${n} day${n === 1 ? '' : 's'} ${goalCadence(goal)}`;
  return q && q > 0 ? `${base} · a check-in or ${fmtMinutes(q)}+ focused counts a day` : `${base} · a check-in or any focused time counts a day`;
}

export function fmtPeriod(start: string, endExclusive: string, period: Goal['period']): string {
  if (isIsoTs(start) || isIsoTs(endExclusive)) {
    return `${fmtTs(start)} – ${fmtTs(endExclusive)}`;
  }
  if (period === 'day') return fmtDay(start, { weekday: 'short', month: 'short', day: 'numeric' });
  if (period === 'month') return fmtDay(start, { month: 'long', year: 'numeric' });
  return `${fmtDay(start, { month: 'short', day: 'numeric' })} – ${fmtDay(addDays(endExclusive, -1), { month: 'short', day: 'numeric' })}`;
}

export function fmtRate(r: number | null | undefined): string {
  if (r == null) return '—';
  return `${Math.round(r * 10) / 10}%`;
}

export function fmtPoints(p: number | null | undefined): string {
  if (p == null) return '—';
  const r = Math.round(p * 10) / 10;
  return `${r > 0 ? '+' : ''}${r} pts`;
}

export function fmtPct(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return 'unavailable';
  return `${Math.round(p * 10) / 10}%`;
}

/** Local date (YYYY-MM-DD) + time (HH:MM) into an ISO string, or null if invalid. */
export function combineLocal(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function splitLocal(iso: string | Date): { date: string; time: string } {
  const v = toLocalInput(iso);
  return { date: v.slice(0, 10), time: v.slice(11, 16) };
}

/* ---------- date eligibility ---------- */

export const ALL_DAYS: DateEligibility = { weekdays: [0, 1, 2, 3, 4, 5, 6], excludedMonthDays: [], excludedYearDates: [] };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isAllDays(r: DateEligibility | null | undefined): boolean {
  return !r || (r.weekdays.length === 7 && r.excludedMonthDays.length === 0 && r.excludedYearDates.length === 0);
}

/** The rule that actually applies to a goal: its own override, else its job's, else every day. */
export function effectiveEligibility(goal: Goal, job: Job | undefined): DateEligibility {
  return goal.eligibility ?? job?.eligibility ?? ALL_DAYS;
}

export function isEligibleDate(rule: DateEligibility | null | undefined, ymd: string): boolean {
  if (!rule) return true;
  const [y, m, d] = ymd.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (!rule.weekdays.includes(wd)) return false;
  if (rule.excludedMonthDays.includes(d)) return false;
  if (rule.excludedYearDates.includes(ymd.slice(5))) return false;
  return true;
}

const ord = (n: number) => { const t = n % 100; if (t >= 11 && t <= 13) return `${n}th`; const u = n % 10; return `${n}${u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`; };
export const ordinal = ord;

export function fmtYearDate(mmdd: string): string {
  const [m, d] = mmdd.split('-').map(Number);
  return `${MONTHS[m - 1]?.slice(0, 3) ?? '?'} ${d}`;
}

export function describeEligibility(r: DateEligibility | null | undefined): string {
  if (isAllDays(r)) return 'Every day';
  const rule = r!;
  const wd = [...rule.weekdays].sort((a, b) => a - b);
  let base: string;
  if (wd.length === 0) base = 'No weekdays allowed';
  else if (wd.length === 7) base = 'Every day';
  else if (wd.join() === '1,2,3,4,5') base = 'Weekdays (Mon to Fri)';
  else if (wd.join() === '0,6') base = 'Weekends only';
  else base = wd.map((i) => WEEKDAYS[i].slice(0, 3)).join(', ');
  const parts = [base];
  if (rule.excludedMonthDays.length) parts.push(`except the ${[...rule.excludedMonthDays].sort((a, b) => a - b).map(ord).join(', ')} of each month`);
  if (rule.excludedYearDates.length) parts.push(`${rule.excludedMonthDays.length ? 'and' : 'except'} ${[...rule.excludedYearDates].sort().map(fmtYearDate).join(', ')} each year`);
  return parts.join(', ');
}

/* ---------- time zones ---------- */

function zoneParts(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}

/** Wall-clock date+time in a named zone to an ISO instant, or null. */
export function zonedToIso(date: string, time: string, tz: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  try {
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    const target = Date.UTC(y, m - 1, d, hh, mm);
    let guess = target;
    for (let i = 0; i < 3; i++) {
      const p = zoneParts(guess, tz);
      const [py, pm, pd] = p.date.split('-').map(Number);
      const [ph, pmin] = p.time.split(':').map(Number);
      guess += target - Date.UTC(py, pm - 1, pd, ph, pmin);
    }
    return new Date(guess).toISOString();
  } catch { return null; }
}

export function isoToZoned(iso: string, tz: string): { date: string; time: string } {
  try { return zoneParts(new Date(iso).getTime(), tz); } catch { return splitLocal(iso); }
}

export function fmtInZone(iso: string, tz: string): string {
  try {
    return new Date(iso).toLocaleString([], { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch { return fmtDateTime(iso); }
}
