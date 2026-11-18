import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowRightLeft, Check, ChevronDown, CornerDownRight, Play, Plus, Square, X } from 'lucide-react';
import { Link } from 'wouter';
import { useUser } from '@clerk/react';
import type { Goal, Job, Place, SessionNote, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConflictNotice, NoteListEditor, NotesView, cleanNotes, isConflict, notesKey, validateNotes } from '@/components/steady/notes';
import { JobDialog, JobSelect, Memberships, StatusPill } from '@/components/steady/job-bits';
import { HistoryOffer } from '@/components/steady/history-offer';
import { PlaceEditor } from '@/components/steady/place-editor';
import { RoutineSelector } from '@/components/steady/routines';
import { BreakTimer } from '@/components/steady/break-timer';
import { Dot, ErrorPage, FormError, LoadingPage, PageHeader, Panel, useNow } from '@/components/steady/bits';
import { formatTimeGoal, primeSessionGoalAudio, SessionGoalPicker, SessionGoalProgress } from '@/components/steady/session-goal';
import { dayInTimezone, describeGoal, effectiveEligibility, errMsg, goalWindowNoun, isEligibleDate, isTrackable, fmtClock, fmtDay, fmtDur, fmtTime, jobTree, parentsOf, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

type RecentSession = TrackerState['sessions'][number];

function relativeSessionTime(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

function RecentSessionSelect({
  data, excludeActivityId, value, onChange, onSelect,
}: {
  data: TrackerState; excludeActivityId?: string; value: string;
  onChange: (value: string) => void; onSelect: (session: RecentSession) => void;
}) {
  const recent = useMemo(() => data.sessions
    .filter((session) => !!session.end && session.activityId !== excludeActivityId)
    .map((session) => ({ session, job: data.jobs.find((job) => job.id === session.activityId) }))
    .filter((item): item is { session: RecentSession; job: Job } => !!item.job &&
      !item.job.archivedAt && item.job.clockInEnabled !== false && isTrackable(data.jobs, item.job))
    .sort((a, b) => b.session.end!.localeCompare(a.session.end!))
    .slice(0, 8), [data.jobs, data.sessions, excludeActivityId]);

  useEffect(() => {
    if (value && !recent.some(({ session }) => session.id === value)) onChange('');
  }, [onChange, recent, value]);

  return (
    <div className="rounded-xl border border-dashed border-input/80 bg-muted/25 p-3" data-testid="panel-recent-sessions">
      <label className="mb-1.5 block text-xs font-medium" htmlFor="select-recent-session">Start from a recent session</label>
      {recent.length ? (
        <Select value={value || undefined} onValueChange={(id) => {
          onChange(id);
          const selected = recent.find(({ session }) => session.id === id)?.session;
          if (selected) onSelect(selected);
        }}>
          <SelectTrigger id="select-recent-session" data-testid="select-recent-session"><SelectValue placeholder="Choose a session to reuse" /></SelectTrigger>
          <SelectContent>
            {recent.map(({ session, job }) => {
              const label = `${job.name}: ${session.task?.trim() || 'No label'} · ${fmtDur((Date.parse(session.end!) - Date.parse(session.start)) / 1000)} · ${relativeSessionTime(session.end!)}`;
              return <SelectItem key={session.id} value={session.id} textValue={label}>
                <span className="block max-w-[min(70vw,28rem)] truncate">{label}</span>
              </SelectItem>;
            })}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-xs text-muted-foreground">
          {data.sessions.length === 0
            ? data.activeSession ? 'Finish a session once and it will appear here.' : 'After your first clock-out, recent sessions will be available here.'
            : 'No recent session is eligible to restart. Archived, timer-disabled, parent-restricted, and currently active jobs are excluded.'}
        </p>
      )}
      {recent.length > 0 && <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
        This prefills the job, label, and before notes only. It starts a new session now; the old time, quantities, and during/after notes stay unchanged.
      </p>}
    </div>
  );
}

function PomodoroGuidanceForUser({ userId }: { userId: string }) {
  const storageKey = `steady:pomodoro-dismissed:${userId}`;
  const [dismissed, setDismissed] = useState(() => {
    try { return window.localStorage.getItem(storageKey) === 'true'; } catch { return false; }
  });
  if (dismissed) return null;
  return (
    <aside className="mt-5 rounded-xl border border-chart-2/30 bg-chart-2/5 p-3.5" aria-label="Optional focus and break guidance" data-testid="panel-pomodoro-guidance">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Optional focus-and-break idea</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            One common pattern is about 25 minutes of focus, then a 5-minute break; after around four rounds, take a longer break. Adapt it or skip it—this is guidance, not a rule. Set a session time goal above for a reminder, then clock out and use the separate break timer below when you’re ready. Off-clock time stays untracked unless you attribute a break to a job.
          </p>
        </div>
        <button type="button" className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Dismiss focus and break guidance" data-testid="button-dismiss-pomodoro" onClick={() => {
            try { window.localStorage.setItem(storageKey, 'true'); } catch { /* Dismissal still applies for this view. */ }
            setDismissed(true);
          }}>
          <X className="size-4" />
        </button>
      </div>
    </aside>
  );
}

