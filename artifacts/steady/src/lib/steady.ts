import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetTrackerStateQueryKey,
  useCreateActivity,
  useCreateGroup,
  useCreateHabit,
  useCreateSession,
  useDeleteSession,
  useGetTrackerState,
  useStartTimer,
  useStopTimer,
  useSwitchTimer,
  useUpdateActivity,
  useUpdateGroup,
  useUpdateHabit,
  useUpdateSession,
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
    createActivity: useCreateActivity(opts),
    updateActivity: useUpdateActivity(opts),
    createGroup: useCreateGroup(opts),
    updateGroup: useUpdateGroup(opts),
    createHabit: useCreateHabit(opts),
    updateHabit: useUpdateHabit(opts),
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
