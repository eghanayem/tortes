import { useNow } from '@/components/steady/bits';
import { Button } from '@/components/ui/button';
import { ArrowRight, Square } from 'lucide-react';
import type { TrackerState } from '@workspace/api-client-react';
import { fmtClock, fmtDur, useNotify, useSteadyActions } from '@/lib/steady';

export function ActiveBreakStatus({ data }: { data: TrackerState }) {
  const active = data.activeBreak;
  const actions = useSteadyActions();
  const notify = useNotify();
  const now = useNow(!!active);
  if (!active) return null;

  const activeRoutine = active.routineId ? data.routines.find((routine) => routine.id === active.routineId) : undefined;
  const nextBlockIndex = activeRoutine?.blocks?.length
    ? (active.routineBlockIndex != null
      ? active.routineBlockIndex + 1
      : (data.routineProgress.find((progress) => progress.routineId === activeRoutine.id)?.nextBlockIndex ?? 0)) % activeRoutine.blocks.length
    : -1;
  const nextBlock = nextBlockIndex >= 0 ? activeRoutine?.blocks?.[nextBlockIndex] : undefined;
  const nextBlockJob = nextBlock?.kind === 'work' ? data.jobs.find((job) => job.id === nextBlock.jobId) : undefined;
  const elapsed = Math.max(0, (now - Date.parse(active.start)) / 1000);

  const stop = () => actions.stopBreak.mutate({ data: { expectedActiveBreakId: active.id } }, {
    onSuccess: () => notify.ok('Break ended'),
    onError: (error) => notify.fail(error, 'Could not end the break'),
  });
  const advance = () => {
    if (!activeRoutine || !nextBlock) return;
    actions.advanceRoutine.mutate({ id: activeRoutine.id, data: { expectedActiveBreakId: active.id } }, {
      onSuccess: () => notify.ok('Moved to next block', nextBlock.kind === 'work' ? nextBlockJob?.name ?? 'Work block' : 'Break block'),
      onError: (error) => notify.fail(error, 'Could not advance the routine'),
    });
  };

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-chart-3/25 bg-chart-3/5 px-4 py-3" aria-label="Active break" role="status" data-testid="panel-active-break">
      <div className="flex min-w-0 items-center gap-3">
        <span className="text-sm text-muted-foreground">Break running</span>
        <span className="font-mono text-sm tabular" data-testid="text-break-timer">{fmtClock(elapsed)}</span>
        {activeRoutine?.name && <span className="truncate text-xs text-muted-foreground">{activeRoutine.name}</span>}
        {active.targetSeconds != null && <span className="text-xs text-muted-foreground">· {fmtDur(active.targetSeconds)} target</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={stop} disabled={actions.stopBreak.isPending || actions.advanceRoutine.isPending} data-testid="button-stop-break">
          <Square />End break
        </Button>
        {activeRoutine?.blocks?.length && nextBlock && (
          <Button type="button" size="sm" onClick={advance} disabled={actions.advanceRoutine.isPending || actions.stopBreak.isPending} data-testid="button-next-routine-block">
            <ArrowRight />{actions.advanceRoutine.isPending ? 'Advancing…' : `Next · ${nextBlock.kind === 'work' ? nextBlockJob?.name ?? 'Work' : 'Break'}`}
          </Button>
        )}
      </div>
    </section>
  );
}
