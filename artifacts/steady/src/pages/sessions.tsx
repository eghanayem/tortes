import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Activity, Session } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dot, Empty, ErrorPage, FieldLabel, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import {
  errMsg, fmtDay, fmtDur, fmtTime, localYmd, sessionSeconds, toLocalInput, useNotify, usePageMeta, useSteadyActions, useTracker,
} from '@/lib/steady';

type Draft = { activityId: string; start: string; end: string; task: string; notes: string };

function SessionDialog({
  open, onOpenChange, session, activities,
}: { open: boolean; onOpenChange: (o: boolean) => void; session: Session | null; activities: Activity[] }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [error, setError] = useState<string | null>(null);
  const initial = (): Draft => {
    if (session) return { activityId: session.activityId, start: toLocalInput(session.start), end: toLocalInput(session.end ?? new Date()), task: session.task, notes: session.notes };
    const end = new Date();
    const start = new Date(end.getTime() - 60 * 60 * 1000);
    return { activityId: '', start: toLocalInput(start), end: toLocalInput(end), task: '', notes: '' };
  };
  const [d, setD] = useState<Draft>(initial);
  const [lastKey, setLastKey] = useState<string>('');
  const key = `${open}-${session?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) { setD(initial()); setError(null); }
  }

  const options = activities.filter((a) => !a.archivedAt || a.id === d.activityId);
  const startMs = new Date(d.start).getTime();
  const endMs = new Date(d.end).getTime();
  const dur = (endMs - startMs) / 1000;
  const pending = actions.createSession.isPending || actions.updateSession.isPending;

  const submit = () => {
    if (!d.activityId) return setError('Choose an activity.');
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return setError('Enter both a start and an end.');
    if (endMs <= startMs) return setError('End must be after start.');
    if (endMs > Date.now()) return setError('Sessions can’t end in the future.');
    setError(null);
    const data = { activityId: d.activityId, start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), task: d.task.trim(), notes: d.notes.trim() };
    const h = {
      onSuccess: () => { notify.ok(session ? 'Session updated' : 'Session added'); onOpenChange(false); },
      onError: (e: unknown) => setError(errMsg(e)),
    };
    if (session) actions.updateSession.mutate({ id: session.id, data }, h);
    else actions.createSession.mutate({ data }, h);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{session ? 'Edit session' : 'Add a session'}</DialogTitle>
          <DialogDescription>Corrections are normal. Times are in your browser’s timezone.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <FieldLabel>Activity</FieldLabel>
            <Select value={d.activityId} onValueChange={(v) => setD({ ...d, activityId: v })}>
              <SelectTrigger data-testid="select-session-activity"><SelectValue placeholder="Choose an activity" /></SelectTrigger>
              <SelectContent>
                {options.map((a) => (
                  <SelectItem key={a.id} value={a.id}><span className="flex items-center gap-2"><Dot color={a.color} />{a.name}{a.archivedAt ? ' (archived)' : ''}</span></SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><FieldLabel htmlFor="s-start">Start</FieldLabel><Input id="s-start" type="datetime-local" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} data-testid="input-session-start" /></div>
            <div><FieldLabel htmlFor="s-end">End</FieldLabel><Input id="s-end" type="datetime-local" value={d.end} max={toLocalInput(new Date())} onChange={(e) => setD({ ...d, end: e.target.value })} data-testid="input-session-end" /></div>
          </div>
          <p className="text-sm text-muted-foreground">Duration <span className="font-mono text-foreground" data-testid="text-session-duration">{dur > 0 ? fmtDur(dur) : '—'}</span></p>
          <div><FieldLabel htmlFor="s-task">Task</FieldLabel><Input id="s-task" maxLength={500} value={d.task} onChange={(e) => setD({ ...d, task: e.target.value })} placeholder="Optional" data-testid="input-session-task" /></div>
          <div><FieldLabel htmlFor="s-notes">Notes</FieldLabel><Textarea id="s-notes" rows={3} maxLength={5000} value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} placeholder="Optional" data-testid="input-session-notes" /></div>
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-session">Cancel</Button>
          <Button onClick={submit} disabled={pending} data-testid="button-save-session">{pending ? 'Saving…' : 'Save session'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function SessionsPage() {
  usePageMeta('Sessions', 'Review, filter, add, correct and delete your saved Steady sessions.');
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

  const data = q.data;
  const byId = useMemo(() => new Map((data?.activities ?? []).map((a) => [a.id, a])), [data]);

  const groups = useMemo(() => {
    const s = (data?.sessions ?? [])
      .filter((x) => x.end)
      .filter((x) => activityFilter === 'all' || x.activityId === activityFilter)
      .filter((x) => { const day = localYmd(x.start); return (!from || day >= from) && (!to || day <= to); })
      .filter((x) => { const t = search.trim().toLowerCase(); return !t || x.task.toLowerCase().includes(t) || x.notes.toLowerCase().includes(t); })
      .sort((a, b) => b.start.localeCompare(a.start));
    const map = new Map<string, Session[]>();
    for (const x of s) { const k = localYmd(x.start); map.set(k, [...(map.get(k) ?? []), x]); }
    return [...map.entries()];
  }, [data, activityFilter, from, to, search]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const total = groups.reduce((s, [, list]) => s + list.reduce((a, x) => a + sessionSeconds(x.start, x.end), 0), 0);
  const filtered = activityFilter !== 'all' || from || to || search;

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

      <Panel className="mb-5">
        <div className="grid gap-3 md:grid-cols-[1fr_10rem_10rem_1.2fr]">
          <Select value={activityFilter} onValueChange={setActivityFilter}>
            <SelectTrigger data-testid="select-filter-activity"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All activities</SelectItem>
              {data.activities.map((a) => <SelectItem key={a.id} value={a.id}><span className="flex items-center gap-2"><Dot color={a.color} />{a.name}</span></SelectItem>)}
            </SelectContent>
          </Select>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" data-testid="input-filter-from" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" data-testid="input-filter-to" />
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search task or notes" data-testid="input-filter-search" />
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
                        {s.notes && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{s.notes}</p>}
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

      <SessionDialog open={dialogOpen} onOpenChange={setDialogOpen} session={editing} activities={data.activities} />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Delete this session?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && `${byId.get(toDelete.activityId)?.name ?? 'Session'}, ${fmtTime(toDelete.start)} – ${toDelete.end ? fmtTime(toDelete.end) : ''}. `}
              It will be removed from totals, habits and planning. This can’t be undone.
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
