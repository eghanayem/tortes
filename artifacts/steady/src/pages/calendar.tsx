import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { addDays, format, isSameDay, parseISO, startOfMonth } from 'date-fns';
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, Pencil, Plus, Trash2, CalendarPlus, CalendarX2 } from 'lucide-react';
import {
  getGetCalendarViewQueryKey, getGetTrackerStateQueryKey, useCreatePlannedSession,
  useDeletePlannedSession, useGetCalendarView, useUpdatePlannedSession, useUpdateScheduleOccurrence,
  type CalendarEntry, type Place, type PlannedSession,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Dot, ErrorPage, FieldLabel, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { JobSelect } from '@/components/steady/job-bits';
import { PlaceEditor } from '@/components/steady/place-editor';
import { browserTimezone, fmtDur, useNotify, usePageMeta, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

const dateKey = (date: Date) => format(date, 'yyyy-MM-dd');
const localInput = (iso: string) => {
  const d = new Date(iso);
  return `${format(d, 'yyyy-MM-dd')}T${format(d, 'HH:mm')}`;
};
const asIso = (value: string) => value ? new Date(value).toISOString() : '';

function EventDialog({ open, onOpenChange, date, jobs, event, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; date: string; jobs: NonNullable<ReturnType<typeof useTracker>['data']>['jobs'];
  event: PlannedSession | null; onSaved: () => void;
}) {
  const create = useCreatePlannedSession();
  const update = useUpdatePlannedSession();
  const [jobId, setJobId] = useState(event?.jobId ?? '');
  const [label, setLabel] = useState(event?.name ?? '');
  const [start, setStart] = useState(event ? localInput(event.start) : `${date}T09:00`);
  const [end, setEnd] = useState(event ? localInput(event.end) : `${date}T10:00`);
  const [notes, setNotes] = useState((event?.noteEntries ?? []).map((n) => n.text).join('\n'));
  const [askForReview, setAskForReview] = useState(event?.askForReview ?? true);
  const [publishToCalendar, setPublishToCalendar] = useState(event?.publishToCalendar ?? true);
  const [location, setLocation] = useState<Place | null | undefined>(event?.location);
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const notify = useNotify();
  const pending = create.isPending || update.isPending;
  useEffect(() => {
    if (!open) return;
    setJobId(event?.jobId ?? '');
    setLabel(event?.name ?? '');
    setStart(event ? localInput(event.start) : `${date}T09:00`);
    setEnd(event ? localInput(event.end) : `${date}T10:00`);
    setNotes((event?.noteEntries ?? []).map((n) => n.text).join('\n'));
    setAskForReview(event?.askForReview ?? true);
    setPublishToCalendar(event?.publishToCalendar ?? true);
    setLocation(event?.location);
    setError(null);
  }, [open, event?.id, date]);
  const save = () => {
    const startIso = asIso(start);
    const endIso = asIso(end);
    if (!jobId || !label.trim()) return setError('Choose a job and give the event a label.');
    if (!startIso || !endIso || new Date(endIso).getTime() <= new Date(startIso).getTime()) return setError('End must be later than start.');
    if (location && (!location.name.trim() || !Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90 || !Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180)) return setError('Finish entering a valid place before saving.');
    const noteEntries = notes.trim() ? [{ id: 'event-note', phase: 'before' as const, text: notes.trim() }] : [];
    const onSuccess = () => {
      void qc.invalidateQueries({ queryKey: getGetTrackerStateQueryKey() });
      onSaved();
      onOpenChange(false);
      notify.ok(event ? 'Planned event updated' : 'Planned event added');
    };
    const onError = (e: unknown) => setError(e instanceof Error ? e.message : 'Could not save this event.');
    const place = location && { ...location, name: location.name.trim(), ...(location.details?.trim() ? { details: location.details.trim() } : { details: undefined }) };
    if (event) update.mutate({ id: event.id, data: { jobId, name: label.trim(), start: startIso, end: endIso, askForReview, publishToCalendar, noteEntries, ...(location === undefined ? { useJobDefaultLocation: true } : { location: place ?? null }) } }, { onSuccess, onError });
    else create.mutate({ data: { jobId, name: label.trim(), start: startIso, end: endIso, askForReview, publishToCalendar, noteEntries, ...(location !== undefined ? { location: place ?? null } : {}) } }, { onSuccess, onError });
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle className="font-display text-2xl font-medium">{event ? 'Edit planned event' : 'Plan an event'}</DialogTitle>
        <DialogDescription>A plan stays separate from tracked time until you review and save it.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div><FieldLabel>Job</FieldLabel><JobSelect jobs={jobs} value={jobId} onChange={setJobId} testId="select-event-job" /></div>
        <div><FieldLabel htmlFor="event-label">Label</FieldLabel><Input id="event-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} placeholder="What was planned?" data-testid="input-event-label" /></div>
        <PlaceEditor value={location} onChange={setLocation} allowInherit inheritedName="job default" idBase="planned-event" disabled={pending} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div><FieldLabel htmlFor="event-start">Start</FieldLabel><Input id="event-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} data-testid="input-event-start" /></div>
          <div><FieldLabel htmlFor="event-end">End</FieldLabel><Input id="event-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} data-testid="input-event-end" /></div>
        </div>
        <div><FieldLabel htmlFor="event-notes">Notes</FieldLabel><Textarea id="event-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} data-testid="input-event-notes" /></div>
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-input p-3 text-sm">
          <input type="checkbox" className="mt-1 accent-primary" checked={askForReview} onChange={(e) => setAskForReview(e.target.checked)} data-testid="checkbox-event-review" />
          <span>Ask me to review this event after it ends. Turn this off to save it automatically.</span>
        </label>
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-input p-3 text-sm">
          <input type="checkbox" className="mt-1 accent-primary" checked={publishToCalendar} onChange={(e) => setPublishToCalendar(e.target.checked)} data-testid="checkbox-event-publish-calendar" />
          <span>Include this event in my connected calendar and subscribed .ics feed. On by default; this setting is only for this event.</span>
        </label>
        <FormError message={error} />
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-event">Cancel</Button>
        <Button onClick={save} disabled={pending} data-testid="button-save-event">{pending ? 'Saving…' : event ? 'Save changes' : 'Add planned event'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export default function CalendarPage() {
  usePageMeta('Calendar', 'See tracked sessions alongside planned events and schedule occurrences.');
  const tracker = useTracker();
  const qc = useQueryClient();
  const notify = useNotify();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(dateKey(new Date()));
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<PlannedSession | null>(null);
  const [deleting, setDeleting] = useState<PlannedSession | null>(null);
  const [cancelling, setCancelling] = useState<CalendarEntry | null>(null);
  const weekStartsOn = tracker.data?.weekStartsOn ?? 0;
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekLabels = [...weekdays.slice(weekStartsOn), ...weekdays.slice(0, weekStartsOn)];
  const params = useMemo(() => ({
    from: dateKey(addDays(startOfMonth(month), -((startOfMonth(month).getDay() - weekStartsOn + 7) % 7))),
    to: dateKey(addDays(startOfMonth(month), 41 - ((startOfMonth(month).getDay() - weekStartsOn + 7) % 7))),
    timezone: browserTimezone,
  }), [month, weekStartsOn]);
  const calendar = useGetCalendarView(params, { query: { queryKey: getGetCalendarViewQueryKey(params) } });
  const deleteMutation = useDeletePlannedSession();
  const updateOccurrence = useUpdateScheduleOccurrence();
  const updatePlan = useUpdatePlannedSession();
  const jobs = tracker.data?.jobs ?? [];
  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const entries = calendar.data?.entries ?? [];
  const selectedEntries = entries.filter((entry) => dateKey(new Date(entry.start)) === selected)
    .sort((a, b) => a.start.localeCompare(b.start));
  const actualEntries = selectedEntries.filter((entry) => entry.entryType === 'session' && entry.status === 'actual');
  const plannedEntries = selectedEntries.filter((entry) => entry.entryType === 'plan');
  const actualSeconds = actualEntries.reduce((sum, entry) => sum + Math.max(0, (new Date(entry.end).getTime() - new Date(entry.start).getTime()) / 1000), 0);
  const planById = useMemo(() => new Map((tracker.data?.plannedSessions ?? []).map((p) => [p.id, p])), [tracker.data?.plannedSessions]);
  const firstDay = startOfMonth(month);
  const offset = (firstDay.getDay() - weekStartsOn + 7) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => addDays(firstDay, i - offset));
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    entries.forEach((entry) => {
      const k = dateKey(new Date(entry.start));
      map.set(k, [...(map.get(k) ?? []), entry]);
    });
    return map;
  }, [entries]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: getGetCalendarViewQueryKey(params) });
    void qc.invalidateQueries({ queryKey: getGetTrackerStateQueryKey() });
  };
  const monthMove = (n: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setMonth(next);
    if (new Date(selected + 'T12:00:00').getMonth() !== next.getMonth() || new Date(selected + 'T12:00:00').getFullYear() !== next.getFullYear()) setSelected(dateKey(next));
  };
  const openNew = () => { setEditing(null); setEditorOpen(true); };
  const openEdit = (entry: CalendarEntry) => {
    const item = entry.plannedSessionId ? planById.get(entry.plannedSessionId) : undefined;
    if (item?.kind === 'event' && item.status === 'planned') { setEditing(item); setEditorOpen(true); }
  };
  const confirmDelete = () => {
    if (!deleting) return;
    deleteMutation.mutate({ id: deleting.id }, {
      onSuccess: () => { refresh(); notify.ok('Planned event deleted'); setDeleting(null); },
      onError: (e) => notify.fail(e, 'Could not delete event'),
    });
  };
  const togglePublication = (entry: CalendarEntry) => {
    if (entry.plannedSessionId) {
      updatePlan.mutate({ id: entry.plannedSessionId, data: { publishToCalendar: !entry.publishToCalendar } }, {
        onSuccess: () => { refresh(); notify.ok(entry.publishToCalendar ? 'Event removed from calendars' : 'Event included in calendars'); },
        onError: (e) => notify.fail(e, 'Could not update calendar publication'),
      });
      return;
    }
    if (entry.scheduleId && entry.occurrenceIndex != null) {
      updateOccurrence.mutate({ id: entry.scheduleId, index: entry.occurrenceIndex, data: { publishToCalendar: !entry.publishToCalendar, cancelled: false } }, {
        onSuccess: () => { refresh(); notify.ok(entry.publishToCalendar ? 'Occurrence removed from calendars' : 'Occurrence included in calendars'); },
        onError: (e) => notify.fail(e, 'Could not update calendar publication'),
      });
    }
  };
  const cancelOccurrence = () => {
    if (!cancelling?.scheduleId || cancelling.occurrenceIndex == null) return;
    if (cancelling.plannedSessionId) {
      deleteMutation.mutate({ id: cancelling.plannedSessionId }, {
        onSuccess: () => { refresh(); notify.ok('Planned occurrence deleted', 'Other occurrences in this schedule are unchanged.'); setCancelling(null); },
        onError: (e) => notify.fail(e, 'Could not delete planned occurrence'),
      });
      return;
    }
    updateOccurrence.mutate({ id: cancelling.scheduleId, index: cancelling.occurrenceIndex, data: { publishToCalendar: cancelling.publishToCalendar, cancelled: true } }, {
      onSuccess: () => { refresh(); notify.ok('Occurrence cancelled', 'Other occurrences in this schedule are unchanged.'); setCancelling(null); },
      onError: (e) => notify.fail(e, 'Could not cancel this occurrence'),
    });
  };

  if (tracker.isLoading || calendar.isLoading) return <LoadingPage />;
  if (!tracker.data) return <ErrorPage error={tracker.error} onRetry={() => tracker.refetch()} />;
  if (!calendar.data) return <ErrorPage error={calendar.error} onRetry={() => calendar.refetch()} />;

  return <div>
    <PageHeader eyebrow="Plans are not records" title="Calendar">
      <Button onClick={openNew} data-testid="button-new-planned-event"><Plus /> Plan an event</Button>
    </PageHeader>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="icon" variant="outline" onClick={() => monthMove(-1)} aria-label="Previous month" data-testid="button-calendar-previous"><ArrowLeft /></Button>
        <h2 className="min-w-36 text-center font-display text-xl font-medium" aria-live="polite">{format(month, 'MMMM yyyy')}</h2>
        <Button size="icon" variant="outline" onClick={() => monthMove(1)} aria-label="Next month" data-testid="button-calendar-next"><ArrowRight /></Button>
        <Button variant="ghost" onClick={() => { const today = dateKey(new Date()); setMonth(startOfMonth(new Date())); setSelected(today); }} data-testid="button-calendar-today">Today</Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>Jump to date</span>
        <Input className="w-auto" type="date" value={selected} onChange={(e) => {
          if (!e.target.value) return;
          setSelected(e.target.value);
          setMonth(startOfMonth(parseISO(e.target.value)));
        }} aria-label="Choose calendar date" data-testid="input-calendar-date" />
      </label>
    </div>

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,.85fr)]">
      <Panel className="p-3 sm:p-5">
        <div className="grid grid-cols-7 border-b border-border pb-2 text-center text-[10px] font-medium uppercase tracking-[.08em] text-muted-foreground sm:text-xs">
          {weekLabels.map((day) => <div key={day} className="py-2">{day}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((day) => {
            const key = dateKey(day);
            const list = eventsByDate.get(key) ?? [];
            const outMonth = day.getMonth() !== month.getMonth();
            const active = key === selected;
            const actualCount = list.filter((e) => e.entryType === 'session' && e.status === 'actual').length;
            const planCount = list.filter((e) => e.entryType === 'plan').length;
            return <button key={key} type="button" onClick={() => {
              setSelected(key);
              if (outMonth) setMonth(startOfMonth(day));
            }}
              aria-pressed={active} aria-label={`${format(day, 'EEEE, MMMM d')}${actualCount ? `, ${actualCount} tracked sessions` : ''}${planCount ? `, ${planCount} plans` : ''}`}
              data-testid={`button-calendar-day-${key}`}
              className={cn('min-h-[66px] border-b border-r border-border/70 p-1 text-left transition-colors sm:min-h-[88px] sm:p-2', active && 'bg-accent ring-1 ring-inset ring-ring/60', outMonth && 'bg-muted/30 text-muted-foreground', 'hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary')}>
              <span className={cn('grid size-6 place-items-center rounded-full text-xs tabular sm:size-7 sm:text-sm', key === dateKey(new Date()) && 'bg-[var(--cobalt)] text-primary-foreground')}>{format(day, 'd')}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                {actualCount > 0 && <i className="size-1.5 rounded-full bg-primary sm:size-2" aria-label={`${actualCount} actual`} />}
                {planCount > 0 && <i className="size-1.5 rounded-full border border-chart-2 bg-chart-2/30 sm:size-2" aria-label={`${planCount} planned`} />}
              </span>
            </button>;
          })}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2"><i className="size-2 rounded-full bg-primary" />Tracked session</span>
          <span className="inline-flex items-center gap-2"><i className="size-2 rounded-full border border-chart-2 bg-chart-2/30" />Planned item</span>
        </div>
      </Panel>

      <div className="space-y-4">
        <Panel className="rise-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">Selected day</p>
              <h3 className="mt-1 font-display text-2xl font-medium">{format(parseISO(selected), 'EEEE, MMMM d')}</h3>
            </div>
            <div className="rounded-xl bg-primary/8 px-3 py-2 text-right">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Tracked time</p>
              <p className="font-mono text-lg tabular text-primary" data-testid="text-calendar-actual-total">{fmtDur(actualSeconds)}</p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Only saved sessions count toward tracked time. Plans and repeating occurrences remain separate until reviewed.</p>
        </Panel>
        <section aria-labelledby="actual-heading">
          <h3 id="actual-heading" className="mb-2 flex items-center gap-2 text-sm font-semibold"><Clock3 className="size-4 text-primary" />Tracked sessions <span className="text-xs font-normal text-muted-foreground">({actualEntries.length})</span></h3>
          {actualEntries.length ? <ul className="space-y-2">{actualEntries.map((entry) => {
            const job = jobById.get(entry.jobId);
            return <li key={entry.id} className="rounded-xl border border-card-border bg-card p-3" data-testid={`card-calendar-actual-${entry.id}`}>
              <div className="flex items-start gap-2"><Dot className="mt-0.5 size-4 shrink-0" color={job?.color ?? '#60736d'} /><div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{entry.name}</p>
                <p className="text-xs text-muted-foreground">{job?.name ?? 'Job'} · {format(new Date(entry.start), 'p')}–{format(new Date(entry.end), 'p')}</p>
                {entry.source === 'scheduled' && <p className="mt-1 text-[10px] uppercase tracking-wide text-primary">Recorded schedule occurrence</p>}
              </div></div>
            </li>;
          })}</ul> : <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">No tracked sessions on this date.</p>}
        </section>
        <section aria-labelledby="plans-heading">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 id="plans-heading" className="flex items-center gap-2 text-sm font-semibold"><CalendarDays className="size-4 text-chart-2" />Planned & repeating <span className="text-xs font-normal text-muted-foreground">({plannedEntries.length})</span></h3>
            <Button size="sm" variant="ghost" onClick={openNew} data-testid="button-add-event-selected"><Plus /> Add</Button>
          </div>
          {plannedEntries.length ? <ul className="space-y-2">{plannedEntries.map((entry) => {
            const job = jobById.get(entry.jobId);
            const plan = entry.plannedSessionId ? planById.get(entry.plannedSessionId) : undefined;
            const isEvent = plan?.kind === 'event';
            return <li key={entry.id} className="rounded-xl border border-chart-2/30 bg-chart-2/5 p-3" data-testid={`card-calendar-plan-${entry.id}`}>
              <div className="flex items-start gap-2"><Dot className="mt-0.5 size-4 shrink-0" color={job?.color ?? '#9c7440'} /><div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-medium">{entry.name}</p><span className="rounded-full bg-chart-2/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-accent-foreground">{entry.source === 'schedule' ? 'Repeating' : 'Planned'}</span></div>
                <p className="text-xs text-muted-foreground">{job?.name ?? 'Job'} · {format(new Date(entry.start), 'p')}–{format(new Date(entry.end), 'p')}</p>
                <p className="mt-1 text-[10px] text-muted-foreground">{entry.status === 'needs_review' ? 'Waiting for review' : entry.status === 'planned' ? 'Not recorded' : entry.status.replace('_', ' ')}</p>
              </div>
                {entry.status === 'planned' && new Date(entry.start).getTime() > Date.now() && <div className="flex flex-wrap items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => togglePublication(entry)} disabled={updateOccurrence.isPending || updatePlan.isPending} aria-label={`${entry.publishToCalendar ? 'Remove' : 'Include'} ${entry.name} ${entry.source === 'schedule' ? 'occurrence' : 'event'} from connected calendars`} data-testid={`button-publish-calendar-${entry.id}`}>
                    {entry.publishToCalendar ? <><CalendarX2 /> Exclude</> : <><CalendarPlus /> Include</>}
                  </Button>
                  {isEvent && plan && <><Button size="icon" variant="ghost" aria-label={`Edit ${plan.name}`} onClick={() => openEdit(entry)} data-testid={`button-edit-planned-${plan.id}`}><Pencil /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${plan.name}`} onClick={() => setDeleting(plan)} data-testid={`button-delete-planned-${plan.id}`}><Trash2 /></Button></>}
                  {entry.scheduleId && entry.occurrenceIndex != null && <Button size="icon" variant="ghost" aria-label={`Cancel only ${entry.name} occurrence`} onClick={() => setCancelling(entry)} data-testid={`button-cancel-occurrence-${entry.id}`}><CalendarX2 /></Button>}
                </div>}
              </div>
            </li>;
          })}</ul> : <p className="rounded-xl border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">No planned events or schedule occurrences on this date.</p>}
        </section>
      </div>
    </div>
    <EventDialog open={editorOpen} onOpenChange={setEditorOpen} date={selected} jobs={jobs} event={editing} onSaved={refresh} />
    <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle className="font-display text-2xl">Delete planned event?</AlertDialogTitle><AlertDialogDescription>“{deleting?.name}” will be removed. It is not a tracked session, and no session total will change.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel data-testid="button-cancel-delete-event">Keep event</AlertDialogCancel><AlertDialogAction onClick={(e) => { e.preventDefault(); confirmDelete(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={deleteMutation.isPending} data-testid="button-confirm-delete-event">{deleteMutation.isPending ? 'Deleting…' : 'Delete event'}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={!!cancelling} onOpenChange={(open) => !open && setCancelling(null)}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle className="font-display text-2xl">Remove this occurrence?</AlertDialogTitle><AlertDialogDescription>“{cancelling?.name}” will be removed from this date only. The recurring schedule and its other occurrences will remain unchanged.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel data-testid="button-keep-occurrence">Keep occurrence</AlertDialogCancel><AlertDialogAction onClick={(e) => { e.preventDefault(); cancelOccurrence(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={updateOccurrence.isPending || deleteMutation.isPending} data-testid="button-confirm-cancel-occurrence">{updateOccurrence.isPending || deleteMutation.isPending ? 'Removing…' : 'Remove occurrence'}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
