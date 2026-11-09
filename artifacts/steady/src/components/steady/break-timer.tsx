import { useState } from 'react';
import { ArrowRight, Coffee, Square } from 'lucide-react';
import type { TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useNow } from '@/components/steady/bits';
import { fmtClock, fmtDur, isTrackable, useNotify, useSteadyActions } from '@/lib/steady';
import { primeSessionGoalAudio } from '@/components/steady/session-goal';

export function BreakTimer({ data, routineId }: { data: TrackerState; routineId: string }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [targetMinutes, setTargetMinutes] = useState('');
  const [jobId, setJobId] = useState('');
  const active = data.activeBreak;
  const activeRoutine = active?.routineId ? data.routines.find((routine) => routine.id === active.routineId) : undefined;
  const nextBlockIndex = activeRoutine?.blocks?.length
    ? (active?.routineBlockIndex != null ? active.routineBlockIndex + 1 : (data.routineProgress.find((p) => p.routineId === activeRoutine.id)?.nextBlockIndex ?? 0)) % activeRoutine.blocks.length
    : -1;
  const nextBlock = nextBlockIndex >= 0 ? activeRoutine?.blocks?.[nextBlockIndex] : undefined;
  const nextBlockJob = nextBlock?.kind === 'work' ? data.jobs.find((job) => job.id === nextBlock.jobId) : undefined;
  const now = useNow(!!active);
  const selectedRoutine = data.routines.find((r) => r.id === routineId && !r.blocks?.length);
  const completedBlocks = selectedRoutine ? data.routineProgress.find((p) => p.routineId === selectedRoutine.id)?.completedBlocks ?? 0 : 0;
  const longBreak = !!selectedRoutine && completedBlocks >= selectedRoutine.longBreakEveryBlocks;
  const routineBreakSeconds = selectedRoutine ? longBreak ? selectedRoutine.longBreakSeconds : selectedRoutine.shortBreakSeconds : undefined;
  const elapsed = active ? Math.max(0, (now - Date.parse(active.start)) / 1000) : 0;
  const start = () => {
    if (data.activeSession) {
      notify.fail('Clock out of work before starting a break. Work and break time are separate records.', 'Finish the work session first');
      return;
    }
    const targetSeconds = routineBreakSeconds ?? (targetMinutes.trim() ? Number(targetMinutes) * 60 : undefined);
    if (!selectedRoutine && targetMinutes.trim() && (!Number.isSafeInteger(Number(targetMinutes)) || Number(targetMinutes) < 1 || Number(targetMinutes) > 10080)) {
      notify.fail('Set a break target from 1 to 10,080 minutes.');
      return;
    }
    if (targetSeconds) primeSessionGoalAudio();
    actions.startBreak.mutate({ data: { ...(selectedRoutine ? { routineId: selectedRoutine.id } : { targetSeconds }), ...(jobId ? { jobId } : {}) } }, {
      onSuccess: () => notify.ok('Break started', selectedRoutine ? `${selectedRoutine.name} · ${longBreak ? 'long' : 'short'} break` : targetSeconds ? `A separate ${fmtDur(targetSeconds)} break is now running.` : 'A separate, open-ended break is now running.'),
      onError: (e) => notify.fail(e, 'Could not start break'),
    });
  };
  const stop = () => {
    if (!active) return;
    actions.stopBreak.mutate({ data: { expectedActiveBreakId: active.id } }, {
      onSuccess: () => notify.ok('Break saved', 'Your break is separate from work time.'),
      onError: (e) => notify.fail(e, 'Could not stop break'),
    });
  };
  const advance = () => {
    if (!active || !activeRoutine || !nextBlock) return;
    actions.advanceRoutine.mutate({ id: activeRoutine.id, data: { expectedActiveBreakId: active.id } }, {
      onSuccess: () => notify.ok('Moved to next block', nextBlock.kind === 'work' ? nextBlockJob?.name ?? 'Work block' : 'Break block'),
      onError: (error) => notify.fail(error, 'Could not advance routine'),
    });
  };
  return <section className="rounded-2xl border border-chart-3/30 bg-chart-3/10 p-4 md:p-5" aria-label="Break timer" data-testid="panel-break-timer">
    <div className="flex items-start gap-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-card text-chart-3"><Coffee className="size-4" /></div>
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg">{active ? 'A little space' : 'Take a break'}</p>
         <p className="mt-0.5 text-xs text-muted-foreground">Breaks stay separate unless you choose to record one under a job.</p>
      </div>
      {active && <span className="font-mono text-lg tabular text-foreground" data-testid="text-break-timer">{fmtClock(elapsed)}</span>}
    </div>
    {active ? <>
       <p className="mt-3 text-xs text-muted-foreground">Started {new Date(active.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{active.routineName ? ` · ${active.routineName}` : active.targetSeconds ? ` · target ${fmtDur(active.targetSeconds)}` : ' · open-ended'}{active.jobId ? ` · ${data.jobs.find((j) => j.id === active.jobId)?.name ?? 'Attributed job'}` : ''}{active.targetSeconds && elapsed >= active.targetSeconds ? ' · target reached; timer still running' : ''}</p>
       <div className="mt-3 flex flex-wrap gap-2">
         <Button variant="outline" onClick={stop} disabled={actions.stopBreak.isPending || actions.advanceRoutine.isPending} data-testid="button-stop-break"><Square /> {actions.stopBreak.isPending ? 'Saving…' : 'Stop break'}</Button>
         {activeRoutine?.blocks?.length && nextBlock && <Button onClick={advance} disabled={actions.advanceRoutine.isPending || actions.stopBreak.isPending} data-testid="button-next-routine-block">
           <ArrowRight /> {actions.advanceRoutine.isPending ? 'Advancing…' : `Next block · ${nextBlock.kind === 'work' ? nextBlockJob?.name ?? 'Work' : 'Break'}`}
         </Button>}
       </div>
      {activeRoutine?.blocks?.length && nextBlock && active.routineBlockIndex === activeRoutine.blocks.length - 1 && <p className="mt-2 text-xs text-muted-foreground">This is the final listed block; Next block returns to the first.</p>}
    </> : <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
      <div className="space-y-3">
        {!selectedRoutine && <div><label htmlFor="free-break-target" className="mb-1 block text-[11px] text-muted-foreground">Free-break target · minutes (optional)</label><Input id="free-break-target" className="max-w-40" type="number" min={1} max={10080} step={1} value={targetMinutes} onChange={(e) => setTargetMinutes(e.target.value)} placeholder="Leave open-ended" data-testid="input-break-target" /></div>}
        {selectedRoutine && <p className="rounded-lg bg-card/70 px-3 py-2 text-xs text-muted-foreground" data-testid="text-break-routine">Using {selectedRoutine.name} {longBreak ? 'long' : 'short'} break · {fmtDur(routineBreakSeconds ?? 0)}.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Select value={jobId || 'none'} onValueChange={(v) => setJobId(v === 'none' ? '' : v)}>
            <SelectTrigger data-testid="select-break-job"><SelectValue placeholder="No job attribution" /></SelectTrigger>
            <SelectContent><SelectItem value="none">No job attribution</SelectItem>{data.jobs.filter((j) => !j.archivedAt && j.clockInEnabled !== false && isTrackable(data.jobs, j)).map((j) => <SelectItem key={j.id} value={j.id}>{j.name}</SelectItem>)}</SelectContent>
          </Select>
          <p className="self-center text-[11px] text-muted-foreground">Optional. An attributed break is recorded once under that job.</p>
        </div>
      </div>
      <div className="flex flex-col items-start gap-2 sm:items-end">
        <Button onClick={start} disabled={actions.startBreak.isPending || !!data.activeSession} data-testid="button-start-break"><Coffee /> {actions.startBreak.isPending ? 'Starting…' : 'Start break'}</Button>
        {data.activeSession && <p className="max-w-48 text-[11px] text-muted-foreground sm:text-right">Clock out of your active work session before a break can begin.</p>}
      </div>
    </div>}
    {data.breakIntervals.length > 0 && <p className="mt-3 border-t border-chart-3/20 pt-2 text-[11px] text-muted-foreground">{data.breakIntervals.filter((b) => b.end).length} completed break{data.breakIntervals.filter((b) => b.end).length === 1 ? '' : 's'} recorded in this period.</p>}
  </section>;
}
