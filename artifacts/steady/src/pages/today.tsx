import { useMemo, useState } from 'react';
import { ArrowRightLeft, Check, CornerDownRight, Play, Plus, Square } from 'lucide-react';
import { Link } from 'wouter';
import type { Job, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { JobDialog, JobSelect, Memberships, StatusPill } from '@/components/steady/job-bits';
import { Dot, ErrorPage, FieldLabel, LoadingPage, PageHeader, Panel, useNow } from '@/components/steady/bits';
import { describeGoal, goalWindowNoun, isTrackable, fmtClock, fmtDay, fmtDur, fmtTime, jobTree, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

function TimerPanel({ data, onCreate }: { data: TrackerState; onCreate: () => void }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const live = data.jobs.filter((a) => isTrackable(data.jobs, a));
  const active = data.activeSession;
  const now = useNow(!!active);
  const [activityId, setActivityId] = useState('');
  const [task, setTask] = useState('');
  const [notes, setNotes] = useState('');
  const [stopNotes, setStopNotes] = useState('');
  const [switching, setSwitching] = useState(false);

  const current = active ? data.jobs.find((a) => a.id === active.activityId) : undefined;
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
      { data: { expectedActiveId: active.id, afterNotes: stopNotes.trim() || undefined } },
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
            Clocked in to <span className="font-semibold text-foreground" data-testid="text-active-activity">{current?.name ?? 'Unknown job'}</span>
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
                <FieldLabel htmlFor="stop-notes">Notes after (optional)</FieldLabel>
                <Textarea id="stop-notes" rows={2} value={stopNotes} onChange={(e) => setStopNotes(e.target.value)} placeholder="How it went, what's next. Your earlier notes are kept." data-testid="input-stop-notes" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="lg" onClick={stop} disabled={busy} data-testid="button-clock-out">
                  <Square className="fill-current" /> Clock out
                </Button>
                <Button size="lg" variant="outline" onClick={() => { setSwitching(true); setActivityId(''); }} disabled={busy} data-testid="button-open-switch">
                  <ArrowRightLeft /> Switch job
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Taking a break? Clock out. Breaks aren't counted, and you can clock back in any time.</p>
            </div>
          ) : (
            <div className="mt-6 space-y-3 rounded-xl border border-dashed border-input bg-muted/40 p-4">
              <p className="text-sm">Switch ends this session and starts the next at the same server moment, so nothing overlaps.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <JobSelect jobs={data.jobs} exclude={active.activityId} value={activityId} onChange={setActivityId} testId="select-switch-job" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Session label (optional)" maxLength={500} data-testid="input-switch-task" />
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
            <div className="mt-6 rounded-xl border border-dashed border-input bg-muted/40 p-5">
              <p className="font-display text-lg">Nothing to clock into yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Steady starts empty on purpose. Name the first thing you spend time on, a class, a project, a habit, and the clock is ready.</p>
              <Button className="mt-4" onClick={onCreate} data-testid="button-create-first-job-timer"><Plus /> Create your first job</Button>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <JobSelect jobs={data.jobs} value={activityId} onChange={setActivityId} testId="select-start-job" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Session label (optional)" maxLength={500} data-testid="input-start-task" />
              </div>
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes before / during (optional)" data-testid="input-start-notes" />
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

function CheckRow({ data, goalId, job, name }: { data: TrackerState; goalId: string; job: Job; name: string }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const done = data.checkins.some((c) => c.goalId === goalId && c.date === data.today && c.completed);
  const toggle = () =>
    actions.setCheckin.mutate(
      { data: { goalId, date: data.today, completed: !done } },
      { onSuccess: () => notify.ok(done ? 'Unchecked' : 'Checked off', name), onError: (e) => notify.fail(e) },
    );
  return (
    <li className="flex items-center gap-3">
      <button type="button" onClick={toggle} disabled={actions.setCheckin.isPending} aria-pressed={done} aria-label={`${done ? 'Uncheck' : 'Check off'} ${name}`}
        className={cn('flex size-6 shrink-0 items-center justify-center rounded-md border-2 transition-all', done ? 'border-transparent text-white' : 'border-input hover:border-primary')}
        style={done ? { backgroundColor: job.color } : undefined} data-testid={`button-check-${goalId}`}>
        {done && <Check className="size-4" strokeWidth={3} />}
      </button>
      <span className={cn('flex-1 text-sm', done && 'text-muted-foreground line-through decoration-1')}>{name}</span>
      <Link href={`/jobs/${job.id}`} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary"><Dot color={job.color} />{job.name}</Link>
    </li>
  );
}

export default function TodayPage() {
  usePageMeta('Today', 'Clock in, see today’s jobs and goals, and glance at your current week in Steady.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const [createOpen, setCreateOpen] = useState(false);
  const data = q.data;

  const reports = useMemo(() => new Map((data?.jobReports ?? []).map((r) => [r.jobId, r])), [data]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const rows = jobTree(data.jobs);
  const jobsById = new Map(data.jobs.map((j) => [j.id, j]));
  const active = data.activeSession;
  const checks = data.goals.filter((g) => g.kind === 'checkbox' && !g.archivedAt && g.startsOn <= data.today && jobsById.get(g.jobId) && !jobsById.get(g.jobId)?.archivedAt);
  const durationGoals = data.goals.filter((g) => g.kind === 'duration' && !g.archivedAt && g.startsOn <= data.today && !jobsById.get(g.jobId)?.archivedAt);
  const maxDay = Math.max(1, ...data.dayTotals.map((d) => d.focusedSeconds + d.obligationSeconds));
  const weekFocused = data.dayTotals.reduce((s, d) => s + d.focusedSeconds, 0);
  const weekObl = data.dayTotals.reduce((s, d) => s + d.obligationSeconds, 0);

  const quick = (a: Job) => {
    if (active?.activityId === a.id) return;
    const handlers = { onError: (e: unknown) => notify.fail(e), onSuccess: () => notify.ok(active ? `Switched to ${a.name}` : `Clocked in to ${a.name}`) };
    if (active) actions.switchTimer.mutate({ data: { activityId: a.id, expectedActiveId: active.id } }, handlers);
    else actions.startTimer.mutate({ data: { activityId: a.id } }, handlers);
  };
  const quickBusy = actions.startTimer.isPending || actions.switchTimer.isPending;

  return (
    <div>
      <PageHeader eyebrow={fmtDay(data.today, { weekday: 'long', month: 'long', day: 'numeric' })} title="Today">
        {rows.length > 0 && <Button variant="outline" onClick={() => setCreateOpen(true)} data-testid="button-new-job-today"><Plus /> New job</Button>}
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <TimerPanel data={data} onCreate={() => setCreateOpen(true)} />

        <Panel title="Jobs" className="rise-1" aside={<span className="text-xs text-muted-foreground">today · this week</span>}>
          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-input/80 bg-muted/40 px-5 py-8 text-center">
              <p className="font-display text-lg">No jobs yet</p>
              <p className="mt-1 text-sm text-muted-foreground">No presets, no guesses. Jobs can nest, so “Semester” can hold each class.</p>
              <Button size="sm" variant="outline" className="mt-4" onClick={() => setCreateOpen(true)} data-testid="button-create-first-job-list"><Plus /> Create a job</Button>
            </div>
          ) : (
            <ul className="-mx-2 space-y-0.5">
              {rows.map(({ job: a, depth, key }) => {
                const r = reports.get(a.id);
                const isActive = active?.activityId === a.id;
                return (
                  <li key={key} className="group flex items-center gap-1 rounded-lg transition-colors hover:bg-muted" style={{ paddingLeft: depth * 16 }}>
                    <Link href={`/jobs/${a.id}`} className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2', isActive && 'bg-accent/60')} data-testid={`link-today-job-${a.id}`}>
                      {depth > 0 && <CornerDownRight className="size-3 shrink-0 text-muted-foreground/50" />}
                      <Dot color={a.color} />
                      <span className="flex-1 truncate text-sm font-medium">{a.name} <Memberships job={a} jobs={data.jobs} /></span>
                      {r && r.status !== 'inactive' && <StatusPill status={r.status} className="hidden sm:inline-flex" />}
                      <span className="font-mono text-xs tabular text-muted-foreground">{fmtDur(r?.todaySeconds ?? 0)} · {fmtDur(r?.weekSeconds ?? 0)}</span>
                    </Link>
                    {!isTrackable(data.jobs, a) ? <span className="w-14 shrink-0 pr-2 text-right text-[11px] text-muted-foreground" title="Grouping only: track its sub-jobs">group</span> :
                    <button type="button" onClick={() => quick(a)} disabled={quickBusy || isActive} data-testid={`button-quick-${a.id}`}
                      className="w-14 shrink-0 pr-2 text-right text-xs font-medium text-primary disabled:text-muted-foreground md:opacity-0 md:group-hover:opacity-100">
                      {isActive ? 'running' : active ? 'switch' : 'start'}
                    </button>}
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Parent totals include sub-jobs. A running timer is folded in at each refresh.</p>}
        </Panel>

        <Panel title="Check off today" className="rise-2">
          {checks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Checkbox goals show up here for a one-tap tick, no timer needed. {rows.length > 0 ? 'Add one from any job’s page.' : 'Create a job first, then give it a checkbox goal if you like.'}
            </p>
          ) : (
            <ul className="space-y-3">
              {checks.map((g) => <CheckRow key={g.id} data={data} goalId={g.id} name={g.name} job={jobsById.get(g.jobId)!} />)}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Missed a day? Earlier dates can be checked from the job’s page.</p>
          {durationGoals.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Time goals, each in its own period</p>
              <ul className="space-y-3">
                {durationGoals.map((g) => {
                  const job = jobsById.get(g.jobId);
                  const gr = reports.get(g.jobId)?.goals.find((x) => x.goalId === g.id);
                  const cur = gr?.current;
                  const top = Math.max(1, ...(g.targets ?? []).map((t) => t.minutes)) * 60;
                  return (
                    <li key={g.id} data-testid={`goal-today-${g.id}`}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <Link href={`/jobs/${g.jobId}`} className="flex min-w-0 items-center gap-2 font-medium hover:text-primary"><Dot color={job?.color ?? '#999'} /><span className="truncate">{g.name}</span></Link>
                        {cur && <StatusPill status={cur.status} />}
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="grow-x h-full rounded-full" style={{ transform: `scaleX(${Math.min(1, (cur?.seconds ?? 0) / top)})`, backgroundColor: job?.color }} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        This {goalWindowNoun(g)}: <span className="font-mono text-foreground">{fmtDur(cur?.seconds ?? 0)}</span> · {describeGoal(g)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>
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
    <JobDialog open={createOpen} onOpenChange={setCreateOpen} job={null} jobs={data.jobs} />
    </div>
  );
}