function PomodoroGuidance() {
  const { user } = useUser();
  return user ? <PomodoroGuidanceForUser key={user.id} userId={user.id} /> : null;
}

function TimerPanel({
  data, onCreate, onDirtyChange, selectedTimeGoal, onTimeGoalChange, breakActive, routineId, routineWorkTargetSeconds,
}: {
  data: TrackerState; onCreate: () => void; onDirtyChange: (dirty: boolean) => void;
  selectedTimeGoal: { jobId: string; minutes: number } | null;
  onTimeGoalChange: (jobId: string, minutes: number | null) => void;
  breakActive: boolean;
  routineId: string;
  routineWorkTargetSeconds?: number;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const live = data.jobs.filter((a) => isTrackable(data.jobs, a) && a.clockInEnabled !== false);
  const active = data.activeSession;
  const now = useNow(!!active);
  const [activityId, setActivityId] = useState('');
  const [task, setTask] = useState('');
  const [beforeNotes, setBeforeNotes] = useState<SessionNote[]>([]);
  const [afterNotes, setAfterNotes] = useState<SessionNote[]>([]);
  const [switching, setSwitching] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [recentSessionId, setRecentSessionId] = useState('');
  const [location, setLocation] = useState<Place | null | undefined>(undefined);
  const [startDetailsOpen, setStartDetailsOpen] = useState(false);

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
  const sessionJobIds = new Set<string>();
  if (active) {
    const stack = [active.activityId];
    while (stack.length) {
      const id = stack.pop()!;
      if (sessionJobIds.has(id)) continue;
      sessionJobIds.add(id);
      const job = data.jobs.find((j) => j.id === id);
      if (job) stack.push(...parentsOf(job));
    }
  }
  const quantityGoals = active ? data.goals.filter((g) => g.kind === 'quantity' && !g.archivedAt &&
    g.startsOn <= data.today && sessionJobIds.has(g.jobId) &&
    data.jobs.some((j) => j.id === g.jobId && !j.archivedAt && isEligibleDate(effectiveEligibility(g, j), data.today))) : [];
  const [quantityGoalId, setQuantityGoalId] = useState('');
  const [quantityAmount, setQuantityAmount] = useState('1');
  useEffect(() => {
    if (!quantityGoals.some((g) => g.id === quantityGoalId)) setQuantityGoalId(quantityGoals[0]?.id ?? '');
  }, [quantityGoalId, quantityGoals]);

  const logQuantity = () => {
    const amount = Number(quantityAmount);
    if (!active || !quantityGoalId || !Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000) return;
    actions.createGoalEntry.mutate({ data: { goalId: quantityGoalId, amount, sessionId: active.id } }, {
      onSuccess: () => { setQuantityAmount('1'); notify.ok('Quantity logged', 'Linked to this session without adding time.'); },
      onError: (e) => notify.fail(e),
    });
  };

  const reset = () => {
    setTask(''); setBeforeNotes([]); setSwitching(false); setFormError(null); setRecentSessionId(''); setLocation(undefined); setStartDetailsOpen(false);
    if (activityId) onTimeGoalChange(activityId, null);
  };
  const reuseRecent = (session: RecentSession) => {
    setActivityId(session.activityId);
    setLocation(session.location ?? null);
    if (selectedTimeGoal?.jobId !== session.activityId) onTimeGoalChange(session.activityId, null);
    setTask(session.task ?? '');
    const copiedBeforeNotes = (session.noteEntries ?? []).filter((note) => note.phase === 'before');
    setBeforeNotes(copiedBeforeNotes.map((note) => ({ id: crypto.randomUUID(), phase: 'before' as const, text: note.text })));
    if (session.location || copiedBeforeNotes.length > 0) setStartDetailsOpen(true);
    setFormError(null);
  };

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
    if (location && (!location.name.trim() || !Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90 || !Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180)) {
      setStartDetailsOpen(true);
      return setFormError('Finish entering a valid place, or choose no location.');
    }
    const clean = cleanNotes(beforeNotes);
    const err = validateNotes(clean);
    if (err) {
      setStartDetailsOpen(true);
      return setFormError(err);
    }
    const targetSeconds = routineId
      ? routineWorkTargetSeconds
      : selectedTimeGoal?.jobId === activityId ? selectedTimeGoal.minutes * 60 : undefined;
    if (targetSeconds) primeSessionGoalAudio();
    actions.startTimer.mutate(
      { data: { activityId, task: task.trim() || undefined, notes: '', noteEntries: clean, targetSeconds, ...(location !== undefined ? { location } : {}),
        ...(routineId ? { routineId } : {}) } },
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
    if (location && (!location.name.trim() || !Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90 || !Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180)) return setFormError('Finish entering a valid place, or choose no location.');
    if (cleanNotes(afterNotes).length) return setFormError('Your after notes belong to the current session. Clock out to save them, or remove them before switching.');
    const clean = cleanNotes(beforeNotes);
    const err = validateNotes(clean);
    if (err) return setFormError(err);
    const targetSeconds = routineId
      ? routineWorkTargetSeconds
      : selectedTimeGoal?.jobId === activityId ? selectedTimeGoal.minutes * 60 : undefined;
    if (targetSeconds) primeSessionGoalAudio();
    actions.switchTimer.mutate(
      { data: { activityId, task: task.trim() || undefined, notes: '', noteEntries: clean, expectedActiveId: active.id, targetSeconds, ...(location !== undefined ? { location } : {}),
        ...(routineId ? { routineId } : {}) } },
      { onSuccess: () => { reset(); notify.ok('Switched', 'Previous session saved with its notes; new one started at the same moment.'); }, onError: (e) => setFormError(errMsg(e)) },
    );
  };

  const activeRoutine = active?.routineId ? data.routines.find((routine) => routine.id === active.routineId) : undefined;
  const activeBlockIndex = active?.routineBlockIndex;
  const nextRoutineBlockIndex = activeRoutine?.blocks?.length
    ? (activeBlockIndex != null ? activeBlockIndex + 1 : (data.routineProgress.find((p) => p.routineId === activeRoutine.id)?.nextBlockIndex ?? 0)) % activeRoutine.blocks.length
    : -1;
  const nextRoutineBlock = nextRoutineBlockIndex >= 0 ? activeRoutine?.blocks?.[nextRoutineBlockIndex] : undefined;
  const nextRoutineJob = nextRoutineBlock?.kind === 'work' ? data.jobs.find((job) => job.id === nextRoutineBlock.jobId) : undefined;
  const advanceRoutine = () => {
    if (!active || !activeRoutine || !nextRoutineBlock || dirty || saving || cleanNotes(afterNotes).length > 0) return;
    actions.advanceRoutine.mutate({ id: activeRoutine.id, data: { expectedActiveId: active.id } }, {
      onSuccess: () => notify.ok('Moved to next block', nextRoutineBlock.kind === 'work' ? nextRoutineJob?.name ?? 'Work block' : 'Break block'),
      onError: (error) => setFormError(errMsg(error)),
    });
  };

  const color = current?.color ?? '#2F6B73';
  const selectedJob = data.jobs.find((job) => job.id === activityId);
  const startDetailsSummary = [
    routineId && routineWorkTargetSeconds ? `Routine · ${fmtDur(routineWorkTargetSeconds)}` : null,
    selectedTimeGoal?.jobId === activityId ? formatTimeGoal(selectedTimeGoal.minutes) : null,
    location === null ? 'No place' : location?.name ?? (location === undefined && selectedJob?.defaultLocation ? 'Job default' : null),
    beforeNotes.length ? `${beforeNotes.length} before note${beforeNotes.length === 1 ? '' : 's'}` : null,
  ].filter((item): item is string => !!item).join(' · ') || 'Goal, place, and before notes';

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
          {activeRoutine?.blocks?.length ? <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/15 bg-primary/5 p-3" data-testid="panel-active-routine-block">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wide text-primary">{activeRoutine.name} · next block</p>
              {nextRoutineBlock
                ? <p className="mt-0.5 text-sm">{nextRoutineBlock.kind === 'work' ? nextRoutineJob?.name ?? 'Work' : 'Break'} <span className="font-mono text-xs text-muted-foreground">· {fmtDur(nextRoutineBlock.targetSeconds)}</span></p>
                : <p className="mt-0.5 text-xs text-muted-foreground">This is the final block in the sequence.</p>}
            </div>
            {nextRoutineBlock && <Button type="button" size="sm" onClick={advanceRoutine}
              disabled={actions.advanceRoutine.isPending || dirty || saving || cleanNotes(afterNotes).length > 0}
              data-testid="button-next-routine-block">
              <ArrowRight /> {actions.advanceRoutine.isPending ? 'Advancing…' : 'Next block'}
            </Button>}
            {(dirty || saving || cleanNotes(afterNotes).length > 0) && <p className="w-full text-[11px] text-muted-foreground" role="status">
              Save or discard during-note edits and remove unsaved after notes before moving on. Nothing will be sent or discarded for you.
            </p>}
          </div> : null}
          {active.targetSeconds && <SessionGoalProgress start={active.start} targetSeconds={active.targetSeconds} now={now} />}
          <div className="mt-4"><NotesView notes={allSaved} phases={['before', 'legacy']} compact testId="text-active-saved-notes" /></div>
          {quantityGoals.length > 0 && (
            <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-input/70 bg-card/60 p-3" data-testid="panel-session-quantity">
              <div className="min-w-48 flex-1">
                <label className="mb-1 block text-[11px] text-muted-foreground">Count toward a habit</label>
                <Select value={quantityGoalId} onValueChange={setQuantityGoalId}>
                  <SelectTrigger data-testid="select-session-quantity-goal"><SelectValue placeholder="Choose a quantity goal" /></SelectTrigger>
                  <SelectContent>{quantityGoals.map((g) => <SelectItem key={g.id} value={g.id}>{g.name} · {data.jobs.find((j) => j.id === g.jobId)?.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="w-24">
                <label htmlFor="session-quantity-amount" className="mb-1 block text-[11px] text-muted-foreground">Amount</label>
                <Input id="session-quantity-amount" type="number" inputMode="numeric" min={1} max={1_000_000} step={1} value={quantityAmount} onChange={(e) => setQuantityAmount(e.target.value)} data-testid="input-session-quantity-amount" />
              </div>
              <Button type="button" variant="outline" onClick={logQuantity} disabled={!quantityGoalId || actions.createGoalEntry.isPending} data-testid="button-log-session-quantity">
                {actions.createGoalEntry.isPending ? 'Saving…' : `Log ${quantityGoals.find((g) => g.id === quantityGoalId)?.quantityUnit ?? 'amount'}`}
              </Button>
              <p className="w-full text-[11px] text-muted-foreground">This records an achievement; the running session remains the only time record.</p>
            </div>
          )}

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
              <p className="text-xs text-muted-foreground">Clock out when you’re done. Time off the clock stays untracked; you can start a separate break timer below.</p>
            </div>
          ) : (
            <div className="mt-5 space-y-3 rounded-xl border border-dashed border-input bg-muted/40 p-4">
              <p className="text-sm">Switch ends this session with its notes as saved, and starts the next at the same server moment, so nothing overlaps.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><RecentSessionSelect data={data} excludeActivityId={active.activityId} value={recentSessionId} onChange={setRecentSessionId} onSelect={reuseRecent} /></div>
                <JobSelect jobs={data.jobs} exclude={active.activityId} value={activityId} onChange={(id) => {
                  setActivityId(id); setRecentSessionId('');
                   setLocation(undefined);
                  if (selectedTimeGoal?.jobId !== id) onTimeGoalChange(id, null);
                }} clockInOnly testId="select-switch-job" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Session label (optional)" maxLength={500} data-testid="input-switch-task" />
              </div>
              {routineId ? (
                <p className="rounded-xl border border-primary/15 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                  The selected routine will set this work block’s {fmtDur(routineWorkTargetSeconds ?? 0)} target.
                </p>
              ) : <SessionGoalPicker job={data.jobs.find((job) => job.id === activityId)} presets={data.sessionGoalPresets?.[activityId] ?? []}
                weekStartsOn={data.weekStartsOn ?? 0} selectedMinutes={selectedTimeGoal?.jobId === activityId ? selectedTimeGoal.minutes : null}
                onChange={(minutes) => onTimeGoalChange(activityId, minutes)} disabled={busy} testIdPrefix="switch" />}
              <PlaceEditor value={location} onChange={setLocation} allowInherit inheritedName="job default" idBase="clock-in-location" disabled={busy} />
              <NoteListEditor notes={beforeNotes} onChange={setBeforeNotes} phases={['before']} addable={['before']} idBase="switch-before" disabled={busy} />
              <FormError message={formError} />
              <div className="flex gap-2">
                 <Button onClick={doSwitch} disabled={!activityId || busy || breakActive} data-testid="button-confirm-switch">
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
          {breakActive && <p className="mt-2 rounded-lg bg-chart-3/10 px-3 py-2 text-xs text-muted-foreground" role="status" data-testid="text-work-paused-for-break">Your break is running separately. Stop it before starting a work session.</p>}
          {live.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-input bg-muted/40 p-5">
              <p className="font-display text-lg">Nothing to clock into yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Tortes starts empty on purpose. Name the first thing you spend time on, a class, a project, a habit, and the clock is ready.</p>
              <Button className="mt-4" onClick={onCreate} data-testid="button-create-first-job-timer"><Plus /> Create your first job</Button>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><RecentSessionSelect data={data} value={recentSessionId} onChange={setRecentSessionId} onSelect={reuseRecent} /></div>
                <JobSelect jobs={data.jobs} value={activityId} onChange={(id) => {
                  setActivityId(id); setRecentSessionId('');
                  setLocation(undefined);
                  if (selectedTimeGoal?.jobId !== id) onTimeGoalChange(id, null);
                }} clockInOnly testId="select-start-job" />
                <Input value={task} onChange={(e) => setTask(e.target.value)} placeholder="Session label (optional)" maxLength={500} data-testid="input-start-task" />
              </div>
              <FormError message={formError} />
              <Button size="lg" className="w-full sm:w-auto" onClick={start} disabled={!activityId || busy || breakActive} data-testid="button-clock-in">
                <Play className="fill-current" /> Clock in
              </Button>
              <Button type="button" variant="outline" className="h-auto min-h-11 w-full justify-between whitespace-normal py-2.5 text-left"
                aria-expanded={startDetailsOpen} aria-controls="panel-start-session-details"
                onClick={() => setStartDetailsOpen((open) => !open)} data-testid="button-toggle-session-details">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">Session details (optional)</span>
                  <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">{startDetailsSummary}</span>
                </span>
                <ChevronDown className={cn('ml-3 size-4 shrink-0 transition-transform', startDetailsOpen && 'rotate-180')} aria-hidden="true" />
              </Button>
              <div id="panel-start-session-details" hidden={!startDetailsOpen} className="space-y-3" data-testid="panel-start-session-details">
                {routineId ? (
                  <p className="rounded-xl border border-primary/15 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                    The selected routine will set this work block’s {fmtDur(routineWorkTargetSeconds ?? 0)} target.
                  </p>
                ) : <SessionGoalPicker job={selectedJob} presets={data.sessionGoalPresets?.[activityId] ?? []}
                  weekStartsOn={data.weekStartsOn ?? 0} selectedMinutes={selectedTimeGoal?.jobId === activityId ? selectedTimeGoal.minutes : null}
                  onChange={(minutes) => onTimeGoalChange(activityId, minutes)} disabled={busy} testIdPrefix="start" />}
                <PlaceEditor value={location} onChange={setLocation} allowInherit inheritedName="job default" idBase="clock-in-location" disabled={busy} />
                <NoteListEditor notes={beforeNotes} onChange={setBeforeNotes} phases={['before']} addable={['before']} idBase="start-before" disabled={busy} />
                <p className="text-xs text-muted-foreground">During notes can be added once the timer is running; after notes when you clock out.</p>
              </div>
            </div>
          )}
        </div>
      )}
      <PomodoroGuidance />
    </Panel>
  );
}

