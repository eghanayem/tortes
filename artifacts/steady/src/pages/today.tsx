import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Check, CornerDownRight, Play, Plus, Square } from 'lucide-react';
import { Link } from 'wouter';
import type { Job, SessionNote, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConflictNotice, NoteListEditor, NotesView, cleanNotes, isConflict, notesKey, validateNotes } from '@/components/steady/notes';
import { JobDialog, JobSelect, Memberships, StatusPill } from '@/components/steady/job-bits';
import { HistoryOffer } from '@/components/steady/history-offer';
import { Dot, ErrorPage, FormError, LoadingPage, PageHeader, Panel, useNow } from '@/components/steady/bits';
import { describeGoal, effectiveEligibility, errMsg, goalWindowNoun, isEligibleDate, isTrackable, fmtClock, fmtDay, fmtDur, fmtTime, jobTree, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

function TimerPanel({ data, onCreate, onDirtyChange }: { data: TrackerState; onCreate: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const live = data.jobs.filter((a) => isTrackable(data.jobs, a));
  const active = data.activeSession;
  const now = useNow(!!active);
  const [activityId, setActivityId] = useState('');
  const [task, setTask] = useState('');
  const [beforeNotes, setBeforeNotes] = useState<SessionNote[]>([]);
  const [afterNotes, setAfterNotes] = useState<SessionNote[]>([]);
  const [switching, setSwitching] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // During-notes draft for the running session; never overwritten by polling while dirty.
  const allSaved = active?.noteEntries ?? [];
  const serverDuring = allSaved.filter((n) => n.phase === 'during');
  const serverKey = notesKey(serverDuring);
  const serverRev = active?.notesRevision ?? 0;
  const [draft, setDraft] = useState<SessionNote[]>([]);
  const [baseKey, setBaseKey] = useState('[]');
  const [baseRev, setBaseRev] = useState(0);
  const [forId, setForId] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [duringError, setDuringError] = useState<string | null>(null);
  const dirty = !!active && notesKey(cleanNotes(draft)) !== baseKey;
  const saving = actions.updateSessionNotes.isPending;

  if (active && forId !== active.id) {
    setForId(active.id); setDraft(serverDuring); setBaseKey(serverKey); setBaseRev(serverRev); setConflict(false); setDuringError(null);
  } else if (active && !dirty && !saving && !conflict && serverRev > baseRev) {
    setDraft(serverDuring); setBaseKey(serverKey); setBaseRev(serverRev);
  }

  const dirtyRef = useRef(onDirtyChange);
  dirtyRef.current = onDirtyChange;
  const hasTimerDrafts = dirty || saving || cleanNotes(afterNotes).length > 0 || cleanNotes(beforeNotes).length > 0 || task.trim().length > 0;
  useEffect(() => { dirtyRef.current(hasTimerDrafts); }, [hasTimerDrafts]);

  const current = active ? data.jobs.find((a) => a.id === active.activityId) : undefined;
  const elapsed = active ? (now - new Date(active.start).getTime()) / 1000 : 0;
  const busy = actions.startTimer.isPending || actions.stopTimer.isPending || actions.switchTimer.isPending || saving;

  const reset = () => { setTask(''); setBeforeNotes([]); setSwitching(false); setFormError(null); };

  const saveDuring = () => {
    if (!active) return;
    const clean = cleanNotes(draft);
    const others = allSaved.filter((n) => n.phase !== 'during');
    const err = validateNotes([...others, ...clean]);
    if (err) return setDuringError(err);
    setDuringError(null);
    const savedKey = notesKey(clean);
    actions.updateSessionNotes.mutate(
      { id: active.id, data: { noteEntries: [...others, ...clean], expectedNotesRevision: baseRev, expectedActiveId: active.id } },
      {
        onSuccess: () => { setDraft(clean); setBaseKey(savedKey); setBaseRev(baseRev + 1); setConflict(false); notify.ok('During notes saved', 'The timer is still running.'); },
        onError: (e) => { if (isConflict(e)) setConflict(true); else setDuringError(errMsg(e)); },
      },
    );
  };
  const discardDuring = () => { setDraft(serverDuring); setBaseKey(serverKey); setBaseRev(serverRev); setConflict(false); setDuringError(null); };
  const blockIfDirty = () => {
    if (!dirty) return false;
    setDuringError('You have unsaved during notes. Save or discard them first, so nothing is lost.');
    return true;
  };

  const start = () => {
    if (!activityId) return;
    const clean = cleanNotes(beforeNotes);
    const err = validateNotes(clean);
    if (err) return setFormError(err);
    actions.startTimer.mutate(
      { data: { activityId, task: task.trim() || undefined, notes: '', noteEntries: clean } },
      { onSuccess: () => { reset(); notify.ok('Clocked in'); }, onError: (e) => setFormError(errMsg(e)) },
    );
  };
  const stop = () => {
    if (!active || blockIfDirty()) return;
    const clean = cleanNotes(afterNotes);
    const err = validateNotes([...allSaved, ...clean]);
    if (err) return setFormError(err);
    setFormError(null);
    actions.stopTimer.mutate(
      { data: { expectedActiveId: active.id, afterNoteEntries: clean } },
      { onSuccess: () => { setAfterNotes([]); notify.ok('Clocked out', 'Session saved to your records.'); }, onError: (e) => setFormError(errMsg(e)) },
    );
  };
  const doSwitch = () => {
    if (!active || !activityId || blockIfDirty()) return;
    if (cleanNotes(afterNotes).length) return setFormError('Your after notes belong to the current session. Clock out to save them, or remove them before switching.');
    const clean = cleanNotes(beforeNotes);
    const err = validateNotes(clean);
    if (err) return setFormError(err);
    actions.switchTimer.mutate(
      { data: { activityId, task: task.trim() || undefined, notes: '', noteEntries: clean, expectedActiveId: active.id } },
      { onSuccess: () => { reset(); notify.ok('Switched', 'Previous session saved with its notes; new one started at the same moment.'); }, onError: (e) => setFormError(errMsg(e)) },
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
          <div className="mt-4"><NotesView notes={allSaved} phases={['before', 'legacy']} compact testId="text-active-saved-notes" /></div>

          <div className="mt-5 rounded-xl border border-input/70 bg-card/60 p-3.5" data-testid="panel-during-notes">
            <NoteListEditor notes={draft} onChange={(n) => { setDraft(n); setDuringError(null); }} phases={['during']} addable={['during']}
              extra={allSaved.filter((n) => n.phase !== 'during')} idBase="during" disabled={saving} />
            {conflict && <div className="mt-3"><ConflictNotice onReload={discardDuring} onKeep={() => { setBaseRev(serverRev); setConflict(false); }} /></div>}
            {duringError && <p role="alert" className="mt-2 text-xs text-destructive" data-testid="text-during-error">{duringError}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={saveDuring} disabled={!dirty || saving || conflict} data-testid="button-save-during">{saving ? 'Saving…' : 'Save during notes'}</Button>
              {dirty && <Button type="button" size="sm" variant="ghost" onClick={discardDuring} disabled={saving} data-testid="button-discard-during">Discard changes</Button>}
              <span className="text-xs text-muted-foreground" aria-live="polite">{dirty ? 'Unsaved changes' : 'Saved'}</span>
            </div>
          </div>

          {!switching ? (
            <div className="mt-5 space-y-3">
              <div className="rounded-xl border border-dashed border-input p-3.5">
                <NoteListEditor notes={afterNotes} onChange={setAfterNotes} phases={['after']} addable={['after']} extra={allSaved} idBase="after" disabled={busy} />
                <p className="mt-1 text-xs text-muted-foreground">After notes are added when you clock out. Earlier notes stay as they are.</p>
              </div>
              <FormError message={formError} />
              <div className="flex flex-wrap gap-2">
                <Button size="lg" onClick={stop} disabled={busy} data-testid="button-clock-out">
                  <Square className="fill-current" /> Clock out
                </Button>
                <Button size="lg" variant="outline" onClick={() => { setSwitching(true); setActivityId(''); setBeforeNotes([]); setFormError(null); }} disabled={busy} data-testid="button-open-switch">
                  <ArrowRightLeft /> Switch job
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">Taking a break? Clock out. Breaks aren't counted, and you can clock back in any time.</p>
            </div>
          ) : (
            <div className="mt-5 space-y-3 rounded-xl border border-dashed border-input bg-muted/40 p-4">
              <p className="text-sm">Switch ends this session with its notes as saved, and starts the next at the same server moment, so nothing overlaps.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <JobSelect jobs={data.jobs} exclude={active.activityId} value={activityId} onChange={setActivityId} testId="select-switch-job" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Session label (optional)" maxLength={500} data-testid="input-switch-task" />
              </div>
              <NoteListEditor notes={beforeNotes} onChange={setBeforeNotes} phases={['before']} addable={['before']} idBase="switch-before" disabled={busy} />
              <FormError message={formError} />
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
              <NoteListEditor notes={beforeNotes} onChange={setBeforeNotes} phases={['before']} addable={['before']} idBase="start-before" disabled={busy} />
              <p className="text-xs text-muted-foreground">During notes can be added once the timer is running; after notes when you clock out.</p>
              <FormError message={formError} />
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
  const goal = data.goals.find((g) => g.id === goalId);
  const scheduledToday = goal ? isEligibleDate(effectiveEligibility(goal, job), data.today) : true;
  const toggle = () =>
    actions.setCheckin.mutate(
      { data: { goalId, date: data.today, completed: !done } },
      { onSuccess: () => notify.ok(done ? 'Unchecked' : 'Checked off', name), onError: (e) => notify.fail(e) },
    );
  return (
    <li className="flex items-center gap-3">
      <button type="button" onClick={toggle} disabled={actions.setCheckin.isPending || (!scheduledToday && !done)} aria-pressed={done} aria-label={`${done ? 'Uncheck' : scheduledToday ? 'Check off' : 'Not scheduled today'} ${name}`}
        title={scheduledToday ? undefined : 'Today is excluded from this goal; it is not counted as missed'}
        className={cn('flex size-6 shrink-0 items-center justify-center rounded-md border-2 transition-all', done ? 'border-transparent text-white' : scheduledToday ? 'border-input hover:border-primary' : 'border-dashed border-input/50 text-muted-foreground')}
        style={done ? { backgroundColor: job.color } : undefined} data-testid={`button-check-${goalId}`}>
        {done && <Check className="size-4" strokeWidth={3} />}
      </button>
      <span className={cn('flex-1 text-sm', done && 'text-muted-foreground line-through decoration-1')}>{name}</span>
      {!scheduledToday && <span className="text-[11px] text-muted-foreground">not scheduled</span>}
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
  const [duringDirty, setDuringDirty] = useState(false);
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
    if (duringDirty) { notify.fail('Use the timer controls to include your draft notes and label, or clear them before using a quick action.', 'Unsaved session details'); return; }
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
      <HistoryOffer className="mb-5" />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <TimerPanel data={data} onCreate={() => setCreateOpen(true)} onDirtyChange={setDuringDirty} />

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
