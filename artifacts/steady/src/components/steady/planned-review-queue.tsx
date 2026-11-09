import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarCheck2, Trash2 } from 'lucide-react';
import {
  getGetCalendarViewQueryKey, getGetTrackerStateQueryKey, useConfirmPlannedSession,
  useDeletePlannedSession, useUpdatePlannedSession, type PlannedSession,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { FieldLabel, FormError } from '@/components/steady/bits';
import { JobSelect } from '@/components/steady/job-bits';
import { useNotify, useTracker, splitLocal } from '@/lib/steady';

type NotePhase = 'before' | 'during' | 'after' | 'legacy';
const notePhases: NotePhase[] = ['before', 'during', 'after', 'legacy'];
const REVIEW_EVENT = 'steady:review-planned-session';

export function requestPlannedReview(id: string) {
  window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: { id } }));
}

function asLocal(value: string) {
  const p = splitLocal(value);
  return `${p.date}T${p.time}`;
}

/** Persistent shell host for the review dialog; there is intentionally no persistent resume control. */
export function PlannedReviewQueue() {
  const query = useTracker();
  const qc = useQueryClient();
  const notify = useNotify();
  const confirm = useConfirmPlannedSession();
  const remove = useDeletePlannedSession();
  const update = useUpdatePlannedSession();
  const plans = useMemo(() => (query.data?.plannedSessions ?? [])
    .filter((p) => p.status === 'needs_review')
    .sort((a, b) => a.start.localeCompare(b.start)), [query.data?.plannedSessions]);
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [jobId, setJobId] = useState('');
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<NotePhase, string>>({ before: '', during: '', after: '', legacy: '' });
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const autoOpened = useRef(false);
  const item: PlannedSession | undefined = plans.find((p) => p.id === selectedId) ?? plans[0];

  useEffect(() => {
    if (!autoOpened.current && plans.length) {
      autoOpened.current = true;
      setSelectedId(plans[0]?.id ?? null);
      setOpen(true);
    }
  }, [plans]);

  useEffect(() => {
    const onRequest = (event: Event) => {
      const id = (event as CustomEvent<{ id: string }>).detail?.id;
      if (id) setSelectedId(id);
      setOpen(true);
    };
    window.addEventListener(REVIEW_EVENT, onRequest);
    return () => window.removeEventListener(REVIEW_EVENT, onRequest);
  }, []);

  useEffect(() => {
    if (!open || !item) return;
    setSelectedId(item.id);
    setJobId(item.jobId);
    setName(item.name);
    setStart(asLocal(item.start));
    setEnd(asLocal(item.end));
    setNoteDrafts(Object.fromEntries(notePhases.map((phase) => [
      phase, (item.noteEntries ?? []).filter((n) => n.phase === phase).map((n) => n.text).join('\n'),
    ])) as Record<NotePhase, string>);
    setError(null);
  }, [item?.id, open]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: getGetTrackerStateQueryKey() });
    void qc.invalidateQueries({ queryKey: getGetCalendarViewQueryKey() });
  };
  const selectNext = (removedId: string) => {
    const next = plans.find((p) => p.id !== removedId);
    if (next) setSelectedId(next.id);
    else setOpen(false);
  };
  const setCalendarPublication = (publishToCalendar: boolean) => {
    if (!item) return;
    update.mutate({ id: item.id, data: { publishToCalendar } }, {
      onSuccess: () => {
        refresh();
        notify.ok(publishToCalendar ? 'Event included in calendars' : 'Event removed from calendars');
      },
      onError: (e) => notify.fail(e, 'Could not update calendar publication'),
    });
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
    confirm.mutate({ id: item.id, data: { jobId, name: name.trim(), start: startIso, end: endIso, noteEntries } }, {
      onSuccess: () => { refresh(); notify.ok('Session saved', 'The planned time is now part of your actual records.'); selectNext(item.id); },
      onError: (e) => setError(e instanceof Error ? e.message : 'Could not save this plan. Try again.'),
    });
  };
  const deleteItem = () => {
    if (!item) return;
    remove.mutate({ id: item.id }, {
      onSuccess: () => { refresh(); notify.ok('Planned item deleted', 'Only this event or occurrence was removed.'); setConfirmDeleteOpen(false); selectNext(item.id); },
      onError: (e) => setError(e instanceof Error ? e.message : 'Could not delete this planned item.'),
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        {item ? <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-display text-2xl font-medium"><CalendarCheck2 className="size-5 text-primary" />A plan to review</DialogTitle>
            <DialogDescription>
              Check what actually happened. Nothing enters your session totals until you save it.
              <span className="mt-1 block text-xs">{plans.length} item{plans.length === 1 ? '' : 's'} waiting · closing leaves it pending</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div><FieldLabel>Job</FieldLabel><JobSelect jobs={query.data?.jobs ?? []} value={jobId} onChange={setJobId} testId="select-review-job" /></div>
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
            <label className="flex items-start gap-3 rounded-lg border border-border px-3 py-3 text-sm" htmlFor="review-publish-calendar">
              <input id="review-publish-calendar" type="checkbox" className="mt-1 accent-primary"
                checked={item.publishToCalendar !== false} disabled={update.isPending}
                onChange={(e) => setCalendarPublication(e.target.checked)} data-testid="checkbox-review-publish-calendar" />
              <span><span className="block font-medium">Publish this event to calendars</span><span className="text-xs text-muted-foreground">This is separate from whether the planned work is saved as an actual session.</span></span>
            </label>
            <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Saving records actual work. Review later or closing this dialog leaves the planned item waiting.</p>
            <FormError message={error} />
          </div>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Button variant="ghost" onClick={() => setOpen(false)} data-testid="button-review-later">Review later</Button>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirmDeleteOpen(true)} disabled={remove.isPending || confirm.isPending} data-testid="button-delete-review">
                <Trash2 />{remove.isPending ? 'Deleting…' : 'Delete planned item'}
              </Button>
              <Button onClick={save} disabled={confirm.isPending || remove.isPending} data-testid="button-save-review">{confirm.isPending ? 'Saving…' : 'Save actual session'}</Button>
            </div>
          </DialogFooter>
        </> : <DialogHeader><DialogTitle className="font-display text-2xl">Review queue clear</DialogTitle><DialogDescription>There are no due plans waiting for review.</DialogDescription></DialogHeader>}
      </DialogContent>
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl">Delete this planned item?</AlertDialogTitle>
            <AlertDialogDescription>“{item?.name}” will be permanently removed. This deletes only this event or occurrence; it will not affect other schedule occurrences or actual session totals.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-keep-pending-plan">Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); deleteItem(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={remove.isPending} data-testid="button-confirm-delete-review">{remove.isPending ? 'Deleting…' : 'Delete planned item'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
