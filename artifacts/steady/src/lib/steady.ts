import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetTrackerStateQueryKey,
  useCreateGoal,
  useCreateJob,
  useCreateSession,
  useDeleteSession,
  useGetTrackerState,
  useStartTimer,
  useStopTimer,
  useSwitchTimer,
  useSetGoalCheckin,
  useUpdateGoal,
  useUpdateJob,
  useUpdateSession,
  type Goal,
  type GoalTarget,
  type Job,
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
    updateJob: useUpdateJob(opts),
    createGoal: useCreateGoal(opts),
    updateGoal: useUpdateGoal(opts),
    setCheckin: useSetGoalCheckin(opts),
    createSession: useCreateSession(opts),
    updateSession: useUpdateSession(opts),
    deleteSession: useDeleteSession(opts),
    startTimer: useStartTimer(opts),
    stopTimer: useStopTimer(opts),
    switchTimer: useSwitchTimer(opts),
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

/* ---------- jobs & goals ---------- */

export type TreeRow = { job: Job; depth: number; hasChildren: boolean };

/** Depth-first ordering of jobs as a tree. Children of missing parents are treated as roots. */
export function jobTree(jobs: Job[], includeArchived = false): TreeRow[] {
  const list = jobs.filter((j) => includeArchived || !j.archivedAt);
  const ids = new Set(list.map((j) => j.id));
  const kids = new Map<string | null, Job[]>();
  for (const j of list) {
    const k = j.parentId && ids.has(j.parentId) ? j.parentId : null;
    kids.set(k, [...(kids.get(k) ?? []), j]);
  }
  for (const arr of kids.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
  const out: TreeRow[] = [];
  const seen = new Set<string>();
  const walk = (pid: string | null, depth: number) => {
    for (const j of kids.get(pid) ?? []) {
      if (seen.has(j.id)) continue;
      seen.add(j.id);
      out.push({ job: j, depth, hasChildren: (kids.get(j.id) ?? []).length > 0 });
      walk(j.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function descendantIds(jobs: Job[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const j of jobs) if (j.parentId === cur && !out.has(j.id)) { out.add(j.id); stack.push(j.id); }
  }
  return out;
}

export function ancestry(jobs: Job[], id: string): Job[] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const out: Job[] = [];
  let cur = byId.get(id)?.parentId ?? null;
  const guard = new Set<string>();
  while (cur && !guard.has(cur)) {
    guard.add(cur);
    const j = byId.get(cur);
    if (!j) break;
    out.unshift(j);
    cur = j.parentId;
  }
  return out;
}

export const PERIOD_LABEL: Record<Goal['period'], { noun: string; adverb: string }> = {
  day: { noun: 'day', adverb: 'daily' },
  week: { noun: 'week', adverb: 'weekly' },
  month: { noun: 'month', adverb: 'monthly' },
};

export function fmtMinutes(min: number): string {
  return fmtDur(min * 60);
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
  return goal.kind === 'checkbox' || goal.targets.some((t) => t.role !== 'reference');
}

export function fmtPeriod(start: string, endExclusive: string, period: Goal['period']): string {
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
