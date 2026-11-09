import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Clock3, Trash2 } from 'lucide-react';
import type { Job } from '@workspace/api-client-react';
import { useNow } from '@/components/steady/bits';
import { useSteadyActions, useTracker } from '@/lib/steady';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';

export function formatTimeGoal(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours && remainder) return `${hours}h ${remainder}m`;
  if (hours) return `${hours}h`;
  return `${remainder}m`;
}

let alertAudioContext: AudioContext | null = null;

export function primeSessionGoalAudio(): void {
  if (typeof window === 'undefined' || !window.AudioContext) return;
  try {
    alertAudioContext ??= new window.AudioContext();
    if (alertAudioContext.state === 'suspended') void alertAudioContext.resume().catch(() => undefined);
  } catch {
    // Visual and browser notifications remain available if sound is blocked.
  }
}

export function ringSessionGoal(): void {
  primeSessionGoalAudio();
  const context = alertAudioContext;
  if (!context) return;
  void context.resume().then(() => {
    const startAt = context.currentTime + 0.02;
    [660, 880, 660].forEach((frequency, index) => {
      const start = startAt + index * 0.32;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.26);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.27);
    });
  }).catch(() => undefined);
}

type PermissionState = NotificationPermission | 'unsupported';

function readPermission(): PermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function SessionGoalPicker({
  job,
  presets,
  weekStartsOn,
  selectedMinutes,
  onChange,
  disabled,
  testIdPrefix,
}: {
  job?: Job;
  presets: number[];
  weekStartsOn: number;
  selectedMinutes: number | null;
  onChange: (minutes: number | null) => void;
  disabled?: boolean;
  testIdPrefix: string;
}) {
  const actions = useSteadyActions();
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('25');
  const [error, setError] = useState<string | null>(null);
  const [permission, setPermission] = useState<PermissionState>(readPermission);
  const saving = actions.updatePreferences.isPending;
  const uniquePresets = [...new Set(presets)].sort((a, b) => a - b);
  const selectedIsPreset = selectedMinutes !== null && uniquePresets.includes(selectedMinutes);

  useEffect(() => {
    if (selectedMinutes === null) return;
    setHours(String(Math.floor(selectedMinutes / 60)));
    setMinutes(String(selectedMinutes % 60));
  }, [selectedMinutes]);

  useEffect(() => {
    setHours('0');
    setMinutes('25');
    setError(null);
  }, [job?.id]);

  useEffect(() => {
    const update = () => setPermission(readPermission());
    window.addEventListener('focus', update);
    return () => window.removeEventListener('focus', update);
  }, []);

  const customMinutes = () => {
    if (!/^\d+$/.test(hours || '0') || !/^\d+$/.test(minutes || '0')) return null;
    const hourValue = Number(hours || 0);
    const minuteValue = Number(minutes || 0);
    if (hourValue > 168 || minuteValue > 59) return null;
    const total = hourValue * 60 + minuteValue;
    return Number.isSafeInteger(total) && total >= 1 && total <= 10_080 ? total : null;
  };

  const savePresets = (next: number[], selected: number | null) => {
    if (!job) return;
    actions.updatePreferences.mutate({
      data: {
        weekStartsOn,
        sessionGoalPresets: { [job.id]: [...new Set(next)].sort((a, b) => a - b) },
      },
    }, {
      onSuccess: () => setError(null),
      onError: (cause) => setError(cause instanceof Error ? cause.message : 'The quick pick could not be saved.'),
    });
    onChange(selected);
  };

  const useCustom = () => {
    const value = customMinutes();
    if (value === null) {
      setError('Enter a time from 1 minute to 168 hours.');
      return;
    }
    setError(null);
    onChange(value);
  };

  const saveCustom = () => {
    if (!job) return;
    const value = customMinutes();
    if (value === null) {
      setError('Enter a time from 1 minute to 168 hours.');
      return;
    }
    if (uniquePresets.includes(value)) {
      onChange(value);
      setError(null);
      return;
    }
    if (uniquePresets.length >= 20) {
      setError('This job already has 20 saved quick picks. Remove one first.');
      return;
    }
    savePresets([...uniquePresets, value], value);
  };

  const removeSelected = () => {
    if (selectedMinutes === null) return;
    savePresets(uniquePresets.filter((value) => value !== selectedMinutes), null);
  };

  const enableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      return;
    }
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      setPermission(readPermission());
    }
  };

  return (
    <section className="rounded-xl border border-input/70 bg-card/60 p-3.5" data-testid={`${testIdPrefix}-session-goal`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Session time goal</p>
          <p className="text-xs text-muted-foreground">Optional. You’ll get an alert when this session reaches the target.</p>
        </div>
        {job ? (
          <Select value={selectedMinutes === null ? 'none' : String(selectedMinutes)} onValueChange={(value) => {
            setError(null);
            onChange(value === 'none' ? null : Number(value));
          }} disabled={disabled || saving}>
            <SelectTrigger className="w-48" data-testid={`${testIdPrefix}-time-goal-select`}>
              <SelectValue placeholder="No time goal" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No time goal</SelectItem>
              <SelectItem value="25">25 min · suggested</SelectItem>
              {uniquePresets.filter((value) => value !== 25).map((value) => (
                <SelectItem key={value} value={String(value)}>{formatTimeGoal(value)} · saved for {job.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : <span className="text-xs text-muted-foreground">Choose a job to set its target.</span>}
      </div>

      {job && (
        <>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
            <div>
              <label htmlFor={`${testIdPrefix}-goal-hours`} className="mb-1 block text-[11px] text-muted-foreground">Hours</label>
              <Input id={`${testIdPrefix}-goal-hours`} type="number" inputMode="numeric" min={0} max={168} step={1}
                value={hours} onChange={(event) => setHours(event.target.value)} disabled={disabled || saving}
                data-testid={`${testIdPrefix}-goal-hours`} />
            </div>
            <div>
              <label htmlFor={`${testIdPrefix}-goal-minutes`} className="mb-1 block text-[11px] text-muted-foreground">Minutes</label>
              <Input id={`${testIdPrefix}-goal-minutes`} type="number" inputMode="numeric" min={0} max={59} step={1}
                value={minutes} onChange={(event) => setMinutes(event.target.value)} disabled={disabled || saving}
                data-testid={`${testIdPrefix}-goal-minutes`} />
            </div>
            <Button type="button" variant="outline" onClick={useCustom} disabled={disabled || saving} data-testid={`${testIdPrefix}-use-custom-goal`}>
              Use time
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={saveCustom} disabled={disabled || saving} data-testid={`${testIdPrefix}-save-goal-preset`}>
              {saving ? 'Saving…' : customMinutes() ? `Save ${formatTimeGoal(customMinutes()!)} quick pick` : 'Save custom quick pick'}
            </Button>
            {selectedIsPreset && (
              <Button type="button" variant="ghost" size="sm" onClick={removeSelected} disabled={disabled || saving}
                data-testid={`${testIdPrefix}-remove-goal-preset`}>
                <Trash2 className="size-3.5" /> Remove selected quick pick
              </Button>
            )}
          </div>
        </>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {permission === 'granted' ? (
          <span className="inline-flex items-center gap-1.5"><Bell className="size-3.5" /> Browser notifications enabled</span>
        ) : permission === 'default' ? (
          <Button type="button" variant="ghost" size="sm" onClick={enableBrowserAlerts} data-testid={`${testIdPrefix}-enable-browser-alerts`}>
            <Bell className="size-3.5" /> Enable browser notifications
          </Button>
        ) : permission === 'denied' ? (
          <span className="inline-flex items-center gap-1.5"><BellOff className="size-3.5" /> Browser alerts are blocked; the in-app alert still works.</span>
        ) : (
          <span className="inline-flex items-center gap-1.5"><BellOff className="size-3.5" /> This browser does not support desktop notifications.</span>
        )}
        <span>Alerts run while Tortes is open and never clock you out automatically.</span>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-destructive" data-testid={`${testIdPrefix}-session-goal-error`}>{error}</p>}
    </section>
  );
}

export function SessionGoalProgress({ start, targetSeconds, now }: { start: string; targetSeconds: number; now: number }) {
  const elapsed = Math.max(0, Math.floor((now - Date.parse(start)) / 1000));
  const left = Math.max(0, targetSeconds - elapsed);
  const percent = Math.min(100, elapsed / targetSeconds * 100);
  const targetMinutes = Math.ceil(targetSeconds / 60);
  return (
    <div className="mt-4 rounded-xl border border-chart-2/30 bg-chart-2/5 p-3" data-testid="panel-active-session-goal">
      <div className="flex flex-wrap items-center gap-2">
        <Clock3 className="size-4 text-primary" />
        <span className="text-sm font-medium">Time goal · {formatTimeGoal(targetMinutes)}</span>
        <span className="ml-auto font-mono text-xs text-muted-foreground" data-testid="text-time-goal-remaining">
          {left > 0 ? `${formatTimeGoal(Math.ceil(left / 60))} left` : 'Goal reached'}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Session time goal progress"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function SessionGoalMonitor({ userId }: { userId: string }) {
  const { data } = useTracker();
  const active = data?.activeSession;
  const now = useNow(!!active?.targetSeconds);
  const { toast } = useToast();
  const alertedSessions = useRef(new Set<string>());

  useEffect(() => {
    if (!userId || !active?.targetSeconds) return;
    const startedAt = Date.parse(active.start);
    if (!Number.isFinite(startedAt) || now - startedAt < active.targetSeconds * 1000) return;

    const alertKey = `${userId}:${active.id}`;
    if (alertedSessions.current.has(alertKey)) return;
    alertedSessions.current.add(alertKey);

    const storageKey = `steady:session-goal-alerted:${userId}`;
    try {
      if (window.localStorage.getItem(storageKey) === active.id) return;
      window.localStorage.setItem(storageKey, active.id);
    } catch {
      // The per-mount ref still prevents repeated alerts if storage is unavailable.
    }

    const jobName = data?.jobs.find((job) => job.id === active.activityId)?.name ?? 'Your job';
    const message = `${jobName}: your ${formatTimeGoal(Math.ceil(active.targetSeconds / 60))} session target is reached. You are still clocked in.`;
    toast({ title: 'Session time goal reached', description: message, duration: 10_000 });
    ringSessionGoal();
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const notification = new Notification('Session time goal reached', {
          body: message,
          tag: `steady-session-goal-${active.id}`,
        });
        notification.onclick = () => { window.focus(); notification.close(); };
      } catch {
        // The in-app alert and chime still notify the user.
      }
    }
  }, [active?.activityId, active?.id, active?.start, active?.targetSeconds, data?.jobs, now, toast, userId]);

  return null;
}

export function BreakGoalMonitor({ userId }: { userId: string }) {
  const { data } = useTracker();
  const active = data?.activeBreak;
  const now = useNow(!!active?.targetSeconds);
  const { toast } = useToast();
  const alertedBreaks = useRef(new Set<string>());

  useEffect(() => {
    if (!userId || !active?.targetSeconds) return;
    const startedAt = Date.parse(active.start);
    if (!Number.isFinite(startedAt) || now - startedAt < active.targetSeconds * 1000) return;
    if (alertedBreaks.current.has(active.id)) return;
    alertedBreaks.current.add(active.id);

    const storageKey = `steady:break-goal-alerted:${userId}`;
    try {
      if (window.localStorage.getItem(storageKey) === active.id) return;
      window.localStorage.setItem(storageKey, active.id);
    } catch {
      // The per-mount ref still prevents repeated alerts if storage is unavailable.
    }

    const duration = formatTimeGoal(Math.ceil(active.targetSeconds / 60));
    const message = `Your ${duration} break target is reached. The timer keeps running until you stop it.`;
    toast({ title: 'Break target reached', description: message, duration: 10_000 });
    ringSessionGoal();
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const notification = new Notification('Break target reached', {
          body: message,
          tag: `steady-break-goal-${active.id}`,
        });
        notification.onclick = () => { window.focus(); notification.close(); };
      } catch {
        // The in-app alert and chime still notify the user.
      }
    }
  }, [active?.id, active?.start, active?.targetSeconds, now, toast, userId]);

  return null;
}
