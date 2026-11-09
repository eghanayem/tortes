import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'wouter';
import { Archive, ArchiveRestore, ArrowRightLeft, Check, ChevronLeft, ChevronRight, CornerDownRight, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import type { Goal, GoalEntry, GoalReport, Job, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dot, Empty, ErrorPage, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { primeSessionGoalAudio, SessionGoalPicker } from '@/components/steady/session-goal';
import { AllocationNotes, AllocationTable } from '@/components/steady/allocation';
import { GoalDialog, JobDialog, StatusPill } from '@/components/steady/job-bits';
import { GoalEntryDialog } from '@/components/steady/goal-entry-dialog';
import { JobRoutineEditor } from '@/components/steady/job-routine-editor';
import { DaysChart, GoalHistoryChart, QuantityHistoryChart } from '@/components/steady/charts';
import {
  addDays, ancestry, childrenOf, dayInTimezone, describeGoal, descendantIds, effectiveEligibility, fmtDay, fmtDur, fmtPeriod, fmtPoints, fmtRate, goalWindowNoun, isEligibleDate, isEvaluative,
  isTrackable, jobTree, parentsOf, useNotify, usePageMeta, useSteadyActions, useTracker, zonedToIso,
} from '@/lib/steady';
import { cn } from '@/lib/utils';

function GoalCard({ goal, report, job, data, onEdit }: { goal: Goal; report?: GoalReport; job: Job; data: TrackerState; onEdit: () => void }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [pastDate, setPastDate] = useState(addDays(data.today, -1));
  const [historyOffset, setHistoryOffset] = useState(0);
  const [checkboxOffset, setCheckboxOffset] = useState(0);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [entryOpen, setEntryOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<GoalEntry | null>(null);
  const [entryToDelete, setEntryToDelete] = useState<GoalEntry | null>(null);
  const cur = report?.current;
  const archived = !!goal.archivedAt;
  const evaluative = isEvaluative(goal);
  const started = goal.startsOn <= data.today;
  const checked = (date: string) => data.checkins.some((c) => c.goalId === goal.id && c.date === date && c.completed) ||
    data.goalEntries.some((entry) => entry.goalId === goal.id && dayInTimezone(entry.occurredAt, data.timezone) === date);
  const todayChecked = checked(data.today);
  const eligibility = effectiveEligibility(goal, job);
  const eligibleToday = isEligibleDate(eligibility, data.today);

  const setCheck = (date: string, completed: boolean) => {
    if (date > data.today) { notify.fail('Check-ins can’t be in the future.', 'Pick another date'); return; }
    if (completed && date < goal.startsOn) { notify.fail(`This goal starts ${fmtDay(goal.startsOn)}.`, 'Before the goal began'); return; }
    if (completed && !isEligibleDate(eligibility, date)) { notify.fail('This date is excluded from the goal; it is not counted as missed.', 'Not scheduled'); return; }
    const legacy = data.checkins.find((c) => c.goalId === goal.id && c.date === date && c.completed);
    const entry = data.goalEntries.find((e) => e.goalId === goal.id && dayInTimezone(e.occurredAt, data.timezone) === date);
    const handlers = { onSuccess: () => notify.ok(completed ? 'Checked off' : 'Check-in cleared', fmtDay(date)), onError: (e: unknown) => notify.fail(e) };
    if (completed) {
      const occurredAt = date === data.today ? new Date().toISOString() : zonedToIso(date, '12:00', data.timezone);
      if (!occurredAt) { notify.fail('Could not determine the time for that date.'); return; }
      actions.createGoalEntry.mutate({ data: { goalId: goal.id, amount: 1, occurredAt } }, handlers);
    } else if (legacy) actions.setCheckin.mutate({ data: { goalId: goal.id, date, completed: false } }, handlers);
    else if (entry) actions.deleteGoalEntry.mutate({ id: entry.id }, handlers);
  };
  const patch = (data: { selected?: boolean; archived?: boolean }, msg: string) =>
    actions.updateGoal.mutate({ id: goal.id, data }, { onSuccess: () => notify.ok(msg), onError: (e) => notify.fail(e) });
  const permanentlyDelete = () => actions.deleteGoal.mutate({ id: goal.id }, {
    onSuccess: () => { notify.ok('Goal deleted', 'Its check-ins and goal history were removed. Work sessions stay recorded.'); setDeleteConfirm(false); },
    onError: (e) => notify.fail(e, 'Could not delete goal'),
  });

  const targets = goal.targets ?? [];
  const maxT = targets.find((t) => t.role === 'maximum');
  const minT = targets.find((t) => t.role === 'minimum');
  const scaleMin = Math.max(1, (cur?.seconds ?? 0) / 60, ...targets.map((t) => t.minutes)) * 1.1;
  const histLimit = goal.period === 'day' ? 30 : goal.period === 'week' ? 16 : 12;
  const history = report?.history ?? [];
  const entries = data.goalEntries.filter((e) => e.goalId === goal.id)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const entryBusy = actions.createGoalEntry.isPending || actions.updateGoalEntry.isPending || actions.deleteGoalEntry.isPending;
  const histEnd = Math.max(0, history.length - historyOffset * histLimit);
  const histStart = Math.max(0, histEnd - histLimit);
  const hist = history.slice(histStart, histEnd);
  const checkboxEnd = addDays(data.today, -checkboxOffset * 28);
  const recentDays = Array.from({ length: 28 }, (_, i) => addDays(checkboxEnd, i - 27));

  return (
    <li className={cn('rounded-2xl border border-card-border bg-card/60 p-4 md:p-5', archived && 'opacity-70')} data-testid={`card-goal-${goal.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium" data-testid={`text-goal-name-${goal.id}`}>{goal.name}</p>
          <p className="text-xs text-muted-foreground">
            {describeGoal(goal)}
            {' · since '}{fmtDay(goal.startsOn, { month: 'short', day: 'numeric', year: 'numeric' })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {cur && <StatusPill status={cur.status} testId={`status-goal-${goal.id}`} />}
          {!archived && <Button size="icon" variant="ghost" onClick={onEdit} aria-label="Edit goal" data-testid={`button-edit-goal-${goal.id}`}><Pencil /></Button>}
          <Button size="icon" variant="ghost" onClick={() => patch({ archived: !archived }, archived ? 'Goal restored' : 'Goal archived; its history stays')} disabled={actions.updateGoal.isPending}
            aria-label={archived ? 'Restore goal' : 'Archive goal'} data-testid={`button-archive-goal-${goal.id}`}>{archived ? <ArchiveRestore /> : <Archive />}</Button>
          {archived && <Button size="icon" variant="ghost" onClick={() => setDeleteConfirm(true)} disabled={actions.deleteGoal.isPending}
            aria-label="Permanently delete archived goal" data-testid={`button-delete-goal-${goal.id}`}><Trash2 /></Button>}
        </div>
      </div>

      {cur && (
        <p className="mt-3 text-xs text-muted-foreground" data-testid={`text-goal-period-${goal.id}`}>
          This {goalWindowNoun(goal)}: <span className="text-foreground">{fmtPeriod(cur.periodStart, cur.periodEnd, goal.period)}</span>
          {goal.kind === 'duration' && <> · <span className="font-mono text-foreground">{fmtDur(cur.seconds)}</span> focused</>}
          {goal.kind === 'checkbox' && cur.requiredDays != null && <> · <span className="font-mono text-foreground" data-testid={`text-goal-days-${goal.id}`}>{cur.completedDays ?? 0} of {cur.requiredDays}</span> days</>}
          {goal.kind === 'quantity' && <> · <span className="font-mono text-foreground" data-testid={`text-goal-quantity-${goal.id}`}>{cur.quantity ?? 0} of {cur.quantityTarget ?? goal.quantityTarget} {cur.quantityUnit ?? goal.quantityUnit}</span></>}
          {cur.reachedAt && <> · reached {new Date(cur.reachedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</>}
        </p>
      )}

      {goal.kind === 'duration' && cur && (
        <div className="relative mt-2 h-3 rounded-full bg-muted">
          {minT && maxT && <div className="absolute inset-y-0 rounded-full opacity-25" style={{ left: `${(minT.minutes / scaleMin) * 100}%`, width: `${((maxT.minutes - minT.minutes) / scaleMin) * 100}%`, backgroundColor: job.color }} />}
          <div className="grow-x absolute inset-y-0 left-0 w-full rounded-full" style={{ transform: `scaleX(${Math.min(1, cur.seconds / 60 / scaleMin)})`, backgroundColor: job.color }} />
          {targets.map((t, i) => (
            <span key={i} className={cn('absolute -inset-y-1 w-0.5 rounded', t.role === 'maximum' ? 'bg-chart-2' : t.role === 'minimum' ? 'bg-primary' : 'bg-muted-foreground/50')} style={{ left: `${(t.minutes / scaleMin) * 100}%` }} title={`${t.role} ${t.minutes} min`} />
          ))}
        </div>
      )}
      {cur?.status === 'above-limit' && <p className="mt-2 text-xs text-accent-foreground">Past the ceiling you set. If something else is waiting, this might be a good moment to switch.</p>}
      {cur?.status === 'pending' && maxT && !minT && <p className="mt-2 text-xs text-muted-foreground">Under the ceiling so far; a maximum is judged when the {goalWindowNoun(goal)} closes.</p>}
      {!evaluative && <p className="mt-2 text-xs text-muted-foreground">Reference only: shown for comparison, never scored or counted toward status.</p>}

      {!archived && (
        <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={goal.selected} onCheckedChange={(v) => patch({ selected: v }, v ? 'Goal now counts toward status' : 'Goal no longer counts toward status')} disabled={actions.updateGoal.isPending || !evaluative} data-testid={`switch-select-goal-${goal.id}`} />
          {evaluative ? (goal.selected ? `Required for ${job.name}’s status` : `Not counted toward ${job.name}’s status`) : 'Reference goals can’t count toward status'}
        </label>
      )}

      {goal.kind === 'checkbox' && (
        <div className="mt-4 space-y-3">
          {!archived && (
            <Button variant={todayChecked ? 'default' : 'outline'} onClick={() => setCheck(data.today, !todayChecked)} disabled={!started || (!eligibleToday && !todayChecked) || entryBusy || actions.setCheckin.isPending} data-testid={`button-check-today-${goal.id}`}>
              <Check /> {todayChecked ? 'Done today' : !started ? `Starts ${fmtDay(goal.startsOn)}` : eligibleToday ? 'Check off today' : 'Not scheduled today'}
            </Button>
          )}
          {!archived && !eligibleToday && <p className="text-xs text-muted-foreground" data-testid={`text-goal-excluded-today-${goal.id}`}>Today is outside this goal’s schedule. It is not counted as a missed day.</p>}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[11px] text-muted-foreground">{fmtDay(recentDays[0])} – {fmtDay(checkboxEnd)}</p>
              <div className="flex gap-1">
                <Button size="icon" variant="ghost" className="size-7" aria-label="Earlier checkbox history" disabled={recentDays[0] <= goal.startsOn}
                  onClick={() => setCheckboxOffset((n) => n + 1)}><ChevronLeft /></Button>
                <Button size="icon" variant="ghost" className="size-7" aria-label="Later checkbox history" disabled={checkboxOffset === 0}
                  onClick={() => setCheckboxOffset((n) => Math.max(0, n - 1))}><ChevronRight /></Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {recentDays.map((d) => {
                const before = d < goal.startsOn;
                const on = checked(d);
                const eligible = isEligibleDate(eligibility, d);
                return (
                  <button key={d} type="button" onClick={() => setCheck(d, !on)}
                    title={`${fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' })}: ${before ? 'before start' : !eligible ? on ? 'saved before schedule change; click to clear' : 'excluded from this goal' : on ? 'done' : 'not checked'}`}
                    disabled={(before && !on) || archived || (!eligible && !on) || entryBusy || actions.setCheckin.isPending}
                    className={cn('size-5 rounded-md border transition-transform hover:scale-110 disabled:hover:scale-100', before ? 'border-dashed border-input/60 bg-transparent' : !eligible && !on ? 'border-dashed border-input/50 bg-muted/20' : on ? 'border-transparent' : 'border-input bg-muted/60', d === data.today && 'ring-1 ring-ring ring-offset-1 ring-offset-card')}
                    style={on ? { backgroundColor: job.color } : undefined} data-testid={`button-checkin-${goal.id}-${d}`} aria-label={`Toggle ${d}`} />
                );
              })}
            </div>
          </div>
          {!archived && (
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label htmlFor={`past-${goal.id}`} className="mb-1 block text-[11px] text-muted-foreground">Any past date</label>
                <Input id={`past-${goal.id}`} type="date" className="w-44" value={pastDate} max={data.today} onChange={(e) => setPastDate(e.target.value)} data-testid={`input-past-date-${goal.id}`} />
              </div>
              <Button variant="outline" size="sm" disabled={!pastDate || checked(pastDate) || pastDate < goal.startsOn || !isEligibleDate(eligibility, pastDate) || entryBusy || actions.setCheckin.isPending} onClick={() => setCheck(pastDate, true)} data-testid={`button-past-done-${goal.id}`}>Mark done</Button>
              <Button variant="ghost" size="sm" disabled={!pastDate || (!checked(pastDate) && (pastDate < goal.startsOn || !isEligibleDate(eligibility, pastDate))) || entryBusy || actions.setCheckin.isPending} onClick={() => setCheck(pastDate, false)} data-testid={`button-past-clear-${goal.id}`}>Clear</Button>
              {pastDate && <span className="pb-2 text-xs text-muted-foreground">{checked(pastDate) ? 'currently done' : 'currently not checked'}</span>}
            </div>
          )}
        </div>
      )}

      {goal.kind === 'duration' && history.length > 0 && (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              {histStart + 1}–{histEnd} of {history.length} {goalWindowNoun(goal)}{history.length === 1 ? '' : 's'}{goal.recurrence && history.length >= 5000 ? ' (latest 5,000 shown)' : ''}
            </p>
            <div className="flex gap-1">
              <Button size="icon" variant="ghost" className="size-7" aria-label="Earlier goal history" disabled={histStart === 0}
                onClick={() => setHistoryOffset((n) => n + 1)}><ChevronLeft /></Button>
              <Button size="icon" variant="ghost" className="size-7" aria-label="Later goal history" disabled={historyOffset === 0}
                onClick={() => setHistoryOffset((n) => Math.max(0, n - 1))}><ChevronRight /></Button>
            </div>
          </div>
          <GoalHistoryChart history={hist} targets={targets} period={goal.period} color={job.color} />
          <p className="mt-5 text-[11px] text-muted-foreground">Target lines show current settings. Historical status uses the targets that applied in each period.</p>
        </div>
      )}
      {goal.kind === 'checkbox' && goal.daysRequired != null && history.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-[11px] text-muted-foreground">Recent {goalWindowNoun(goal)}s{goal.recurrence && history.length >= 5000 ? ', latest 5,000 kept' : ''}</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto pr-1 text-xs" data-testid={`list-frequency-history-${goal.id}`}>
            {[...history].reverse().slice(0, 24).map((h, i) => (
              <li key={`${h.periodStart}-${i}`} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{fmtPeriod(h.periodStart, h.periodEnd, goal.period)}</span>
                <span className="flex items-center gap-2"><span className="font-mono">{h.completedDays ?? 0}/{h.requiredDays ?? goal.daysRequired}</span><StatusPill status={h.status} className="px-2 py-0 text-[10px]" /></span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {goal.kind === 'quantity' && history.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-[11px] text-muted-foreground">Quantity per {goalWindowNoun(goal)}</p>
          <QuantityHistoryChart history={hist} unit={cur?.quantityUnit ?? goal.quantityUnit ?? 'items'} target={cur?.quantityTarget ?? goal.quantityTarget ?? 1} color={job.color} period={goal.period} />
        </div>
      )}
      {(goal.kind === 'quantity' || goal.kind === 'checkbox') && (
        <div className="mt-4 space-y-2" data-testid={`panel-entry-history-${goal.id}`}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium">Completion history</p>
            {!archived && <Button size="sm" variant="outline" onClick={() => { setEditingEntry(null); setEntryOpen(true); }} disabled={entryBusy} data-testid={`button-log-entry-${goal.id}`}>Log completion</Button>}
          </div>
          {entries.length === 0 ? <p className="text-xs text-muted-foreground">No editable completion entries yet. Older checkbox history remains in the calendar above.</p> : (
            <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {entries.slice(0, 24).map((entry) => {
                const session = entry.sessionId ? [...data.sessions, ...(data.activeSession ? [data.activeSession] : [])].find((s) => s.id === entry.sessionId) : undefined;
                return (
                  <li key={entry.id} className="flex items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs" data-testid={`row-goal-entry-${entry.id}`}>
                    <span className="min-w-0 flex-1 truncate">
                      {new Date(entry.occurredAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      {goal.kind === 'quantity' && <> · {entry.amount} {goal.quantityUnit}</>}
                      {session && <span className="text-muted-foreground"> · timed</span>}
                    </span>
                    {!archived && <>
                      <Button size="sm" variant="ghost" onClick={() => { setEditingEntry(entry); setEntryOpen(true); }} disabled={entryBusy} data-testid={`button-edit-entry-${entry.id}`}>Edit</Button>
                      <Button size="icon" variant="ghost" className="size-7" aria-label="Delete completion" onClick={() => setEntryToDelete(entry)} disabled={entryBusy} data-testid={`button-delete-entry-${entry.id}`}><Trash2 /></Button>
                    </>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {(goal.kind === 'quantity' || goal.kind === 'checkbox') && !archived && (
        <GoalEntryDialog open={entryOpen} onOpenChange={setEntryOpen} goal={goal} job={job} data={data} entry={editingEntry} />
      )}
      <AlertDialog open={!!entryToDelete} onOpenChange={(open) => { if (!open) setEntryToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this completion?</AlertDialogTitle>
            <AlertDialogDescription>
              {entryToDelete?.ownsSession
                ? 'This completion owns a timed session. Deleting it also removes that time and its calendar event.'
                : 'This removes only the completion. Any linked session and its tracked time stay recorded.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep completion</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => {
              e.preventDefault();
              if (!entryToDelete) return;
              actions.deleteGoalEntry.mutate({ id: entryToDelete.id }, {
                onSuccess: () => { notify.ok('Completion deleted'); setEntryToDelete(null); },
                onError: (error) => notify.fail(error),
              });
            }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {actions.deleteGoalEntry.isPending ? 'Deleting…' : 'Delete completion'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {report && evaluative && (
        <p className="mt-3 text-xs text-muted-foreground">
          {report.eligiblePeriods > 0
            ? <>Met <span className="font-mono text-foreground">{report.completedPeriods}</span> of <span className="font-mono text-foreground">{report.eligiblePeriods}</span> closed {goalWindowNoun(goal)}s · {fmtRate(report.consistencyRate)}</>
            : `No closed ${goalWindowNoun(goal)}s yet. The current one isn’t scored until it ends.`}
        </p>
      )}
      {report && evaluative && (
        <div className="mt-3 rounded-xl bg-muted/40 p-3" data-testid={`panel-streaks-${goal.id}`}>
          <p className="text-xs font-medium">Streaks · {goalWindowNoun(goal)} periods</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Current successful streak: <span className="font-mono text-foreground">{report.streaks.currentSuccessful}</span>
            {' · '}best: <span className="font-mono text-foreground">{report.streaks.bestSuccessful}</span>
            {' · '}successful runs: <span className="font-mono text-foreground">{report.streaks.successfulRunCount}</span>
            {' · '}shortest successful: <span className="font-mono text-foreground">{report.streaks.shortestSuccessful ?? '—'}</span>
            {' · '}longest missed/over-limit run: <span className="font-mono text-foreground">{report.streaks.longestMissed}</span>
          </p>
          {report.streaks.periodPending && <p className="mt-1 text-[11px] text-muted-foreground">The current period is still open. Open periods are not counted as missed; only closed periods enter the streak history.</p>}
          {report.streaks.successfulRuns.length > 0 && (
            <ul className="mt-2 max-h-24 space-y-1 overflow-y-auto text-[11px] text-muted-foreground" data-testid={`list-streak-runs-${goal.id}`}>
              {[...report.streaks.successfulRuns].reverse().slice(0, 8).map((run, i) => (
                <li key={`${run.start}-${i}`} className="flex justify-between gap-2">
                  <span>{fmtDay(run.start)} – {fmtDay(run.end)}</span>
                  <span className="font-mono text-foreground">{run.periods} met</span>
                </li>
              ))}
            </ul>
          )}
          {report.streaks.successfulRunCount === 0 && <p className="mt-1 text-[11px] text-muted-foreground">No completed successful runs yet. Inactive and excluded periods are neutral.</p>}
        </div>
      )}
      <AlertDialog open={deleteConfirm} onOpenChange={setDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Permanently delete “{goal.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the archived goal, its check-ins, and its goal history. Work sessions and other goals for {job.name} remain. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid={`button-cancel-delete-goal-${goal.id}`}>Keep it archived</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); permanentlyDelete(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid={`button-confirm-delete-goal-${goal.id}`}>
              {actions.deleteGoal.isPending ? 'Deleting…' : 'Delete goal and history'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const data = q.data;
  const job = data?.jobs.find((j) => j.id === params.id);
  usePageMeta(job?.name ?? 'Job', 'Goals, history and tracked time for one job in Tortes.');

  const [editOpen, setEditOpen] = useState(false);
  const [childOpen, setChildOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [span, setSpan] = useState<30 | 90>(30);
  const [offset, setOffset] = useState(0);
  const [targetMinutes, setTargetMinutes] = useState<number | null>(null);
  const report = useMemo(() => data?.jobReports.find((r) => r.jobId === params.id), [data, params.id]);

  useEffect(() => { setTargetMinutes(null); }, [params.id]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;
  if (!job) {
    return (
      <div className="mx-auto mt-16 max-w-md">
        <Empty title="This job isn’t here">It may belong to another browser’s records. <Link href="/jobs" className="text-primary underline">Back to jobs</Link></Empty>
      </div>
    );
  }

  const chain = ancestry(data.jobs, job.id);
  const children = childrenOf(data.jobs, job.id);
  const descendants = descendantIds(data.jobs, job.id);
  const memberships = parentsOf(job).map((id) => data.jobs.find((j) => j.id === id)).filter((j): j is Job => !!j);
  const groupingOnly = !isTrackable(data.jobs, job);
  const clockInDisabled = job.clockInEnabled === false;
  const trackable = !groupingOnly && !clockInDisabled;
  const liveChildren = children.filter((j) => !j.archivedAt);
  const goals = data.goals.filter((g) => g.jobId === job.id);
  const liveGoals = goals.filter((g) => !g.archivedAt);
  const archivedGoals = goals.filter((g) => g.archivedAt);
  const greport = new Map((report?.goals ?? []).map((g) => [g.goalId, g]));
  const reports = new Map(data.jobReports.map((r) => [r.jobId, r]));
  const subtree = jobTree(data.jobs, false, true).filter((r) => descendants.has(r.job.id));
  const minDepth = Math.min(...subtree.map((r) => r.depth));
  const active = data.activeSession;
  const isRunning = active?.activityId === job.id;

  const allDays = report?.days ?? [];
  const end = addDays(data.today, -offset * span);
  const startD = addDays(end, -span + 1);
  const visible = allDays.filter((d) => d.date >= startD && d.date <= end);
  const firstDay = allDays[0]?.date;

  const track = () => {
    const targetSeconds = targetMinutes === null ? undefined : targetMinutes * 60;
    if (targetSeconds) primeSessionGoalAudio();
    const h = {
      onSuccess: () => { setTargetMinutes(null); notify.ok(active ? `Switched to ${job.name}` : `Clocked in to ${job.name}`); },
      onError: (e: unknown) => notify.fail(e),
    };
    if (active) actions.switchTimer.mutate({ data: { activityId: job.id, expectedActiveId: active.id, targetSeconds } }, h);
    else actions.startTimer.mutate({ data: { activityId: job.id, targetSeconds } }, h);
  };
  const toggleArchive = () => {
    actions.updateJob.mutate({ id: job.id, data: { archived: !job.archivedAt } }, {
      onSuccess: () => notify.ok(job.archivedAt ? 'Job restored' : 'Job archived; history stays',
        job.archivedAt ? 'Its schedules stay paused until you resume them.' : liveChildren.length ? 'Sub-jobs stay active. Its schedules are paused.' : 'Its schedules are paused.'),
      onError: (e) => notify.fail(e),
    });
  };

  return (
    <div>
      <nav className="rise mb-2 flex flex-wrap items-center gap-1 text-xs text-muted-foreground" data-testid="nav-breadcrumb">
        <Link href="/jobs" className="hover:text-primary">Jobs</Link>
        {chain.map((a) => (<span key={a.id} className="flex items-center gap-1"><ChevronRight className="size-3" /><Link href={`/jobs/${a.id}`} className="hover:text-primary">{a.name}</Link></span>))}
      </nav>
      <PageHeader eyebrow={`${job.kind === 'obligation' ? 'Obligation' : 'Focused'} job${job.archivedAt ? ' · archived' : ''}`} title={job.name}>
        {trackable && (
          <Button onClick={track} disabled={isRunning || !!data.activeBreak || actions.startTimer.isPending || actions.switchTimer.isPending} data-testid="button-track-job">
            {active ? <ArrowRightLeft /> : <Play className="fill-current" />} {isRunning ? 'Running now' : active ? 'Switch here' : 'Clock in'}
          </Button>
        )}
        <Button variant="outline" onClick={() => setEditOpen(true)} data-testid="button-edit-job"><Pencil /> Edit</Button>
        {!job.archivedAt && <Button variant="outline" onClick={() => setChildOpen(true)} data-testid="button-add-subjob"><Plus /> Sub-job</Button>}
        <Button variant="ghost" onClick={toggleArchive} disabled={actions.updateJob.isPending} data-testid="button-archive-job">
          {job.archivedAt ? <><ArchiveRestore /> Restore</> : <><Archive /> Archive</>}
        </Button>
      </PageHeader>
      {data.activeBreak && trackable && <p className="rise mb-4 max-w-2xl rounded-xl border border-chart-3/30 bg-chart-3/10 px-4 py-3 text-sm text-muted-foreground" role="status" data-testid="text-job-paused-for-break">
        Stop the separate break timer before clocking into a job.
      </p>}
      {job.description && <p className="rise -mt-5 mb-5 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground" data-testid="text-job-description">{job.description}</p>}

      {trackable && !isRunning && (
        <div className="rise mb-5 max-w-2xl">
          <SessionGoalPicker job={job} presets={data.sessionGoalPresets?.[job.id] ?? []} weekStartsOn={data.weekStartsOn ?? 0}
            selectedMinutes={targetMinutes} onChange={setTargetMinutes} disabled={actions.startTimer.isPending || actions.switchTimer.isPending}
            testIdPrefix="job-detail" />
        </div>
      )}

      {(memberships.length > 1 || (groupingOnly && !job.archivedAt) || (clockInDisabled && !job.archivedAt) || job.archivedAt) && (
        <div className="rise mb-4 space-y-1 text-xs text-muted-foreground">
          {memberships.length > 1 && <p data-testid="text-job-memberships">Inside {memberships.map((m, i) => <span key={m.id}>{i > 0 && ' and '}<Link href={`/jobs/${m.id}`} className="text-foreground hover:text-primary">{m.name}</Link></span>)}. Its time counts toward each.</p>}
          {groupingOnly && !job.archivedAt && <p>Grouping only: clock in to one of its sub-jobs. Turn on direct time in Edit to change this.</p>}
          {clockInDisabled && !job.archivedAt && <p>Clock-in is disabled for this job. Checkbox and quantity entries remain available; turn it back on in Edit to use timers and schedules.</p>}
          {job.archivedAt && <p>Archived: no new timers, entries or schedules. <Link href="/archive" className="text-primary hover:underline" data-testid="link-job-archive">Manage in the archive</Link>, including permanent deletion.</p>}
        </div>
      )}
      <div className="rise rise-1 mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ['Today', report?.todaySeconds], ['This week', report?.weekSeconds], ['This month', report?.monthSeconds],
          ['All time · total', report?.totalSeconds], ['All time · direct', report?.ownSeconds],
        ].map(([label, s]) => (
          <div key={label as string} className="rounded-2xl border border-card-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label as string}</p>
            <p className="font-display text-2xl tabular" data-testid={`text-stat-${(label as string).toLowerCase().replace(/[^a-z]+/g, '-')}`}>{fmtDur((s as number) ?? 0)}</p>
          </div>
        ))}
      </div>
      <p className="mb-6 max-w-3xl text-xs text-muted-foreground">
        Total includes every descendant session once; direct is time logged on {job.name} itself.
        {job.kind === 'obligation' ? ' This is an obligation, so its time is kept out of focused totals and goal progress.' : ' Obligation sub-jobs are logged but not counted toward focused time or goals.'}
      </p>

      <div className="mb-5 max-w-3xl">
        <JobRoutineEditor data={data} jobId={job.id} disabled={!!job.archivedAt} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Goals" aside={!job.archivedAt && <Button size="sm" onClick={() => { setEditingGoal(null); setGoalOpen(true); }} data-testid="button-add-goal"><Plus /> Goal</Button>}>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span data-testid="text-goal-rule">Every goal switched on to count is required for this job’s status. Each is checked against the same time on its own; targets never add up.</span>
          </div>
          {liveGoals.length === 0 ? (
            <Empty title="No goals, and that’s fine">
              Time is tracked either way. Add a time or checkbox goal when you want a reference.
              {!job.archivedAt && <div className="mt-3"><Button size="sm" variant="outline" onClick={() => { setEditingGoal(null); setGoalOpen(true); }} data-testid="button-first-goal"><Plus /> Add a goal</Button></div>}
            </Empty>
          ) : (
            <ul className="space-y-3">
              {liveGoals.map((g) => <GoalCard key={g.id} goal={g} report={greport.get(g.id)} job={job} data={data} onEdit={() => { setEditingGoal(g); setGoalOpen(true); }} />)}
            </ul>
          )}
          {archivedGoals.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted-foreground">Archived goals ({archivedGoals.length})</summary>
              <ul className="mt-3 space-y-3">
                {archivedGoals.map((g) => <GoalCard key={g.id} goal={g} report={greport.get(g.id)} job={job} data={data} onEdit={() => undefined} />)}
              </ul>
            </details>
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="Consistency">
            {!report || report.eligiblePeriods === 0 ? (
              <p className="text-sm text-muted-foreground">No closed goal periods yet. Consistency appears once a full day, week or month with a scored goal has ended.</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <div><p className="text-xs text-muted-foreground">Last 28 days</p><p className="font-display text-2xl" data-testid="text-consistency">{fmtRate(report.consistencyRate)}</p><p className="text-[11px] text-muted-foreground">n = {report.recentPeriods}</p></div>
                  <div><p className="text-xs text-muted-foreground">28 days before</p><p className="font-display text-2xl">{fmtRate(report.previousRate)}</p><p className="text-[11px] text-muted-foreground">n = {report.previousPeriods}</p></div>
                  <div><p className="text-xs text-muted-foreground">Change</p><p className="font-display text-2xl" data-testid="text-improvement">{fmtPoints(report.improvementPoints)}</p><p className="text-[11px] text-muted-foreground">{report.improvementPoints == null ? 'needs 4+ reviews in each window' : 'percentage points'}</p></div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Met {report.completedPeriods} of {report.eligiblePeriods} closed reviews overall. Goals sharing a cadence are reviewed together and each counted goal must be met; daily, weekly and monthly reviews are each counted once in their own period.</p>
                {report.reviews.length > 0 && (
                  <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">
                    {[...report.reviews].reverse().slice(0, 20).map((r) => (
                      <li key={`${r.period}-${r.periodStart}`} className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground"><span className="capitalize">{r.period}</span> · {fmtPeriod(r.periodStart, r.periodEnd, r.period)}</span>
                        <StatusPill status={r.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Panel>

          <Panel title="Sub-jobs" aside={!job.archivedAt && <Button size="sm" variant="ghost" onClick={() => setChildOpen(true)} data-testid="button-add-subjob-panel"><Plus /> Add</Button>}>
            {children.length === 0 ? (
              <p className="text-sm text-muted-foreground">None. Split this job when you want to see its parts separately.</p>
            ) : (
              <ul className="space-y-0.5">
                {subtree.map(({ job: c, depth }) => (
                  <li key={c.id}>
                    <Link href={`/jobs/${c.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted" data-testid={`link-subjob-${c.id}`}>
                      <span style={{ width: (depth - minDepth) * 14 }} />
                      <CornerDownRight className="size-3.5 text-muted-foreground/60" />
                      <Dot color={c.color} />
                      <span className="flex-1 truncate">{c.name}{parentsOf(c).length > 1 ? <span className="ml-1 text-[11px] text-muted-foreground">shared</span> : null}</span>
                      <span className="font-mono text-xs tabular text-muted-foreground">{fmtDur(reports.get(c.id)?.weekSeconds ?? 0)} wk</span>
                    </Link>
                  </li>
                ))}
                {children.filter((c) => c.archivedAt).map((c) => (
                  <li key={c.id}><Link href={`/jobs/${c.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted"><Dot color={c.color} className="opacity-50" />{c.name} · archived</Link></li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        {report && ((report.allocations ?? []).some((a) => !a.direct) || report.plannedWeekSeconds != null) && (
          <Panel title="Planned vs actual this week" className="lg:col-span-2">
            <AllocationTable report={report} jobs={data.jobs} />
            <div className="mt-4 border-t border-border pt-3"><AllocationNotes /></div>
          </Panel>
        )}

        <Panel title="Daily time" className="lg:col-span-2" aside={
          <div className="flex items-center gap-1">
            {([30, 90] as const).map((n) => (
              <Button key={n} size="sm" variant={span === n ? 'secondary' : 'ghost'} onClick={() => { setSpan(n); setOffset(0); }} data-testid={`button-span-${n}`}>{n}d</Button>
            ))}
            <Button size="icon" variant="ghost" onClick={() => setOffset(offset + 1)} disabled={!firstDay || startD <= firstDay} aria-label="Earlier" data-testid="button-days-earlier"><ChevronLeft /></Button>
            <Button size="icon" variant="ghost" onClick={() => setOffset(Math.max(0, offset - 1))} disabled={offset === 0} aria-label="Later" data-testid="button-days-later"><ChevronRight /></Button>
          </div>
        }>
          <p className="mb-2 text-xs text-muted-foreground" data-testid="text-days-range">
            Showing {fmtDay(startD, { month: 'short', day: 'numeric', year: 'numeric' })} – {fmtDay(end, { month: 'short', day: 'numeric', year: 'numeric' })}
            {firstDay ? ` · full history since ${fmtDay(firstDay, { month: 'short', day: 'numeric', year: 'numeric' })}, use the arrows for earlier days` : ''}
          </p>
          {visible.length === 0 ? <Empty title="No days in this window">Tracked time appears here once sessions are saved.</Empty> : <DaysChart days={visible} color={job.color} />}
        </Panel>
      </div>

      <JobDialog open={editOpen} onOpenChange={setEditOpen} job={job} jobs={data.jobs} />
      <JobDialog open={childOpen} onOpenChange={setChildOpen} job={null} jobs={data.jobs} defaultParentId={job.id} />
      <GoalDialog open={goalOpen} onOpenChange={setGoalOpen} goal={editingGoal} job={job} today={data.today} />
    </div>
  );
}