function CheckRow({ data, goalId, job, name }: { data: TrackerState; goalId: string; job: Job; name: string }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const legacy = data.checkins.find((c) => c.goalId === goalId && c.date === data.today && c.completed);
  const entry = data.goalEntries.find((e) => e.goalId === goalId && dayInTimezone(e.occurredAt, data.timezone) === data.today);
  const done = !!legacy || !!entry;
  const goal = data.goals.find((g) => g.id === goalId);
  const scheduledToday = goal ? isEligibleDate(effectiveEligibility(goal, job), data.today) : true;
  const toggle = () => {
    const handlers = { onSuccess: () => notify.ok(done ? 'Unchecked' : 'Checked off', name), onError: (e: unknown) => notify.fail(e) };
    if (legacy) actions.setCheckin.mutate({ data: { goalId, date: data.today, completed: false } }, handlers);
    else if (entry) actions.deleteGoalEntry.mutate({ id: entry.id }, handlers);
    else actions.createGoalEntry.mutate({ data: { goalId, amount: 1 } }, handlers);
  };
  const pending = actions.setCheckin.isPending || actions.createGoalEntry.isPending || actions.deleteGoalEntry.isPending;
  return (
    <li className="flex items-center gap-3">
      <button type="button" onClick={toggle} disabled={pending || (!scheduledToday && !done)} aria-pressed={done} aria-label={`${done ? 'Uncheck' : scheduledToday ? 'Check off' : 'Not scheduled today'} ${name}`}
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

function QuantityRow({ data, goal, job }: { data: TrackerState; goal: Goal; job: Job }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [amount, setAmount] = useState('1');
  const current = data.jobReports.find((r) => r.jobId === job.id)?.goals.find((r) => r.goalId === goal.id)?.current;
  const submit = () => {
    const value = Number(amount);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1_000_000) {
      notify.fail('Enter a whole amount from 1 to 1,000,000.');
      return;
    }
    actions.createGoalEntry.mutate({ data: { goalId: goal.id, amount: value } }, {
      onSuccess: () => { setAmount('1'); notify.ok('Quantity logged', goal.name); },
      onError: (e) => notify.fail(e),
    });
  };
  return (
    <li className="rounded-xl border border-input/70 bg-card/60 p-3" data-testid={`quantity-today-${goal.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/jobs/${job.id}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-primary">{goal.name} · {job.name}</Link>
        {current && <StatusPill status={current.status} />}
        <span className="font-mono text-xs text-muted-foreground">{current?.quantity ?? 0}/{goal.quantityTarget} {goal.quantityUnit}</span>
      </div>
      <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label htmlFor={`quantity-amount-${goal.id}`} className="text-xs text-muted-foreground">Add</label>
        <Input id={`quantity-amount-${goal.id}`} className="w-24" type="number" min={1} max={1_000_000} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid={`input-quantity-today-${goal.id}`} />
        <Button type="submit" size="sm" variant="outline" disabled={actions.createGoalEntry.isPending} data-testid={`button-quantity-today-${goal.id}`}>
          {actions.createGoalEntry.isPending ? 'Saving…' : `Log ${goal.quantityUnit}`}
        </Button>
      </form>
    </li>
  );
}

export default function TodayPage() {
  usePageMeta('Today', 'Clock in, see today’s jobs and goals, and glance at your current week in Tortes.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const [createOpen, setCreateOpen] = useState(false);
  const [duringDirty, setDuringDirty] = useState(false);
  const [selectedTimeGoal, setSelectedTimeGoal] = useState<{ jobId: string; minutes: number } | null>(null);
  const [selectedRoutineId, setSelectedRoutineId] = useState('');
  const data = q.data;

  const reports = useMemo(() => new Map((data?.jobReports ?? []).map((r) => [r.jobId, r])), [data]);
  useEffect(() => {
    const activeRoutineId = data?.activeSession?.routineId ?? data?.activeBreak?.routineId;
    if (activeRoutineId) setSelectedRoutineId(activeRoutineId);
  }, [data?.activeSession?.routineId, data?.activeBreak?.routineId]);
  useEffect(() => {
    if (data && selectedRoutineId && !data.routines.some((routine) => routine.id === selectedRoutineId)) {
      setSelectedRoutineId('');
    }
  }, [data?.routines, selectedRoutineId]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const rows = jobTree(data.jobs);
  const jobsById = new Map(data.jobs.map((j) => [j.id, j]));
  const active = data.activeSession;
  const checks = data.goals.filter((g) => g.kind === 'checkbox' && !g.archivedAt && g.startsOn <= data.today && jobsById.get(g.jobId) && !jobsById.get(g.jobId)?.archivedAt);
  const quantityGoals = data.goals.filter((g) => g.kind === 'quantity' && !g.archivedAt && g.startsOn <= data.today &&
    jobsById.get(g.jobId) && !jobsById.get(g.jobId)?.archivedAt &&
    isEligibleDate(effectiveEligibility(g, jobsById.get(g.jobId)!), data.today));
  const durationGoals = data.goals.filter((g) => g.kind === 'duration' && !g.archivedAt && g.startsOn <= data.today && !jobsById.get(g.jobId)?.archivedAt);
  const maxDay = Math.max(1, ...data.dayTotals.map((d) => d.focusedSeconds + d.obligationSeconds));
  const weekFocused = data.dayTotals.reduce((s, d) => s + d.focusedSeconds, 0);
  const weekObl = data.dayTotals.reduce((s, d) => s + d.obligationSeconds, 0);

  const quick = (a: Job) => {
    if (active?.activityId === a.id) return;
    if (data.activeBreak) { notify.fail('Stop your break before starting work.', 'Break is still running'); return; }
    if (duringDirty) { notify.fail('Use the timer controls to include your draft notes and label, or clear them before using a quick action.', 'Unsaved session details'); return; }
    const routine = data.routines.find((r) => r.id === selectedRoutineId);
    if (routine?.blocks?.length) {
      const index = data.routineProgress.find((progress) => progress.routineId === routine.id)?.nextBlockIndex ?? 0;
      const block = routine.blocks[index];
      if (!block || block.kind !== 'work' || block.jobId !== a.id) {
        notify.fail(block?.kind === 'break' ? 'The next routine block is a break. Start it from the routine panel.' : 'Start the routine’s next block to keep its job and order intact.', 'Use the next routine block');
        return;
      }
      notify.fail('Use the routine panel to start its next work block in order.', 'Routine block ready');
      return;
    }
    const targetSeconds = routine
      ? routine.workTargetSeconds
      : selectedTimeGoal?.jobId === a.id ? selectedTimeGoal.minutes * 60 : undefined;
    if (targetSeconds) primeSessionGoalAudio();
    const handlers = {
      onError: (e: unknown) => notify.fail(e),
      onSuccess: () => { setSelectedTimeGoal(null); notify.ok(active ? `Switched to ${a.name}` : `Clocked in to ${a.name}`); },
    };
    if (active) actions.switchTimer.mutate({ data: { activityId: a.id, expectedActiveId: active.id, targetSeconds, ...(routine ? { routineId: routine.id } : {}) } }, handlers);
    else actions.startTimer.mutate({ data: { activityId: a.id, targetSeconds, ...(routine ? { routineId: routine.id } : {}) } }, handlers);
  };
  const quickBusy = actions.startTimer.isPending || actions.switchTimer.isPending;
  const selectedRoutine = data.routines.find((routine) => routine.id === selectedRoutineId);
  const legacyRoutineId = selectedRoutine && !selectedRoutine.blocks?.length ? selectedRoutine.id : '';
  const legacyWorkTargetSeconds = selectedRoutine && !selectedRoutine.blocks?.length ? selectedRoutine.workTargetSeconds : undefined;

  return (
    <div>
      <PageHeader eyebrow={fmtDay(data.today, { weekday: 'long', month: 'long', day: 'numeric' })} title="Today">
        {rows.length > 0 && <Button variant="outline" onClick={() => setCreateOpen(true)} data-testid="button-new-job-today"><Plus /> New job</Button>}
      </PageHeader>
      <HistoryOffer className="mb-5" />
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-5" data-selected-routine-id={selectedRoutineId} data-selected-routine-work-target={data.routines.find((r) => r.id === selectedRoutineId)?.workTargetSeconds ?? ''}>
          <TimerPanel data={data} onCreate={() => setCreateOpen(true)} onDirtyChange={setDuringDirty} breakActive={!!data.activeBreak}
          routineId={legacyRoutineId}
          routineWorkTargetSeconds={legacyWorkTargetSeconds}
          selectedTimeGoal={selectedTimeGoal} onTimeGoalChange={(jobId, minutes) => {
            setSelectedTimeGoal(minutes === null ? null : { jobId, minutes });
          }} />
        <RoutineSelector data={data} value={selectedRoutineId} onChange={(id) => { setSelectedRoutineId(id); setSelectedTimeGoal(null); }} />
        <BreakTimer data={data} routineId={legacyRoutineId} />
        </div>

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
                    a.clockInEnabled === false ? <span className="w-14 shrink-0 pr-2 text-right text-[11px] text-muted-foreground">clock off</span> :
                    <button type="button" onClick={() => quick(a)} disabled={quickBusy || isActive || !!data.activeBreak || !!selectedRoutine?.blocks?.length}
                      title={selectedRoutine?.blocks?.length ? 'Use the routine panel to start the next ordered block' : undefined} data-testid={`button-quick-${a.id}`}
                      className="mr-1 inline-flex h-8 min-w-[3.75rem] shrink-0 items-center justify-center gap-1 rounded-lg border border-primary/20 bg-primary/5 px-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:border-transparent disabled:bg-transparent disabled:text-muted-foreground">
                      {isActive ? 'running' : <>{active ? <ArrowRightLeft className="size-3" /> : <Play className="size-3 fill-current" />}{active ? 'switch' : 'start'}</>}
                    </button>}
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Parent totals include sub-jobs. A running timer is folded in at each refresh.</p>}
        </Panel>

        <Panel title="Count habits" className="rise-2">
          {quantityGoals.length === 0 ? (
            <p className="text-sm text-muted-foreground">Quantity goals appear here when scheduled today. Add a goal such as five problems per day from a job.</p>
          ) : (
            <ul className="space-y-3">{quantityGoals.map((goal) => <QuantityRow key={goal.id} data={data} goal={goal} job={jobsById.get(goal.jobId)!} />)}</ul>
          )}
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
