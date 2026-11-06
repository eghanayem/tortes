import { useMemo, useState } from 'react';
import { Archive, ChevronLeft, ChevronRight, Pencil, Plus, RotateCcw } from 'lucide-react';
import type { Habit, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Dot, Empty, ErrorPage, FieldLabel, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { errMsg, fmtDay, fmtDur, fmtTime, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

function HabitDialog({ open, onOpenChange, habit, data }: { open: boolean; onOpenChange: (o: boolean) => void; habit: Habit | null; data: TrackerState }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [name, setName] = useState('');
  const [activityId, setActivityId] = useState('');
  const [goal, setGoal] = useState('20');
  const [startDate, setStartDate] = useState(data.today);
  const [error, setError] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState('');
  const key = `${open}-${habit?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) {
      setName(habit?.name ?? '');
      setActivityId(habit?.activityId ?? '');
      setGoal(String(habit?.goalMinutes ?? 20));
      setStartDate(habit?.startDate ?? data.today);
      setError(null);
    }
  }
  const pending = actions.createHabit.isPending || actions.updateHabit.isPending;
  const submit = () => {
    if (!name.trim()) return setError('Give the habit a name.');
    const h = { onSuccess: () => { notify.ok(habit ? 'Habit renamed' : 'Habit created'); onOpenChange(false); }, onError: (e: unknown) => setError(errMsg(e)) };
    if (habit) return actions.updateHabit.mutate({ id: habit.id, data: { name: name.trim() } }, h);
    const g = Number(goal);
    if (!activityId) return setError('Link the habit to an activity.');
    if (!Number.isInteger(g) || g < 1 || g > 1440) return setError('Daily goal must be 1–1440 minutes.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return setError('Pick a start date.');
    actions.createHabit.mutate({ data: { name: name.trim(), activityId, goalMinutes: g, startDate } }, h);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{habit ? 'Rename habit' : 'New daily habit'}</DialogTitle>
          <DialogDescription>
            {habit ? 'The goal and start date stay fixed so your past days keep the goal they were measured against.' : 'A day counts once the linked activity reaches the goal, across any number of sessions.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div><FieldLabel htmlFor="h-name">Name</FieldLabel><Input id="h-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning reading" data-testid="input-habit-name" /></div>
          {!habit && (
            <>
              <div>
                <FieldLabel>Activity</FieldLabel>
                <Select value={activityId} onValueChange={setActivityId}>
                  <SelectTrigger data-testid="select-habit-activity"><SelectValue placeholder="Choose an activity" /></SelectTrigger>
                  <SelectContent>
                    {data.activities.filter((a) => !a.archivedAt).map((a) => <SelectItem key={a.id} value={a.id}><span className="flex items-center gap-2"><Dot color={a.color} />{a.name}</span></SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><FieldLabel htmlFor="h-goal">Minutes per day</FieldLabel><Input id="h-goal" type="number" min={1} max={1440} value={goal} onChange={(e) => setGoal(e.target.value)} data-testid="input-habit-goal" /></div>
                <div><FieldLabel htmlFor="h-start">Starts</FieldLabel><Input id="h-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} data-testid="input-habit-start" /></div>
              </div>
            </>
          )}
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-habit">Cancel</Button>
          <Button onClick={submit} disabled={pending} data-testid="button-save-habit">{pending ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function HabitDetail({ habit, data, onEdit }: { habit: Habit; data: TrackerState; onEdit: () => void }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const p = data.habitProgress.find((x) => x.habitId === habit.id);
  const activity = data.activities.find((a) => a.id === habit.activityId);
  const color = activity?.color ?? '#2F6B73';
  const goalSec = habit.goalMinutes * 60;
  const dayMap = useMemo(() => new Map((p?.days ?? []).map((d) => [d.date, d])), [p]);
  const [ym, setYm] = useState(() => data.today.slice(0, 7));
  const [selected, setSelected] = useState<string>(data.today);

  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  for (let d = 1; d <= daysInMonth; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  const shift = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setYm(d.toISOString().slice(0, 7)); };
  const canPrev = ym > habit.startDate.slice(0, 7);
  const canNext = ym < data.today.slice(0, 7);
  const sel = dayMap.get(selected);
  const monthDone = (p?.days ?? []).filter((d) => d.date.startsWith(ym) && d.completed).length;

  const toggleArchive = () => {
    const archived = !habit.archivedAt;
    actions.updateHabit.mutate({ id: habit.id, data: { archived } }, {
      onSuccess: () => notify.ok(archived ? 'Habit archived' : 'Habit restored', archived ? 'History is kept. Restore any time.' : undefined),
      onError: (e) => notify.fail(e),
    });
  };

  return (
    <Panel key={habit.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Dot color={color} />{activity?.name ?? 'Unknown activity'} · {habit.goalMinutes} min daily · since {fmtDay(habit.startDate, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
          <h2 className="mt-1 font-display text-3xl font-medium">{habit.name}</h2>
          {habit.archivedAt && <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-accent-foreground">Archived</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={onEdit} data-testid="button-rename-habit"><Pencil /> Rename</Button>
          <Button variant="outline" size="sm" onClick={toggleArchive} disabled={actions.updateHabit.isPending} data-testid="button-archive-habit">
            {habit.archivedAt ? <><RotateCcw /> Restore</> : <><Archive /> Archive</>}
          </Button>
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          ['Days completed', `${p?.completedDays ?? 0} of ${p?.scheduledDays ?? 0}`],
          ['Overall rate', `${(p?.consistencyRate ?? 0).toFixed(1)}%`],
          ['This week so far', `${(p?.weeklyCompletionRate ?? 0).toFixed(1)}%`],
          ['Actual time', fmtDur(p?.totalSeconds ?? 0)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-muted/60 p-3">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="mt-1 font-display text-xl" data-testid={`stat-${k.toLowerCase().replace(/\s+/g, '-')}`}>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">Rates count only days that have already happened since the start date; this week counts elapsed days only.</p>

      <div className="mt-6 grid gap-6 md:grid-cols-[1fr_15rem]">
        <div>
          <div className="mb-3 flex items-center justify-between">
            <Button size="icon" variant="ghost" onClick={() => shift(-1)} disabled={!canPrev} aria-label="Previous month" data-testid="button-prev-month"><ChevronLeft /></Button>
            <div className="text-center">
              <p className="font-display text-lg">{first.toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>
              <p className="text-xs text-muted-foreground">{monthDone} completed</p>
            </div>
            <Button size="icon" variant="ghost" onClick={() => shift(1)} disabled={!canNext} aria-label="Next month" data-testid="button-next-month"><ChevronRight /></Button>
          </div>
          <div className="grid grid-cols-7 gap-1.5 text-center">
            {WEEKDAYS.map((w) => <span key={w} className="pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{w}</span>)}
            {cells.map((date, i) => {
              if (!date) return <span key={`e${i}`} />;
              const d = dayMap.get(date);
              const isSel = selected === date;
              const pct = d ? Math.min(1, d.seconds / goalSec) : 0;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={!d}
                  onClick={() => setSelected(date)}
                  data-testid={`button-day-${date}`}
                  className={cn(
                    'relative aspect-square rounded-lg text-sm transition-all disabled:cursor-default disabled:text-muted-foreground/40',
                    d && !d.completed && 'bg-muted hover:bg-secondary',
                    isSel && 'ring-2 ring-ring ring-offset-2 ring-offset-card',
                    date === data.today && 'font-bold',
                  )}
                  style={d?.completed ? { backgroundColor: color, color: '#fff' } : undefined}
                >
                  {Number(date.slice(8))}
                  {d && !d.completed && pct > 0 && (
                    <span className="absolute inset-x-2 bottom-1.5 h-0.5 overflow-hidden rounded-full bg-background">
                      <span className="block h-full" style={{ width: `${pct * 100}%`, backgroundColor: color }} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="rounded-xl border border-dashed border-input p-4" data-testid="panel-selected-day">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Selected day</p>
          <p className="mt-1 font-display text-xl">{fmtDay(selected, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
          {sel ? (
            <div className="mt-3 space-y-2 text-sm">
              <p><span className="text-muted-foreground">Actual time</span> <span className="float-right font-mono">{fmtDur(sel.seconds)}</span></p>
              <p><span className="text-muted-foreground">Goal</span> <span className="float-right font-mono">{fmtDur(goalSec)}</span></p>
              {sel.completed ? (
                <>
                  <p><span className="text-muted-foreground">Reached at</span> <span className="float-right font-mono">{sel.reachedAt ? fmtTime(sel.reachedAt) : '—'}</span></p>
                  {sel.seconds > goalSec && <p><span className="text-muted-foreground">Beyond goal</span> <span className="float-right font-mono">+{fmtDur(sel.seconds - goalSec)}</span></p>}
                  <p className="pt-2 font-medium" style={{ color }}>Completed</p>
                </>
              ) : (
                <p className="pt-2 text-muted-foreground">{selected === data.today ? `${fmtDur(goalSec - sel.seconds)} to go today, if you want it.` : 'Not reached. That’s fine; it’s just a record.'}</p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">{selected > data.today ? 'This day hasn’t happened yet.' : 'Outside this habit’s schedule.'}</p>
          )}
        </div>
      </div>
    </Panel>
  );
}

export default function HabitsPage() {
  usePageMeta('Habits', 'Daily duration habits linked to your activities, with a calendar history and honest completion rates.');
  const q = useTracker();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; habit: Habit | null }>({ open: false, habit: null });
  const [showArchived, setShowArchived] = useState(false);

  if (q.isLoading) return <LoadingPage />;
  const data = q.data;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const active = data.habits.filter((h) => !h.archivedAt);
  const archived = data.habits.filter((h) => h.archivedAt);
  const selected = data.habits.find((h) => h.id === selectedId) ?? active[0] ?? archived[0] ?? null;
  const list = showArchived ? archived : active;

  return (
    <div>
      <PageHeader eyebrow="Small, repeatable" title="Habits">
        <Button onClick={() => setDialog({ open: true, habit: null })} data-testid="button-add-habit"><Plus /> New habit</Button>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[17rem_1fr]">
        <div className="space-y-3">
          <div className="flex rounded-lg bg-muted p-1 text-sm">
            {[['Active', false, active.length], ['Archived', true, archived.length]].map(([label, val, n]) => (
              <button key={String(label)} onClick={() => setShowArchived(val as boolean)} data-testid={`button-tab-${String(label).toLowerCase()}`}
                className={cn('flex-1 rounded-md px-3 py-1.5 transition-colors', showArchived === val ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                {label} <span className="text-xs text-muted-foreground">{n as number}</span>
              </button>
            ))}
          </div>
          {list.length === 0 ? (
            <Empty title={showArchived ? 'Nothing archived' : 'No active habits'}>{showArchived ? 'Archived habits keep their history here.' : 'Tracking works fine without habits.'}</Empty>
          ) : (
            <ul className="space-y-1.5">
              {list.map((h) => {
                const a = data.activities.find((x) => x.id === h.activityId);
                const p = data.habitProgress.find((x) => x.habitId === h.id);
                return (
                  <li key={h.id}>
                    <button onClick={() => setSelectedId(h.id)} data-testid={`button-select-habit-${h.id}`}
                      className={cn('w-full rounded-xl border px-4 py-3 text-left transition-colors', selected?.id === h.id ? 'border-primary/40 bg-card' : 'border-transparent hover:bg-card/70')}>
                      <span className="flex items-center gap-2 font-medium"><Dot color={a?.color ?? '#999'} />{h.name}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{h.goalMinutes} min · {p?.completedDays ?? 0}/{p?.scheduledDays ?? 0} days</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {selected ? (
          <HabitDetail key={selected.id} habit={selected} data={data} onEdit={() => setDialog({ open: true, habit: selected })} />
        ) : (
          <Empty title="No habits yet">Create one to see a calendar of completed days.</Empty>
        )}
      </div>
      <HabitDialog open={dialog.open} habit={dialog.habit} data={data} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} />
    </div>
  );
}
