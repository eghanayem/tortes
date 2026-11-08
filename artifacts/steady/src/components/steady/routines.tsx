import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { FocusRoutine, RoutineInput, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FieldLabel, FormError } from '@/components/steady/bits';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useNotify, useSteadyActions } from '@/lib/steady';

const minutes = (seconds: number) => Math.round(seconds / 60);
const seconds = (value: string) => Math.round(Number(value) * 60);

type Draft = { name: string; work: string; short: string; long: string; every: string };
const emptyDraft: Draft = { name: '', work: '25', short: '5', long: '20', every: '4' };

function RoutineDialog({ open, onOpenChange, routine }: { open: boolean; onOpenChange: (open: boolean) => void; routine: FocusRoutine | null }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setDraft(routine ? {
      name: routine.name, work: String(minutes(routine.workTargetSeconds)),
      short: String(minutes(routine.shortBreakSeconds)), long: String(minutes(routine.longBreakSeconds)),
      every: String(routine.longBreakEveryBlocks),
    } : emptyDraft);
  }, [open, routine]);
  const pending = actions.createRoutine.isPending || actions.updateRoutine.isPending;
  const submit = () => {
    const name = draft.name.trim();
    const work = Number(draft.work); const short = Number(draft.short); const long = Number(draft.long); const every = Number(draft.every);
    if (!name || name.length > 100) return setError('Name this routine (up to 100 characters).');
    if (![work, short, long].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= 10080)) return setError('Timer lengths must be whole minutes from 1 to 10,080.');
    if (!Number.isSafeInteger(every) || every < 1 || every > 1000) return setError('Long break frequency must be from 1 to 1,000 work blocks.');
    const data: RoutineInput = { name, workTargetSeconds: seconds(draft.work), shortBreakSeconds: seconds(draft.short), longBreakSeconds: seconds(draft.long), longBreakEveryBlocks: every };
    const handlers = { onSuccess: () => { notify.ok(routine ? 'Routine updated' : 'Routine created'); onOpenChange(false); }, onError: (e: unknown) => setError(e instanceof Error ? e.message : 'Could not save this routine. Please try again.') };
    if (routine) actions.updateRoutine.mutate({ id: routine.id, data }, handlers);
    else actions.createRoutine.mutate({ data }, handlers);
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle className="font-display text-2xl">{routine ? 'Edit routine' : 'Create a routine'}</DialogTitle><DialogDescription>Choose time blocks that suit your day. These are gentle markers, not deadlines.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div><FieldLabel htmlFor="routine-name">Name</FieldLabel><Input id="routine-name" value={draft.name} maxLength={100} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="A quieter morning" data-testid="input-routine-name" /></div>
        <div className="grid grid-cols-2 gap-3">
          {([['work', 'Work target'], ['short', 'Short break'], ['long', 'Long break']] as const).map(([key, label]) => <div key={key}><FieldLabel htmlFor={`routine-${key}`}>{label} · minutes</FieldLabel><Input id={`routine-${key}`} type="number" min={1} max={10080} step={1} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} data-testid={`input-routine-${key}`} /></div>)}
          <div><FieldLabel htmlFor="routine-every">Long break every</FieldLabel><Input id="routine-every" type="number" min={1} max={1000} step={1} value={draft.every} onChange={(e) => setDraft({ ...draft, every: e.target.value })} data-testid="input-routine-every" /><p className="mt-1 text-[11px] text-muted-foreground">completed work blocks</p></div>
        </div>
        <FormError message={error} />
        <DialogFooter><Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={pending} data-testid="button-save-routine">{pending ? 'Saving…' : routine ? 'Save routine' : 'Create routine'}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function RoutineSelector({ data, value, onChange, testId = 'select-routine', compact = false }: {
  data: TrackerState; value: string; onChange: (id: string) => void; testId?: string; compact?: boolean;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FocusRoutine | null>(null);
  const [deleteId, setDeleteId] = useState('');
  const selected = data.routines.find((r) => r.id === value);
  const remove = () => {
    const routine = data.routines.find((r) => r.id === deleteId);
    if (!routine) return;
    actions.deleteRoutine.mutate({ id: routine.id }, {
      onSuccess: () => { if (value === routine.id) onChange(''); notify.ok('Routine deleted', 'Your time records remain unchanged.'); setDeleteId(''); },
      onError: (e) => notify.fail(e, 'Could not delete routine'),
    });
  };
  return <div className={compact ? 'min-w-0' : 'rounded-xl border border-input/70 bg-card/60 p-3'} data-testid="panel-routine-selector">
    {!compact && <div className="mb-2"><p className="text-sm font-medium">A rhythm, if useful</p><p className="text-xs text-muted-foreground">The work target can guide your timer; the break pattern sets the next break. Nothing here is a rule.</p></div>}
    <div className="flex flex-wrap items-center gap-2">
      <Select value={value || 'none'} onValueChange={(v) => onChange(v === 'none' ? '' : v)}>
        <SelectTrigger className="min-w-[12rem] flex-1" data-testid={testId}><SelectValue placeholder="No routine" /></SelectTrigger>
        <SelectContent><SelectItem value="none">No routine</SelectItem>{data.routines.map((routine) => <SelectItem key={routine.id} value={routine.id}>{routine.name} · {minutes(routine.workTargetSeconds)} min work</SelectItem>)}</SelectContent>
      </Select>
      {selected && <>
        <Button type="button" size="icon" variant="ghost" aria-label={`Edit ${selected.name}`} onClick={() => { setEditing(selected); setDialogOpen(true); }} data-testid={`button-edit-routine-${selected.id}`}><Pencil /></Button>
        <Button type="button" size="icon" variant="ghost" aria-label={`Delete ${selected.name}`} disabled={actions.deleteRoutine.isPending} onClick={() => setDeleteId(selected.id)} data-testid={`button-delete-routine-${selected.id}`}><Trash2 /></Button>
      </>}
      <Button type="button" variant="outline" size={compact ? 'sm' : 'default'} onClick={() => { setEditing(null); setDialogOpen(true); }} data-testid="button-new-routine"><Plus /> New routine</Button>
    </div>
    {selected && <p className="mt-2 text-[11px] text-muted-foreground" data-testid="text-selected-routine">Work {minutes(selected.workTargetSeconds)}m · short break {minutes(selected.shortBreakSeconds)}m · long break {minutes(selected.longBreakSeconds)}m every {selected.longBreakEveryBlocks} blocks · {data.routineProgress.find((p) => p.routineId === selected.id)?.completedBlocks ?? 0} completed</p>}
    {deleteId && <div role="alertdialog" aria-labelledby="delete-routine-title" className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
      <p id="delete-routine-title" className="text-sm font-medium">Delete this routine?</p><p className="mt-1 text-xs text-muted-foreground">Past work and breaks stay recorded; this only removes the routine.</p>
      <div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setDeleteId('')}>Keep routine</Button><Button size="sm" variant="destructive" onClick={remove} disabled={actions.deleteRoutine.isPending} data-testid="button-confirm-delete-routine">{actions.deleteRoutine.isPending ? 'Deleting…' : 'Delete routine'}</Button></div>
    </div>}
    <RoutineDialog open={dialogOpen} onOpenChange={setDialogOpen} routine={editing} />
  </div>;
}
