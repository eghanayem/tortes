import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Job, Place, Session, SessionNote } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConflictNotice, NoteListEditor, NotesView, cleanNotes, isConflict, validateNotes } from '@/components/steady/notes';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { JobSelect } from '@/components/steady/job-bits';
import { PlaceEditor } from '@/components/steady/place-editor';
import { Dot, Empty, ErrorPage, FieldLabel, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import {
  browserTimezone, combineLocal, errMsg, fmtDay, fmtDur, fmtTime, jobTree, localYmd, sessionSeconds, splitLocal, useNotify, usePageMeta, useSteadyActions, useTracker,
} from '@/lib/steady';
import { requestPlannedReview } from '@/components/steady/planned-review-queue';

type Draft = { activityId: string; startDate: string; startTime: string; endDate: string; endTime: string; task: string; noteEntries: SessionNote[]; location: Place | null | undefined };

const SOURCE_META: Record<string, { label: string; tone: string }> = {
  timer: { label: 'timer', tone: 'bg-primary/10 text-primary' },
  manual: { label: 'entered by hand', tone: 'bg-secondary text-secondary-foreground' },
  scheduled: { label: 'scheduled', tone: 'bg-chart-3/20 text-foreground' },
};

function SessionDialog({
  open, onOpenChange, session, jobs, sessions,
}: { open: boolean; onOpenChange: (o: boolean) => void; session: Session | null; jobs: Job[]; sessions: Session[] }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [error, setError] = useState<string | null>(null);
  const initial = (): Draft => {
    if (session) {
      const st = splitLocal(session.start); const en = splitLocal(session.end ?? new Date());
       return { activityId: session.activityId, startDate: st.date, startTime: st.time, endDate: en.date, endTime: en.time, task: session.task, noteEntries: session.noteEntries ?? [], location: session.location ?? null };
    }
    const en = splitLocal(new Date());
    const st = splitLocal(new Date(Date.now() - 3600_000));
    return { activityId: '', startDate: en.date, startTime: st.date === en.date ? st.time : '00:00', endDate: en.date, endTime: en.time, task: '', noteEntries: [], location: undefined };
  };
  const [d, setD] = useState<Draft>(initial);
  const [rev, setRev] = useState(0);
  const [conflict, setConflict] = useState(false);
  const latest = session ? sessions.find((x) => x.id === session.id) : undefined;
  const [lastKey, setLastKey] = useState<string>('');
  const key = `${open}-${session?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) { setD(initial()); setError(null); setRev(session?.notesRevision ?? 0); setConflict(false); }
  }

  const orig = session ? { s: splitLocal(session.start), e: session.end ? splitLocal(session.end) : null } : null;
  const startSame = !!orig && orig.s.date === d.startDate && orig.s.time === d.startTime;
  const endSame = !!orig?.e && orig.e.date === d.endDate && orig.e.time === d.endTime;
  // Unchanged fields keep the exact original timestamps so seconds are never truncated.
  const startIso = startSame && session ? session.start : combineLocal(d.startDate, d.startTime);
  const endIso = endSame && session?.end ? session.end : combineLocal(d.endDate, d.endTime);
  const startMs = startIso ? new Date(startIso).getTime() : NaN;
  const endMs = endIso ? new Date(endIso).getTime() : NaN;
  const dur = (endMs - startMs) / 1000;
  const pending = actions.createSession.isPending || actions.updateSession.isPending;
  const archivedJob = session ? jobs.find((j) => j.id === session.activityId && j.archivedAt) : undefined;

  const submit = () => {
    if (!d.activityId) return setError('Choose a job.');
    if (!startIso) return setError('Enter a start date and time.');
    if (!endIso) return setError('Enter an end date and time.');
    if (endMs <= startMs) return setError('End must be after start.');
    if (!endSame && endMs > Date.now() + 60_000) return setError('Sessions can’t end in the future.');
    const noteEntries = cleanNotes(d.noteEntries);
    const nerr = validateNotes(noteEntries);
    if (nerr) return setError(nerr);
    setError(null);
    const place = d.location;
    if (place && (!place.name.trim() || !Number.isFinite(place.latitude) || place.latitude < -90 || place.latitude > 90 || !Number.isFinite(place.longitude) || place.longitude < -180 || place.longitude > 180))
      return setError('Finish entering a valid place, or clear it before saving.');
    const data = {
      activityId: d.activityId, start: startIso, end: endIso, task: d.task.trim(), notes: '', noteEntries,
      ...(place === undefined ? { useJobDefaultLocation: true } : {
        location: place ? { ...place, name: place.name.trim(), ...(place.details?.trim() ? { details: place.details.trim() } : { details: undefined }) } : null,
      }),
    };
    const h = {
      onSuccess: () => { notify.ok(session ? 'Session updated' : 'Session added'); onOpenChange(false); },
      onError: (e: unknown) => { if (session && isConflict(e)) setConflict(true); else setError(errMsg(e)); },
    };
    if (session) actions.updateSession.mutate({ id: session.id, data: { ...data, expectedNotesRevision: rev } }, h);
    else actions.createSession.mutate({ data }, h);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{session ? 'Edit session' : 'Add a session'}</DialogTitle>
          <DialogDescription>Corrections are normal. Any past date works, even before the job existed. Times are in {browserTimezone}.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div>
            <FieldLabel>Job</FieldLabel>
            <JobSelect jobs={jobs} value={d.activityId} onChange={(v) => setD({ ...d, activityId: v })} includeArchivedId={session?.activityId} testId="select-session-activity" />
            {archivedJob && d.activityId === archivedJob.id && <p className="mt-1 text-xs text-muted-foreground">This job is archived. You can correct this saved session, but not add new ones to it.</p>}
          </div>
          <div className="grid grid-cols-[1fr_7rem] gap-2">
            <div><FieldLabel htmlFor="s-start-date">Start date</FieldLabel><Input id="s-start-date" type="date" value={d.startDate} onChange={(e) => setD({ ...d, startDate: e.target.value, endDate: d.endDate < e.target.value ? e.target.value : d.endDate })} data-testid="input-session-start-date" /></div>
            <div><FieldLabel htmlFor="s-start-time">Time</FieldLabel><Input id="s-start-time" type="time" value={d.startTime} onChange={(e) => setD({ ...d, startTime: e.target.value })} data-testid="input-session-start-time" /></div>
            <div><FieldLabel htmlFor="s-end-date">End date</FieldLabel><Input id="s-end-date" type="date" value={d.endDate} onChange={(e) => setD({ ...d, endDate: e.target.value })} data-testid="input-session-end-date" /></div>
            <div><FieldLabel htmlFor="s-end-time">Time</FieldLabel><Input id="s-end-time" type="time" value={d.endTime} onChange={(e) => setD({ ...d, endTime: e.target.value })} data-testid="input-session-end-time" /></div>
          </div>
          <p className="text-sm text-muted-foreground">Duration <span className="font-mono text-foreground" data-testid="text-session-duration">{dur > 0 ? fmtDur(dur) : '—'}</span></p>
          <div><FieldLabel htmlFor="s-task">Session label</FieldLabel><Input id="s-task" maxLength={500} value={d.task} onChange={(e) => setD({ ...d, task: e.target.value })} placeholder="Optional, e.g. Problem set 4" data-testid="input-session-task" /></div>
          <PlaceEditor value={d.location} onChange={(location) => setD({ ...d, location })} allowInherit inheritedName="current job default" idBase="session-location" disabled={pending} />
          <div>
            <FieldLabel>Notes</FieldLabel>
            <NoteListEditor notes={d.noteEntries} onChange={(n) => setD({ ...d, noteEntries: n })} phases={['before', 'during', 'after', 'legacy']} addable={['before', 'during', 'after']} idBase="s-note" disabled={pending} />
          </div>
          {conflict && <ConflictNotice
            onReload={() => { setD({ ...d, noteEntries: latest?.noteEntries ?? [] }); setRev(latest?.notesRevision ?? 0); setConflict(false); }}
            onKeep={() => { setRev(latest?.notesRevision ?? 0); setConflict(false); }} />}
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-session">Cancel</Button>
            <Button type="submit" disabled={pending} data-testid="button-save-session">{pending ? 'Saving…' : 'Save session'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function SessionsPage() {
  usePageMeta('Sessions', 'Review, filter, add, correct and delete your saved Tortes sessions.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const [activityFilter, setActivityFilter] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Session | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Session | null>(null);
  const handledSessionId = useRef<string | null>(null);

  const data = q.data;
  const byId = useMemo(() => new Map((data?.jobs ?? []).map((a) => [a.id, a])), [data]);
  const linkedSessionId = new URLSearchParams(window.location.search).get('sessionId');

  useEffect(() => {
    if (!linkedSessionId || !data || handledSessionId.current === linkedSessionId) return;
    handledSessionId.current = linkedSessionId;
    const session = data.sessions.find((item) => item.id === linkedSessionId && !!item.end);
    if (session) {
      setEditing(session);
      setDialogOpen(true);
    }
  }, [data, linkedSessionId]);

  const groups = useMemo(() => {
    const s = (data?.sessions ?? [])
      .filter((x) => x.end)
      .filter((x) => activityFilter === 'all' || x.activityId === activityFilter)
      .filter((x) => { const day = localYmd(x.start); return (!from || day >= from) && (!to || day <= to); })
      .filter((x) => { const t = search.trim().toLowerCase(); return !t || x.task.toLowerCase().includes(t) || (x.noteEntries ?? []).some((n) => n.text.toLowerCase().includes(t)) || x.notes.toLowerCase().includes(t) || (x.afterNotes ?? '').toLowerCase().includes(t); })
      .sort((a, b) => b.start.localeCompare(a.start));
    const map = new Map<string, Session[]>();
    for (const x of s) { const k = localYmd(x.start); map.set(k, [...(map.get(k) ?? []), x]); }
    return [...map.entries()];
  }, [data, activityFilter, from, to, search]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const total = groups.reduce((s, [, list]) => s + list.reduce((a, x) => a + sessionSeconds(x.start, x.end), 0), 0);
  const filtered = activityFilter !== 'all' || from || to || search;
  const pendingPlans = (data.plannedSessions ?? [])
    .filter((plan) => plan.status === 'needs_review')
    .sort((a, b) => a.start.localeCompare(b.start));

  const confirmDelete = () => {
    if (!toDelete) return;
    actions.deleteSession.mutate({ id: toDelete.id }, {
      onSuccess: () => { notify.ok('Session deleted'); setToDelete(null); },
      onError: (e) => notify.fail(e, 'Could not delete'),
    });
  };

  return (
    <div>
      <PageHeader eyebrow="Your records" title="Sessions">
        <Button onClick={() => { setEditing(null); setDialogOpen(true); }} data-testid="button-add-session"><Plus /> Add session</Button>
      </PageHeader>

      <section className="mb-5" aria-labelledby="needs-review-heading">
        <Panel className="border-chart-2/35 bg-chart-2/5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">Planned time · not yet recorded</p>
              <h2 id="needs-review-heading" className="mt-1 flex items-center gap-2 font-display text-2xl font-medium">
                <CalendarCheck2 className="size-5 text-chart-2" />Needs review
                <span className="rounded-full bg-chart-2/15 px-2 py-0.5 font-sans text-xs font-medium tabular">{pendingPlans.length}</span>
              </h2>
              <p className="mt-1 max-w-xl text-sm text-muted-foreground">These plans stay outside actual session totals until you confirm what happened.</p>
            </div>
          </div>
          {pendingPlans.length ? (
            <ul className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-card-border bg-card">
              {pendingPlans.map((plan) => {
                const job = byId.get(plan.jobId);
                return <li key={plan.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid={`row-pending-plan-${plan.id}`}>
                  <span className="h-8 w-1 rounded-full" style={{ backgroundColor: job?.color ?? '#9b8c72' }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{plan.name}</p>
                    <p className="text-xs text-muted-foreground">{job?.name ?? 'Unknown job'} · {fmtDay(localYmd(plan.start), { weekday: 'short', month: 'short', day: 'numeric' })} · {fmtTime(plan.start)}–{fmtTime(plan.end)}</p>
                    <span className="mt-1 inline-block rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">{plan.kind === 'schedule' ? 'repeating occurrence' : 'planned event'}</span>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => requestPlannedReview(plan.id)} data-testid={`button-review-plan-${plan.id}`}>Review</Button>
                </li>;
              })}
            </ul>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-border bg-card/70 px-4 py-4 text-sm text-muted-foreground" data-testid="status-no-pending-reviews">Nothing waiting. Due plans will stay here until you review or delete them.</p>
          )}
        </Panel>
      </section>

      <Panel className="mb-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_10rem_10rem_1.2fr]">
          <Select value={activityFilter} onValueChange={setActivityFilter}>
            <SelectTrigger data-testid="select-filter-activity"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All jobs</SelectItem>
              {jobTree(data.jobs, true, true).map(({ job: a, depth }) => <SelectItem key={a.id} value={a.id}><span className="flex items-center gap-2" style={{ paddingLeft: depth * 12 }}><Dot color={a.color} />{a.name}{a.archivedAt ? ' (archived)' : ''}</span></SelectItem>)}
            </SelectContent>
          </Select>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" data-testid="input-filter-from" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" data-testid="input-filter-to" />
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search labels or notes" data-testid="input-filter-search" />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span data-testid="text-filtered-total">{groups.reduce((n, [, l]) => n + l.length, 0)} sessions · {fmtDur(total)}</span>
          {filtered && <button className="text-primary hover:underline" onClick={() => { setActivityFilter('all'); setFrom(''); setTo(''); setSearch(''); }} data-testid="button-clear-filters">Clear filters</button>}
        </div>
      </Panel>

      {groups.length === 0 ? (
        <Empty title={filtered ? 'No sessions match' : 'No sessions yet'}>
          {filtered ? 'Try widening the filters.' : 'Clock in from Today, or add a past session by hand.'}
        </Empty>
      ) : (
        <div className="space-y-6">
          {groups.map(([day, list]) => (
            <section key={day} className="rise">
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h3 className="font-display text-lg">{fmtDay(day, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
                <span className="font-mono text-xs tabular text-muted-foreground">{fmtDur(list.reduce((a, x) => a + sessionSeconds(x.start, x.end), 0))}</span>
              </div>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-card-border bg-card">
                {list.map((s) => {
                  const a = byId.get(s.activityId);
                  return (
                    <li key={s.id} className="group flex items-start gap-4 px-4 py-3" data-testid={`row-session-${s.id}`}>
                      <span className="mt-1 h-9 w-1 rounded-full" style={{ backgroundColor: a?.color ?? '#999' }} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-medium">{a?.name ?? 'Unknown'}</span>
                          {s.kind === 'obligation' && <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">obligation</span>}
                          {s.task && <span className="truncate text-sm text-muted-foreground">{s.task}</span>}
                        </div>
                        <p className="font-mono text-xs tabular text-muted-foreground">{fmtTime(s.start)} – {s.end ? fmtTime(s.end) : ''}</p>
                        {s.source && SOURCE_META[s.source] && <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium ${SOURCE_META[s.source].tone}`} data-testid={`status-source-${s.id}`}>{SOURCE_META[s.source].label}{s.source === 'scheduled' && s.scheduleId && !(data.schedules ?? []).some((x) => x.id === s.scheduleId) ? ' · schedule deleted' : ''}</span>}
                        {(s.noteEntries ?? []).length > 0 && <div className="mt-2"><NotesView notes={s.noteEntries ?? []} compact testId={`text-session-notes-${s.id}`} /></div>}
                      </div>
                      <span className="font-mono text-sm tabular">{fmtDur(sessionSeconds(s.start, s.end))}</span>
                      <div className="flex gap-1 md:opacity-0 md:transition-opacity md:group-hover:opacity-100">
                        <Button size="icon" variant="ghost" onClick={() => { setEditing(s); setDialogOpen(true); }} aria-label="Edit" data-testid={`button-edit-session-${s.id}`}><Pencil /></Button>
                        <Button size="icon" variant="ghost" onClick={() => setToDelete(s)} aria-label="Delete" data-testid={`button-delete-session-${s.id}`}><Trash2 /></Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <SessionDialog open={dialogOpen} onOpenChange={setDialogOpen} session={editing} jobs={data.jobs} sessions={data.sessions} />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Delete this session?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && `${byId.get(toDelete.activityId)?.name ?? 'Session'}, ${fmtTime(toDelete.start)} – ${toDelete.end ? fmtTime(toDelete.end) : ''}. `}
              It will be removed from totals, goals and planning. If it was published to a connected calendar, that event is removed at the next automatic or manual sync, and subscribed feeds drop it when the calendar app next refreshes. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmDelete(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="button-confirm-delete">
              {actions.deleteSession.isPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
