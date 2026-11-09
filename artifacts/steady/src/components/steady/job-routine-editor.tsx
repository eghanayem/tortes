import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Clock3, Plus, Trash2 } from 'lucide-react';
import type { FocusRoutine, RoutineBlock, RoutineInput, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { JobSelect } from '@/components/steady/job-bits';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { FieldLabel, FormError } from '@/components/steady/bits';
import { fmtDur, isTrackable, useNotify, useSteadyActions } from '@/lib/steady';

type BlockDraft = { kind: 'work' | 'break'; jobId: string; minutes: string };
type Draft = { name: string; countBreaks: boolean; blocks: BlockDraft[] };
const toDraft = (routine: FocusRoutine): Draft => ({
  name: routine.name,
  countBreaks: routine.countBreaksTowardBreakJob ?? false,
  blocks: (routine.blocks ?? []).map((block) => ({
    kind: block.kind,
    jobId: block.jobId ?? '',
    minutes: String(Math.max(1, Math.round(block.targetSeconds / 60))),
  })),
});

export function JobRoutineEditor({ data, jobId, disabled = false }: { data: TrackerState; jobId: string; disabled?: boolean }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const routines = data.routines.filter((routine) => routine.jobId === jobId);
  const defaultWorkJobId = data.jobs.find((job) => job.id === jobId && !job.archivedAt && job.clockInEnabled !== false && isTrackable(data.jobs, job))?.id
    ?? data.jobs.find((job) => !job.archivedAt && job.clockInEnabled !== false && isTrackable(data.jobs, job))?.id
    ?? jobId;
  const [editing, setEditing] = useState<FocusRoutine | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<FocusRoutine | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>({ name: '', countBreaks: false, blocks: [{ kind: 'work', jobId: defaultWorkJobId, minutes: '25' }, { kind: 'break', jobId: '', minutes: '5' }] });
  const [error, setError] = useState<string | null>(null);
  const pending = actions.createRoutine.isPending || actions.updateRoutine.isPending;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDraft(editing ? toDraft(editing) : {
      name: `${data.jobs.find((job) => job.id === jobId)?.name ?? 'Job'} rhythm`,
      countBreaks: false,
      blocks: [{ kind: 'work', jobId: defaultWorkJobId, minutes: '25' }, { kind: 'break', jobId: '', minutes: '5' }],
    });
  }, [open, editing?.id, jobId]);

  const editRoutine = (routine: FocusRoutine | null) => { setEditing(routine); setOpen(true); };
  const updateBlock = (index: number, patch: Partial<BlockDraft>) =>
    setDraft((current) => ({ ...current, blocks: current.blocks.map((block, i) => i === index ? { ...block, ...patch } : block) }));
  const moveBlock = (index: number, direction: -1 | 1) => setDraft((current) => {
    const next = [...current.blocks];
    const target = index + direction;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]];
    return { ...current, blocks: next };
  });
  const save = () => {
    const name = draft.name.trim();
    if (!name || name.length > 100) return setError('Name this routine (up to 100 characters).');
    if (draft.blocks.length === 0 || draft.blocks.length > 32) return setError('Add between 1 and 32 ordered blocks.');
    const blocks: RoutineBlock[] = [];
    for (const [index, block] of draft.blocks.entries()) {
      const minutes = Number(block.minutes);
      if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 10080) return setError(`Block ${index + 1} needs a whole duration from 1 to 10,080 minutes.`);
      if (block.kind === 'work' && !block.jobId) return setError(`Choose a job for work block ${index + 1}.`);
      blocks.push({ kind: block.kind, jobId: block.kind === 'work' ? block.jobId : null, targetSeconds: minutes * 60 });
    }
    if (blocks[0]?.kind !== 'work') return setError('Start each routine with a work block.');
    if (blocks.some((block, index) => block.kind === 'break' && blocks[index + 1]?.kind === 'break')) return setError('Add a work block between breaks.');
    if (draft.countBreaks && !blocks.some((block) => block.kind === 'break')) return setError('Add a break block before counting breaks under the Break job.');
    const workTargetSeconds = blocks.find((block) => block.kind === 'work')?.targetSeconds ?? 25 * 60;
    const breakDurations = blocks.filter((block) => block.kind === 'break').map((block) => block.targetSeconds);
    const payload: RoutineInput = {
      name, jobId, blocks, countBreaksTowardBreakJob: draft.countBreaks,
      workTargetSeconds,
      shortBreakSeconds: breakDurations[0] ?? 5 * 60,
      longBreakSeconds: breakDurations.find((duration) => duration > (breakDurations[0] ?? 0)) ?? breakDurations[0] ?? 20 * 60,
      longBreakEveryBlocks: 4,
    };
    const handlers = {
      onSuccess: () => { notify.ok(editing ? 'Routine updated' : 'Routine created', 'The ordered blocks are ready for Today.'); setOpen(false); },
      onError: (e: unknown) => setError(e instanceof Error ? e.message : 'Could not save this routine.'),
    };
    if (editing) actions.updateRoutine.mutate({ id: editing.id, data: payload }, handlers);
    else actions.createRoutine.mutate({ data: payload }, handlers);
  };

  return <>
    <section className="rounded-2xl border border-card-border bg-card/60 p-4 md:p-5" aria-labelledby="job-routines-title" data-testid="panel-job-routines">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="job-routines-title" className="font-display text-xl">Work & break rhythm</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground">Build a hand-paced sequence across jobs. A target is a reminder, never an automatic switch.</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => editRoutine(null)} disabled={disabled} data-testid="button-new-job-routine"><Plus /> New routine</Button>
      </div>
      {routines.length ? <ul className="mt-4 space-y-2">
        {routines.map((routine) => (
          <li key={routine.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-input/60 bg-background/60 px-3 py-2.5" data-testid={`row-job-routine-${routine.id}`}>
            <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary"><Clock3 className="size-4" /></div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{routine.name}</p>
              <p className="text-[11px] text-muted-foreground">{routine.blocks?.length ?? 0} blocks · {(routine.blocks ?? []).map((block) => block.kind === 'work' ? data.jobs.find((job) => job.id === block.jobId)?.name ?? 'Work' : 'Break').join(' → ')}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => editRoutine(routine)} disabled={disabled} data-testid={`button-edit-job-routine-${routine.id}`}>Edit</Button>
            <Button type="button" size="icon" variant="ghost" aria-label={`Delete ${routine.name}`} onClick={() => setDeleteConfirm(routine)} disabled={disabled || actions.deleteRoutine.isPending} data-testid={`button-delete-job-routine-${routine.id}`}><Trash2 /></Button>
          </li>
        ))}
      </ul> : <div className="mt-4 rounded-xl border border-dashed border-input px-4 py-5 text-center" data-testid="empty-job-routines">
        <p className="text-sm font-medium">No routine for this job yet</p>
        <p className="mt-1 text-xs text-muted-foreground">Add a sequence when you want Today to guide the next block.</p>
      </div>}
    </section>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle className="font-display text-2xl">{editing ? 'Edit job routine' : 'New job routine'}</DialogTitle><DialogDescription>Each step starts only when you choose it. Work blocks can point to any active, trackable job.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <div><FieldLabel htmlFor="job-routine-name">Routine name</FieldLabel><Input id="job-routine-name" value={draft.name} maxLength={100} onChange={(event) => setDraft({ ...draft, name: event.target.value })} data-testid="input-job-routine-name" /></div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><FieldLabel>Ordered blocks</FieldLabel><div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setDraft({ ...draft, blocks: [...draft.blocks, { kind: 'work', jobId: defaultWorkJobId, minutes: '25' }] })} disabled={draft.blocks.length >= 32} data-testid="button-add-work-block"><Plus /> Work</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setDraft({ ...draft, blocks: [...draft.blocks, { kind: 'break', jobId: '', minutes: '5' }] })} disabled={draft.blocks.length >= 32} data-testid="button-add-break-block"><Plus /> Break</Button>
            </div></div>
            <ol className="space-y-2">
              {draft.blocks.map((block, index) => <li key={`${index}-${block.kind}`} className="grid gap-2 rounded-xl border border-input/70 bg-muted/25 p-3 sm:grid-cols-[auto_minmax(0,1fr)_7rem_auto]" data-testid={`row-routine-block-${index}`}>
                <span className="grid size-8 place-items-center rounded-lg bg-card text-xs font-mono text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
                <div className="min-w-0 space-y-2">
                  <div className="flex gap-1">
                    {(['work', 'break'] as const).map((kind) => <button type="button" key={kind} onClick={() => updateBlock(index, { kind, jobId: kind === 'work' ? block.jobId || defaultWorkJobId : '' })} aria-pressed={block.kind === kind}
                      className={`rounded-lg border px-2.5 py-1 text-xs capitalize ${block.kind === kind ? 'border-primary/30 bg-primary/10 text-primary' : 'border-input text-muted-foreground'}`} data-testid={`button-block-kind-${index}-${kind}`}>{kind}</button>)}
                  </div>
                  {block.kind === 'work' && <JobSelect jobs={data.jobs} value={block.jobId} onChange={(jobId) => updateBlock(index, { jobId })} testId={`select-block-job-${index}`} clockInOnly />}
                  {block.kind === 'break' && <p className="py-2 text-xs text-muted-foreground">Off-clock break, kept separate from work time.</p>}
                </div>
                <div><label className="mb-1 block text-[11px] text-muted-foreground" htmlFor={`job-routine-block-duration-${index}`}>Minutes</label><Input id={`job-routine-block-duration-${index}`} type="number" min={1} max={10080} step={1} value={block.minutes} onChange={(event) => updateBlock(index, { minutes: event.target.value })} data-testid={`input-routine-block-duration-${index}`} /></div>
                <div className="flex items-center justify-end gap-1 sm:flex-col">
                  <Button type="button" size="icon" variant="ghost" aria-label={`Move block ${index + 1} up`} onClick={() => moveBlock(index, -1)} disabled={index === 0} data-testid={`button-move-block-up-${index}`}><ArrowUp /></Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Move block ${index + 1} down`} onClick={() => moveBlock(index, 1)} disabled={index === draft.blocks.length - 1} data-testid={`button-move-block-down-${index}`}><ArrowDown /></Button>
                  <Button type="button" size="icon" variant="ghost" aria-label={`Remove block ${index + 1}`} onClick={() => setDraft({ ...draft, blocks: draft.blocks.filter((_, i) => i !== index) })} data-testid={`button-remove-routine-block-${index}`}><Trash2 /></Button>
                </div>
              </li>)}
            </ol>
          </div>
          <label className="flex items-start gap-3 rounded-xl bg-muted/40 p-3 text-sm" data-testid="label-count-breaks">
            <Switch checked={draft.countBreaks} onCheckedChange={(value) => setDraft({ ...draft, countBreaks: value })} data-testid="switch-count-breaks-toward-break-job" />
            <span><span className="font-medium">Count these breaks under the Break job</span><span className="mt-0.5 block text-xs text-muted-foreground">Off by default. Break blocks always remain separate timer intervals.</span></span>
          </label>
          {draft.blocks.length > 0 && <p className="text-[11px] text-muted-foreground">Legacy timer fields stay compatible: work target {fmtDur((Number(draft.blocks.find((block) => block.kind === 'work')?.minutes) || 25) * 60)}; short and long break defaults are derived from your blocks.</p>}
          <FormError message={error} />
          <DialogFooter><Button type="button" variant="ghost" onClick={() => setOpen(false)} data-testid="button-cancel-job-routine">Cancel</Button><Button type="submit" disabled={pending} data-testid="button-save-job-routine">{pending ? 'Saving…' : editing ? 'Save routine' : 'Create routine'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <AlertDialog open={!!deleteConfirm} onOpenChange={(isOpen) => { if (!isOpen) setDeleteConfirm(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Delete this routine?</AlertDialogTitle><AlertDialogDescription>Its ordered sequence is removed. Work sessions and break records stay in your history.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel data-testid="button-cancel-delete-job-routine">Keep routine</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(event) => {
          event.preventDefault();
          if (deleteConfirm) actions.deleteRoutine.mutate({ id: deleteConfirm.id }, {
            onSuccess: () => { notify.ok('Routine deleted', 'Recorded work and breaks remain unchanged.'); setDeleteConfirm(null); },
            onError: (error) => notify.fail(error, 'Could not delete routine'),
          });
        }} disabled={actions.deleteRoutine.isPending} data-testid="button-confirm-delete-job-routine">{actions.deleteRoutine.isPending ? 'Deleting…' : 'Delete routine'}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
