import { useMemo, useState } from 'react';
import { ArrowRightLeft, Play, Square } from 'lucide-react';
import type { Activity, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dot, Empty, ErrorPage, FieldLabel, LoadingPage, PageHeader, Panel, useNow } from '@/components/steady/bits';
import { fmtClock, fmtDay, fmtDur, fmtTime, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

function ActivitySelect({ activities, value, onChange, testId }: { activities: Activity[]; value: string; onChange: (v: string) => void; testId: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger data-testid={testId}>
        <SelectValue placeholder="Choose an activity" />
      </SelectTrigger>
      <SelectContent>
        {activities.map((a) => (
          <SelectItem key={a.id} value={a.id}>
            <span className="flex items-center gap-2">
              <Dot color={a.color} /> {a.name}
              <span className="text-xs text-muted-foreground">{a.kind === 'obligation' ? 'obligation' : ''}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TimerPanel({ data }: { data: TrackerState }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const live = data.activities.filter((a) => !a.archivedAt);
  const active = data.activeSession;
  const now = useNow(!!active);
  const [activityId, setActivityId] = useState('');
  const [task, setTask] = useState('');
  const [notes, setNotes] = useState('');
  const [stopNotes, setStopNotes] = useState('');
  const [switching, setSwitching] = useState(false);

  const current = active ? data.activities.find((a) => a.id === active.activityId) : undefined;
  const elapsed = active ? (now - new Date(active.start).getTime()) / 1000 : 0;
  const busy = actions.startTimer.isPending || actions.stopTimer.isPending || actions.switchTimer.isPending;

  const reset = () => {
    setTask('');
    setNotes('');
    setSwitching(false);
  };

  const start = () => {
    if (!activityId) return;
    actions.startTimer.mutate(
      { data: { activityId, task: task.trim() || undefined, notes: notes.trim() || undefined } },
      { onSuccess: () => { reset(); notify.ok('Clocked in'); }, onError: (e) => notify.fail(e, 'Could not clock in') },
    );
  };
  const stop = () => {
    if (!active) return;
    actions.stopTimer.mutate(
      { data: { expectedActiveId: active.id, notes: stopNotes.trim() || undefined } },
      { onSuccess: () => { setStopNotes(''); notify.ok('Clocked out', 'Session saved to your records.'); }, onError: (e) => notify.fail(e, 'Could not clock out') },
    );
  };
  const doSwitch = () => {
    if (!active || !activityId) return;
    actions.switchTimer.mutate(
      { data: { activityId, task: task.trim() || undefined, notes: notes.trim() || undefined, expectedActiveId: active.id } },
      { onSuccess: () => { reset(); notify.ok('Switched', 'Previous session saved; new one started at the same moment.'); }, onError: (e) => notify.fail(e, 'Could not switch') },
    );
  };

  const color = current?.color ?? '#2F6B73';

  return (
    <Panel className="relative overflow-hidden">
      <div
        className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full opacity-[0.13] blur-2xl transition-colors duration-700"
        style={{ backgroundColor: active ? color : '#E08A5B' }}
      />
      {active ? (
        <div className="relative">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="relative flex size-2.5">
              <span className="breathe absolute inset-0 rounded-full" style={{ backgroundColor: color }} />
              <span className="relative size-2.5 rounded-full" style={{ backgroundColor: color }} />
            </span>
            Clocked in to <span className="font-semibold text-foreground" data-testid="text-active-activity">{current?.name ?? 'Unknown activity'}</span>
          </div>
          <div className="mt-3 font-mono text-6xl font-medium tracking-tight tabular md:text-7xl" data-testid="text-timer">
            {fmtClock(elapsed)}
          </div>
          <p className="mt-2 text-sm text-muted-foreground" data-testid="text-active-start">
            Started {fmtTime(active.start)}
            {active.task && <> · <span className="text-foreground">{active.task}</span></>}
          </p>
          {active.notes && <p className="mt-1 text-sm italic text-muted-foreground">{active.notes}</p>}

          {!switching ? (
            <div className="mt-6 space-y-3">
              <div>
                <FieldLabel htmlFor="stop-notes">Notes to save with this session (optional)</FieldLabel>
                <Textarea id="stop-notes" rows={2} value={stopNotes} onChange={(e) => setStopNotes(e.target.value)} placeholder="What happened, what's next" data-testid="input-stop-notes" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="lg" onClick={stop} disabled={busy} data-testid="button-clock-out">
                  <Square className="fill-current" /> Clock out
                </Button>
                <Button size="lg" variant="outline" onClick={() => { setSwitching(true); setActivityId(''); }} disabled={busy} data-testid="button-open-switch">
                  <ArrowRightLeft /> Switch activity
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Taking a break? Clock out. Breaks aren't counted, and you can clock back in any time.</p>
            </div>
          ) : (
            <div className="mt-6 space-y-3 rounded-xl border border-dashed border-input bg-muted/40 p-4">
              <p className="text-sm">Switch ends this session and starts the next at the same server moment, so nothing overlaps.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <ActivitySelect activities={live.filter((a) => a.id !== active.activityId)} value={activityId} onChange={setActivityId} testId="select-switch-activity" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Task (optional)" maxLength={500} data-testid="input-switch-task" />
              </div>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes for the new session (optional)" data-testid="input-switch-notes" />
              <div className="flex gap-2">
                <Button onClick={doSwitch} disabled={!activityId || busy} data-testid="button-confirm-switch">
                  <ArrowRightLeft /> Switch now
                </Button>
                <Button variant="ghost" onClick={reset} data-testid="button-cancel-switch">Cancel</Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="relative">
          <p className="text-sm text-muted-foreground">Off the clock</p>
          <div className="mt-2 font-mono text-6xl font-medium tracking-tight text-muted-foreground/50 tabular md:text-7xl">00:00:00</div>
          {live.length === 0 ? (
            <div className="mt-6"><Empty title="No activities yet">Add one on the Activities page to start tracking.</Empty></div>
          ) : (
            <div className="mt-6 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <ActivitySelect activities={live} value={activityId} onChange={setActivityId} testId="select-start-activity" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Task (optional)" maxLength={500} data-testid="input-start-task" />
              </div>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" data-testid="input-start-notes" />
              <Button size="lg" onClick={start} disabled={!activityId || busy} data-testid="button-clock-in">
                <Play className="fill-current" /> Clock in
              </Button>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

export default function TodayPage() {
  usePageMeta('Today', 'Clock in, see today’s activities and habits, and glance at your current week in Steady.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const data = q.data;

  const totals = useMemo(() => new Map((data?.activityTotals ?? []).map((t) => [t.activityId, t])), [data]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const live = data.activities.filter((a) => !a.archivedAt);
  const active = data.activeSession;
  const habits = data.habits.filter((h) => !h.archivedAt);
  const maxDay = Math.max(1, ...data.dayTotals.map((d) => d.focusedSeconds + d.obligationSeconds));
  const weekFocused = data.dayTotals.reduce((s, d) => s + d.focusedSeconds, 0);
  const weekObl = data.dayTotals.reduce((s, d) => s + d.obligationSeconds, 0);

  const quick = (a: Activity) => {
    if (active?.activityId === a.id) return;
    const handlers = { onError: (e: unknown) => notify.fail(e), onSuccess: () => notify.ok(active ? `Switched to ${a.name}` : `Clocked in to ${a.name}`) };
    if (active) actions.switchTimer.mutate({ data: { activityId: a.id, expectedActiveId: active.id } }, handlers);
    else actions.startTimer.mutate({ data: { activityId: a.id } }, handlers);
  };
  const quickBusy = actions.startTimer.isPending || actions.switchTimer.isPending;

  return (
    <div>
      <PageHeader eyebrow={fmtDay(data.today, { weekday: 'long', month: 'long', day: 'numeric' })} title="Today" />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <TimerPanel data={data} />

        <Panel title="Activities" className="rise-1" aside={<span className="text-xs text-muted-foreground">today · this week</span>}>
          {live.length === 0 ? (
            <Empty title="Nothing to track yet">Create activities on the Activities page.</Empty>
          ) : (
            <ul className="-mx-2 space-y-0.5">
              {live.map((a) => {
                const t = totals.get(a.id);
                const isActive = active?.activityId === a.id;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => quick(a)}
                      disabled={quickBusy || isActive}
                      data-testid={`button-quick-${a.id}`}
                      className={cn(
                        'group flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted disabled:cursor-default',
                        isActive && 'bg-accent/60',
                      )}
                    >
                      <Dot color={a.color} />
                      <span className="flex-1 truncate text-sm font-medium">{a.name}</span>
                      <span className="font-mono text-xs tabular text-muted-foreground">
                        {fmtDur(t?.todaySeconds ?? 0)} · {fmtDur(t?.weekSeconds ?? 0)}
                      </span>
                      <span className="w-14 text-right text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
                        {isActive ? 'running' : active ? 'switch' : 'start'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Totals include saved sessions; a running timer is folded in at each refresh.</p>
        </Panel>

        <Panel title="Daily habits" className="rise-2">
          {habits.length === 0 ? (
            <Empty title="No habits running">Habits are optional. Add one on the Habits page if it helps.</Empty>
          ) : (
            <ul className="space-y-4">
              {habits.map((h) => {
                const p = data.habitProgress.find((x) => x.habitId === h.id);
                const a = data.activities.find((x) => x.id === h.activityId);
                const sec = p?.todaySeconds ?? 0;
                const goal = h.goalMinutes * 60;
                const pct = Math.min(1, sec / goal);
                const done = sec >= goal;
                return (
                  <li key={h.id} data-testid={`habit-today-${h.id}`}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2 font-medium"><Dot color={a?.color ?? '#999'} />{h.name}</span>
                      <span className="font-mono text-xs tabular text-muted-foreground">
                        {fmtDur(sec)} / {fmtDur(goal)}{done && sec > goal ? ` · +${fmtDur(sec - goal)}` : ''}
                      </span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                      <div className="grow-x h-full rounded-full" style={{ transform: `scaleX(${pct})`, backgroundColor: a?.color ?? 'hsl(var(--primary))' }} />
                    </div>
                    {done && <p className="mt-1 text-xs text-primary">Done for today</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="This week" className="rise-3" aside={<span className="text-xs text-muted-foreground">{fmtDay(data.weekStart, { month: 'short', day: 'numeric' })} – {fmtDay(data.dayTotals[data.dayTotals.length - 1]?.date ?? data.weekStart, { month: 'short', day: 'numeric' })}</span>}>
          <div className="mb-4 flex gap-6 text-sm">
            <div><p className="text-xs text-muted-foreground">Focused</p><p className="font-display text-2xl" data-testid="text-week-focused">{fmtDur(weekFocused)}</p></div>
            <div><p className="text-xs text-muted-foreground">Obligations</p><p className="font-display text-2xl" data-testid="text-week-obligation">{fmtDur(weekObl)}</p></div>
          </div>
          <ul className="space-y-1.5">
            {data.dayTotals.map((d) => {
              const isToday = d.date === data.today;
              const future = d.date > data.today;
              return (
                <li key={d.date} className={cn('grid grid-cols-[3rem_1fr_4.5rem] items-center gap-3 text-xs', future && 'opacity-40')}>
                  <span className={cn('font-medium', isToday && 'text-primary')}>{fmtDay(d.date, { weekday: 'short' })}</span>
                  <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary" style={{ width: `${(d.focusedSeconds / maxDay) * 100}%` }} />
                    <div className="h-full bg-chart-2" style={{ width: `${(d.obligationSeconds / maxDay) * 100}%` }} />
                  </div>
                  <span className="text-right font-mono tabular text-muted-foreground">{fmtDur(d.focusedSeconds + d.obligationSeconds)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" />focused</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-chart-2" />obligation</span>
          </div>
        </Panel>
      </div>
    </div>
  );
}
