import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarCheck2, SkipForward } from 'lucide-react';
import { useConfirmPlannedSession, useSkipPlannedSession, getGetCalendarViewQueryKey, getGetTrackerStateQueryKey, type PlannedSession } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldLabel, FormError } from '@/components/steady/bits';
import { JobSelect } from '@/components/steady/job-bits';
import { useNotify, useTracker, splitLocal } from '@/lib/steady';

type NotePhase = 'before' | 'during' | 'after' | 'legacy';
const notePhases: NotePhase[] = ['before', 'during', 'after', 'legacy'];

function asLocal(value: string) {
  const p = splitLocal(value);
  return `${p.date}T${p.time}`;
}

export function PlannedReviewQueue({ compact = false }: { compact?: boolean }) {
  const query = useTracker();
  const qc = useQueryClient();
  const notify = useNotify();
  const confirm = useConfirmPlannedSession();
  const skip = useSkipPlannedSession();
  const plans = useMemo(() => (query.data?.plannedSessions ?? [])
    .filter((p) => p.status === 'needs_review')
    .sort((a, b) => a.start.localeCompare(b.start)), [query.data?.plannedSessions]);
  const [open, setOpen] = useState(false);
  const [jobId, setJobId] = useState('');
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<NotePhase, string>>({
    before: '', during: '', after: '', legacy: '',
  });
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoOpened = useRef(false);
  const item: PlannedSession | undefined = plans[0];

  useEffect(() => {
    if (!autoOpened.current && plans.length) {
      autoOpened.current = true;
      setOpen(true);
    }
  }, [plans.length]);

  useEffect(() => {
    if (!open || !item) return;
    setJobId(item.jobId);
    setName(item.name);
    setStart(asLocal(item.start));
    setEnd(asLocal(item.end));
    setNoteDrafts(Object.fromEntries(notePhases.map((phase) => [
      phase, (item.noteEntries ?? []).filter((n) => n.phase === phase).map((n) => n.text).join('\n'),
    ])) as Record<NotePhase, string>);
    setDontAskAgain(false);
    setError(null);
  }, [item?.id, open]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: getGetTrackerStateQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetCalendarViewQueryKey() });
  };
  const save = () => {
    if (!item) return;
    const startIso = start ? new Date(start).toISOString() : '';
    const endIso = end ? new Date(end).toISOString() : '';
    if (!jobId || !name.trim() || !startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
      setError('Choose a job, label, and a valid time range.');
      return;
    }
    const noteEntries = notePhases.flatMap((phase) => noteDrafts[phase].trim()
      ? [{ id: `review-${item.id}-${phase}`, phase, text: noteDrafts[phase].trim() }]
      : []);
    confirm.mutate({ id: item.id, data: { jobId, name: name.trim(), start: startIso, end: endIso, noteEntries, ...(item.kind === 'schedule' ? { dontAskAgain } : {}) } }, {
      onSuccess: () => { refresh(); notify.ok('Plan recorded', 'It is now part of your tracked sessions.'); },
      onError: (e) => setError(e instanceof Error ? e.message : 'Could not save this plan. Try again.'),
    });
  };
  const skipItem = () => {
    if (!item) return;
    skip.mutate({ id: item.id, data: { expectedStatus: 'needs_review' } }, {
      onSuccess: () => { refresh(); notify.ok('Plan skipped', 'It remains out of your session totals.'); },
      onError: (e) => notify.fail(e, 'Could not skip plan'),
    });
  };
  const jobs = query.data?.jobs ?? [];

  return (
    <>
      <Button
        variant="ghost"
        className={compact ? 'mb-2 w-full justify-start text-sidebar-foreground/80 hover:bg-sidebar-accent' : 'w-full justify-start text-sidebar-foreground/80 hover:bg-sidebar-accent'}
        onClick={() => setOpen(true)}
        aria-label={`Resume plan review, ${plans.length} pending`}
        data-testid="button-resume-plan-review"
      >
        <CalendarCheck2 className="size-4" />
        <span className="ml-2">Resume review</span>
        <span className="ml-auto rounded-full bg-sidebar-primary/20 px-2 py-0.5 text-xs tabular" data-testid="status-review-count">{plans.length}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg" onEscapeKeyDown={() => setOpen(false)}>
          {item ? <>
            <DialogHeader>
              <DialogTitle className="font-display text-2xl font-medium">A plan to review</DialogTitle>
              <DialogDescription>
                {item.kind === 'schedule' ? 'Check what actually happened in this scheduled block. Nothing is recorded until you save.' : 'Check this planned block before adding it to your tracked sessions.'}
                <span className="mt-1 block text-xs">{plans.length} item{plans.length === 1 ? '' : 's'} waiting · oldest first</span>
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div><FieldLabel>Job</FieldLabel><JobSelect jobs={jobs} value={jobId} onChange={setJobId} testId="select-review-job" /></div>
              <div><FieldLabel htmlFor="review-label">Label</FieldLabel><Input id="review-label" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} data-testid="input-review-label" /></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div><FieldLabel htmlFor="review-start">Start</FieldLabel><Input id="review-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} data-testid="input-review-start" /></div>
                <div><FieldLabel htmlFor="review-end">End</FieldLabel><Input id="review-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} data-testid="input-review-end" /></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {notePhases.map((phase) => {
                  const label = phase === 'legacy' ? 'Unclassified notes' : `${phase[0]!.toUpperCase()}${phase.slice(1)} notes`;
                  return <div key={phase}>
                    <FieldLabel htmlFor={`review-notes-${phase}`}>{label}</FieldLabel>
                    <Textarea id={`review-notes-${phase}`} value={noteDrafts[phase]} onChange={(e) => setNoteDrafts((current) => ({ ...current, [phase]: e.target.value }))} maxLength={5000} rows={3} data-testid={`input-review-notes-${phase}`} />
                  </div>;
                })}
              </div>
              {item.kind === 'schedule' && <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-input p-3 text-sm">
                <input type="checkbox" className="mt-1 accent-primary" checked={dontAskAgain} onChange={(e) => setDontAskAgain(e.target.checked)} data-testid="checkbox-review-dont-ask" />
                <span>Don’t ask me again for this schedule. Save future occurrences automatically.</span>
              </label>}
              <FormError message={error} />
            </div>
            <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button variant="ghost" onClick={() => setOpen(false)} data-testid="button-exit-review">Exit review</Button>
              <div className="flex gap-2">
                <Button variant="outline" onClick={skipItem} disabled={skip.isPending || confirm.isPending} data-testid="button-skip-review"><SkipForward /> Skip</Button>
                <Button onClick={save} disabled={confirm.isPending || skip.isPending} data-testid="button-save-review">{confirm.isPending ? 'Saving…' : 'Save session'}</Button>
              </div>
            </DialogFooter>
          </> : <>
            <DialogHeader><DialogTitle className="font-display text-2xl">Review queue clear</DialogTitle><DialogDescription>There are no due plans waiting for review.</DialogDescription></DialogHeader>
            <DialogFooter><Button onClick={() => setOpen(false)} data-testid="button-close-review">Done</Button></DialogFooter>
          </>}
        </DialogContent>
      </Dialog>
    </>
  );
}
