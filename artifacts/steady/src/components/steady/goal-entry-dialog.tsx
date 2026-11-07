import { useEffect, useState } from 'react';
import type { Goal, GoalEntry, Job, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FieldLabel, FormError } from '@/components/steady/bits';
import { errMsg, useNotify, useSteadyActions } from '@/lib/steady';

function toLocalInput(iso: string | undefined): string {
  if (!iso) return '';
  const instant = Date.parse(iso);
  if (!Number.isFinite(instant)) return '';
  return new Date(instant - new Date(instant).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) ? instant.toISOString() : null;
}

export function GoalEntryDialog({
  open, onOpenChange, goal, job, data, entry,
}: {
  open: boolean; onOpenChange: (open: boolean) => void; goal: Goal; job: Job;
  data: TrackerState; entry: GoalEntry | null;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [amount, setAmount] = useState('1');
  const [occurredAt, setOccurredAt] = useState(toLocalInput(new Date().toISOString()));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [keepLinked, setKeepLinked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const session = entry?.sessionId
    ? [...data.sessions, ...(data.activeSession ? [data.activeSession] : [])].find((s) => s.id === entry.sessionId)
    : undefined;

  useEffect(() => {
    if (!open) return;
    setAmount(String(entry?.amount ?? 1));
    setOccurredAt(toLocalInput(entry?.occurredAt ?? new Date().toISOString()));
    setStart(entry?.ownsSession ? toLocalInput(session?.start) : '');
    setEnd(entry?.ownsSession ? toLocalInput(session?.end ?? undefined) : '');
    setKeepLinked(!!entry?.sessionId && !entry.ownsSession);
    setError(null);
  }, [open, entry?.id, entry?.amount, entry?.occurredAt, entry?.ownsSession, session?.id, session?.start, session?.end]);

  const save = () => {
    const n = Number(amount);
    if (goal.kind === 'quantity' && (!Number.isSafeInteger(n) || n < 1 || n > 1_000_000)) {
      setError('Enter a whole amount from 1 to 1,000,000.'); return;
    }
    const occurred = fromLocalInput(occurredAt);
    if (!occurred) { setError('Choose the completion date and time.'); return; }
    const startIso = start ? fromLocalInput(start) : null;
    const endIso = end ? fromLocalInput(end) : null;
    if ((start && !startIso) || (end && !endIso)) { setError('Enter valid start and end times.'); return; }
    if (!!startIso !== !!endIso) { setError('Enter both a start and end, or leave both blank.'); return; }
    if (goal.kind === 'checkbox' && startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
      setError('The end must be after the start.'); return;
    }
    const finalOccurrence = startIso && endIso &&
      (Date.parse(occurred) < Date.parse(startIso) || Date.parse(occurred) > Date.parse(endIso))
      ? startIso
      : occurred;
    const handlers = {
      onSuccess: () => { notify.ok(entry ? 'Completion updated' : 'Completion logged', goal.name); onOpenChange(false); },
      onError: (e: unknown) => setError(errMsg(e)),
    };
    if (entry) {
      const patch: {
        amount?: number; occurredAt?: string; sessionId?: string | null; start?: string | null; end?: string | null;
      } = { amount: goal.kind === 'checkbox' ? 1 : n, occurredAt: finalOccurrence };
      if (keepLinked && entry.sessionId) patch.sessionId = entry.sessionId;
      else if (entry.sessionId && !entry.ownsSession) patch.sessionId = null;
      if (!keepLinked) {
        if (startIso && endIso) { patch.start = startIso; patch.end = endIso; }
        else if (entry.ownsSession) { patch.start = null; patch.end = null; }
      }
      actions.updateGoalEntry.mutate({ id: entry.id, data: patch }, handlers);
    } else {
      actions.createGoalEntry.mutate({
        data: {
          goalId: goal.id, amount: goal.kind === 'checkbox' ? 1 : n,
          occurredAt: startIso && endIso ? startIso : finalOccurrence,
          ...(startIso && endIso ? { start: startIso, end: endIso } : {}),
        },
      }, handlers);
    }
  };

  const pending = actions.createGoalEntry.isPending || actions.updateGoalEntry.isPending;
  const isCheckbox = goal.kind === 'checkbox';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{entry ? 'Edit completion' : 'Log completion'}</DialogTitle>
          <DialogDescription>
            {isCheckbox ? `One checkbox completion for ${goal.name}.` : `Count toward ${goal.name} for ${job.name}.`}
            {' '}Untimed completions do not create calendar events.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          {!isCheckbox && (
            <div>
              <FieldLabel htmlFor="entry-amount">Amount ({goal.quantityUnit})</FieldLabel>
              <Input id="entry-amount" type="number" inputMode="numeric" min={1} max={1_000_000} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-entry-amount" />
            </div>
          )}
          <div>
            <FieldLabel htmlFor="entry-occurred-at">Occurred at</FieldLabel>
            <Input id="entry-occurred-at" type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} data-testid="input-entry-occurred-at" />
          </div>
          {entry?.sessionId && !entry.ownsSession && (
            <label className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 text-sm">
              <input type="checkbox" checked={keepLinked} onChange={(e) => setKeepLinked(e.target.checked)} data-testid="checkbox-entry-session-link" />
              <span>
                <span className="font-medium">Keep linked to the tracked session</span>
                <span className="block text-xs text-muted-foreground">
                  {session ? `The session runs ${new Date(session.start).toLocaleString()}${session.end ? `–${new Date(session.end).toLocaleTimeString()}` : ' (still running)'}.` : 'The linked session was deleted; saving will clear the link.'}
                </span>
              </span>
            </label>
          )}
          {!keepLinked && (
            <div className="space-y-3 rounded-xl border border-input/70 p-3">
              <p className="text-xs text-muted-foreground">
                Add a time range only if you actually spent this time. It creates or updates one tracked session, which is what calendars publish.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div><FieldLabel htmlFor="entry-time-start">Start</FieldLabel><Input id="entry-time-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} data-testid="input-entry-time-start" /></div>
                <div><FieldLabel htmlFor="entry-time-end">End</FieldLabel><Input id="entry-time-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} data-testid="input-entry-time-end" /></div>
              </div>
            </div>
          )}
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? 'Saving…' : entry ? 'Save completion' : 'Log completion'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
