import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { AlertTriangle, CalendarClock, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import type { Job, Place, RecurrenceUnit, Schedule, SessionNote } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NoteListEditor, NotesView, cleanNotes, validateNotes } from '@/components/steady/notes';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dot, ErrorPage, FieldLabel, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { JobSelect } from '@/components/steady/job-bits';
import { PlaceEditor } from '@/components/steady/place-editor';
import {
  UNIT_LABEL, browserTimezone, combineLocal, errMsg, fmtDur, fmtEvery, fmtInZone,
  isTrackable, isoToZoned, splitLocal, zonedToIso,
  useNotify, usePageMeta, useSteadyActions, useTracker,
} from '@/lib/steady';
import { cn } from '@/lib/utils';

type EndMode = 'never' | 'date' | 'datetime';
type Draft = { jobId: string; name: string; date: string; time: string; hours: string; minutes: string; count: string; unit: RecurrenceUnit; endMode: EndMode; endDate: string; endTime: string; askForReview: boolean; publishToCalendar: boolean; noteEntries: SessionNote[]; location: Place | null | undefined };

function ScheduleDialog({ open, onOpenChange, jobs, schedule }: { open: boolean; onOpenChange: (o: boolean) => void; jobs: Job[]; schedule: Schedule | null }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const init = (): Draft => {
    if (schedule) {
      const s = splitLocal(schedule.start);
      const ending = schedule.endsAt ? isoToZoned(schedule.endsAt, schedule.timezone) : null;
      return {
        jobId: schedule.jobId, name: schedule.name, date: s.date, time: s.time,
        hours: String(Math.floor(schedule.durationMinutes / 60)), minutes: String(schedule.durationMinutes % 60),
        count: String(schedule.every.count), unit: schedule.every.unit,
        endMode: schedule.endsOn ? 'date' : ending ? 'datetime' : 'never',
        endDate: schedule.endsOn ?? ending?.date ?? '', endTime: ending?.time ?? '17:00',
        askForReview: schedule.askForReview ?? true,
        publishToCalendar: schedule.publishToCalendar ?? true,
        noteEntries: schedule.noteEntries ?? [],
        location: schedule.location,
      };
    }
    const s = splitLocal(new Date(Date.now() + 3600_000));
    return { jobId: '', name: '', date: s.date, time: `${s.time.slice(0, 2)}:00`, hours: '1', minutes: '0', count: '1', unit: 'week', endMode: 'never', endDate: s.date, endTime: '17:00', askForReview: true, publishToCalendar: true, noteEntries: [], location: undefined };
  };
  const [d, setD] = useState<Draft>(init);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) { setD(init()); setError(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, schedule?.id]);

  const editing = !!schedule;
  const pending = actions.createSchedule.isPending || actions.updateSchedule.isPending;
  const dur = (Number(d.hours) || 0) * 60 + (Number(d.minutes) || 0);
  const countN = Number(d.count);

  const submit = () => {
    const name = d.name.trim();
    if (!name) return setError('Give the schedule a name, like “Tuesday lab”.');
    const noteEntries = cleanNotes(d.noteEntries);
    const nerr = validateNotes(noteEntries);
    if (nerr) return setError(nerr);
    if (d.location && (!d.location.name.trim() || !Number.isFinite(d.location.latitude) || d.location.latitude < -90 || d.location.latitude > 90 || !Number.isFinite(d.location.longitude) || d.location.longitude < -180 || d.location.longitude > 180)) return setError('Finish entering a valid place before saving.');
    let endsOn: string | null = null;
    let endsAt: string | null = null;
    if (d.endMode === 'date') {
      const parsed = new Date(`${d.endDate}T12:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.endDate) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== d.endDate) return setError('Choose a valid final date.');
      endsOn = d.endDate;
    } else if (d.endMode === 'datetime') {
      endsAt = zonedToIso(d.endDate, d.endTime, schedule?.timezone ?? browserTimezone);
      if (!endsAt || isoToZoned(endsAt, schedule?.timezone ?? browserTimezone).date !== d.endDate ||
        isoToZoned(endsAt, schedule?.timezone ?? browserTimezone).time !== d.endTime)
        return setError('That date and time does not exist in this schedule’s timezone. Choose another time.');
    }
    const h = { onSuccess: () => { notify.ok(editing ? 'Schedule updated' : 'Schedule created', editing ? undefined : 'Entries appear after each occurrence ends.'); onOpenChange(false); }, onError: (e: unknown) => setError(errMsg(e)) };
    if (schedule) {
      const locationData = d.location ? { ...d.location, name: d.location.name.trim(), ...(d.location.details?.trim() ? { details: d.location.details.trim() } : { details: undefined }) } : d.location;
      const data = { name, notes: '', noteEntries, endsOn, endsAt, askForReview: d.askForReview, publishToCalendar: d.publishToCalendar,
        ...(d.location === undefined ? { useJobDefaultLocation: true } : { location: locationData }) };
      actions.updateSchedule.mutate({ id: schedule.id, data }, h);
      return;
    }
    if (!d.jobId) return setError('Choose a job.');
    const start = combineLocal(d.date, d.time);
    if (!start) return setError('Enter a start date and time.');
    if (d.date < '2000-01-01') return setError('Schedules can’t start before the year 2000.');
    if (!Number.isFinite(dur) || dur <= 0) return setError('Duration must be longer than zero.');
    if (dur > 525600) return setError('One occurrence can last at most a year.');
    if (!Number.isInteger(countN) || countN < 1 || countN > 10000) return setError('Repeat every 1 to 10,000 units, in whole numbers.');
    actions.createSchedule.mutate({
      data: { jobId: d.jobId, name, start, durationMinutes: Math.round(dur), every: { count: countN, unit: d.unit, anchor: start }, timezone: browserTimezone, endsOn, endsAt, askForReview: d.askForReview, publishToCalendar: d.publishToCalendar, notes: '', noteEntries, ...(d.location !== undefined ? { location: d.location ? { ...d.location, name: d.location.name.trim(), ...(d.location.details?.trim() ? { details: d.location.details.trim() } : { details: undefined }) } : null } : {}) },
    }, h);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{editing ? 'Edit schedule' : 'New schedule'}</DialogTitle>
          <DialogDescription>
            {editing ? 'Change the final occurrence or leave the schedule open-ended. Earlier recorded sessions are never removed. Name and notes still apply only to future entries.' : 'A planned, repeating block that Tortes records for you once each occurrence has ended.'}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div><FieldLabel htmlFor="sch-name">Name</FieldLabel><Input id="sch-name" maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Chem lecture" data-testid="input-schedule-name" /></div>
          {!editing && (
            <>
              <div><FieldLabel>Job</FieldLabel><JobSelect jobs={jobs} value={d.jobId} onChange={(v) => setD({ ...d, jobId: v })} clockInOnly testId="select-schedule-job" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><FieldLabel htmlFor="sch-date">First start</FieldLabel><Input id="sch-date" type="date" min="2000-01-01" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} data-testid="input-schedule-date" /></div>
                <div><FieldLabel htmlFor="sch-time">at</FieldLabel><Input id="sch-time" type="time" value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} data-testid="input-schedule-time" /></div>
              </div>
              <div>
                <FieldLabel>Lasts</FieldLabel>
                <div className="grid grid-cols-[1fr_auto_1fr_auto] items-center gap-2">
                  <Input type="number" min={0} step={1} value={d.hours} onChange={(e) => setD({ ...d, hours: e.target.value })} aria-label="Hours" data-testid="input-schedule-hours" /><span className="text-sm text-muted-foreground">h</span>
                  <Input type="number" min={0} step={1} value={d.minutes} onChange={(e) => setD({ ...d, minutes: e.target.value })} aria-label="Minutes" data-testid="input-schedule-minutes" /><span className="text-sm text-muted-foreground">m</span>
                </div>
              </div>
              <div>
                <FieldLabel>Repeats</FieldLabel>
                <div className="grid grid-cols-[auto_6rem_1fr] items-center gap-2">
                  <span className="text-sm">Every</span>
                  <Input type="number" min={1} max={10000} step={1} value={d.count} onChange={(e) => setD({ ...d, count: e.target.value })} aria-label="Repeat count" data-testid="input-schedule-count" />
                  <Select value={d.unit} onValueChange={(v) => setD({ ...d, unit: v as RecurrenceUnit })}>
                    <SelectTrigger data-testid="select-schedule-unit"><SelectValue /></SelectTrigger>
                    <SelectContent>{(Object.keys(UNIT_LABEL) as RecurrenceUnit[]).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u]}s</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {dur > 0 && Number.isInteger(countN) && countN >= 1 ? <>{fmtDur(dur * 60)}, {fmtEvery({ count: countN, unit: d.unit, anchor: '' })}, counted from the first start. </> : null}
                  Minutes and hours are exact intervals. Calendar days and months keep the same local clock time in {browserTimezone}.
                  If an occurrence would overlap one already recorded, it is skipped and noted, never duplicated.
                </p>
              </div>
            </>
          )}
          <PlaceEditor value={d.location} onChange={(location) => setD({ ...d, location })} allowInherit inheritedName="job default" idBase="schedule-location" disabled={pending} />
          <div className="space-y-2 rounded-xl border border-input bg-muted/20 p-3">
            <div>
              <FieldLabel htmlFor="sch-end-mode">Stop repeating</FieldLabel>
              <Select value={d.endMode} onValueChange={(v) => setD({ ...d, endMode: v as EndMode })}>
                <SelectTrigger id="sch-end-mode" data-testid="select-schedule-ending"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">Never</SelectItem>
                  <SelectItem value="date">After a date</SelectItem>
                  <SelectItem value="datetime">After a date and time</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {d.endMode !== 'never' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="sch-end-date">{d.endMode === 'date' ? 'Last day' : 'Final start cutoff'}</FieldLabel>
                  <Input id="sch-end-date" type="date" min="2000-01-01" value={d.endDate}
                    onChange={(e) => setD({ ...d, endDate: e.target.value })} data-testid="input-schedule-end-date" />
                </div>
                {d.endMode === 'datetime' && (
                  <div>
                    <FieldLabel htmlFor="sch-end-time">At</FieldLabel>
                    <Input id="sch-end-time" type="time" value={d.endTime}
                      onChange={(e) => setD({ ...d, endTime: e.target.value })} data-testid="input-schedule-end-time" />
                  </div>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {d.endMode === 'date'
                ? 'The selected day is included in the schedule’s timezone. A session that starts by then can finish afterward.'
                : d.endMode === 'datetime'
                  ? `No occurrence may start after this time in ${schedule?.timezone ?? browserTimezone}. The final session is allowed to finish afterward.`
                  : 'The schedule keeps repeating until you pause or delete it.'}
            </p>
          </div>
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-input p-3 text-sm">
            <input type="checkbox" className="mt-1 accent-primary" checked={d.askForReview} onChange={(e) => setD({ ...d, askForReview: e.target.checked })} data-testid="checkbox-schedule-review" />
            <span><span className="font-medium">Review occurrences when you return</span><span className="mt-0.5 block text-xs text-muted-foreground">Turn this off to automatically record finished occurrences instead.</span></span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-input p-3 text-sm">
            <input type="checkbox" className="mt-1 accent-primary" checked={d.publishToCalendar} onChange={(e) => setD({ ...d, publishToCalendar: e.target.checked })} data-testid="checkbox-schedule-publish-calendar" />
            <span><span className="font-medium">Include occurrences in connected calendars</span><span className="mt-0.5 block text-xs text-muted-foreground">On by default. Each future occurrence can be changed independently from Calendar.</span></span>
          </label>
          {!editing && (() => { const st = combineLocal(d.date, d.time); return st && new Date(st).getTime() < Date.now() ? (
            <p className="flex items-start gap-1.5 rounded-lg bg-accent/60 px-3 py-2 text-xs text-accent-foreground" data-testid="text-backfill-warning">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              This start is in the past. Saving will backfill a scheduled session for every finished occurrence since then (up to 10,000 per pass), skipping any that overlap existing records.
            </p>) : null; })()}
          <div>
            <FieldLabel>Notes copied into each future entry</FieldLabel>
            <NoteListEditor notes={d.noteEntries} onChange={(n) => setD({ ...d, noteEntries: n })} phases={['before', 'legacy']} addable={['before']} idBase="sch-note" disabled={pending} />
            <p className="mt-1 text-xs text-muted-foreground">Copied as before notes. Entries already recorded keep the notes they were created with.</p>
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-schedule">Cancel</Button>
            <Button type="submit" disabled={pending} data-testid="button-save-schedule">{pending ? 'Saving…' : editing ? 'Save' : 'Create schedule'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function SchedulesPage() {
  usePageMeta('Schedules', 'Repeating planned blocks that Tortes records as sessions after they end.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Schedule | null>(null);
  const [toDelete, setToDelete] = useState<Schedule | null>(null);
  const data = q.data;

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const schedules = [...(data.schedules ?? [])].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.nextStart.localeCompare(b.nextStart));
  const byId = new Map(data.jobs.map((j) => [j.id, j]));
  const anyTrackable = data.jobs.some((j) => isTrackable(data.jobs, j) && j.clockInEnabled !== false);
  const generated = (id: string) => data.sessions.filter((s) => s.scheduleId === id).length;

  const setEnabled = (s: Schedule, enabled: boolean) => {
    const job = byId.get(s.jobId);
    if (enabled && job?.archivedAt) { notify.fail(`Restore ${job.name} from the archive first.`, 'Job is archived'); return; }
    actions.updateSchedule.mutate({ id: s.id, data: { enabled } }, {
      onSuccess: () => notify.ok(enabled ? 'Schedule resumed' : 'Schedule paused', enabled ? 'Only occurrences from now on will be recorded.' : 'Nothing new will be recorded until you resume.'),
      onError: (e) => notify.fail(e),
    });
  };
  const confirmDelete = () => {
    if (!toDelete) return;
    actions.deleteSchedule.mutate({ id: toDelete.id }, {
      onSuccess: () => { notify.ok('Schedule deleted', 'Sessions it already recorded are kept.'); setToDelete(null); },
      onError: (e) => notify.fail(e, 'Could not delete'),
    });
  };

  return (
    <div>
      <PageHeader eyebrow="Planned, then recorded" title="Schedules">
        <Button onClick={() => { setEditing(null); setOpen(true); }} disabled={!anyTrackable} data-testid="button-new-schedule"><Plus /> New schedule</Button>
      </PageHeader>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div>
          {schedules.length === 0 ? (
            <Panel>
              <div className="mx-auto max-w-md py-10 text-center" data-testid="status-schedules-empty">
                <CalendarClock className="mx-auto size-8 text-primary/60" />
                <p className="mt-3 font-display text-3xl">No schedules yet.</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  For the things that happen on a rhythm, like lectures, shifts or a weekly lab, a schedule saves you clocking in each time.
                </p>
                {anyTrackable
                  ? <Button className="mt-5" onClick={() => { setEditing(null); setOpen(true); }} data-testid="button-first-schedule"><Plus /> Create a schedule</Button>
                  : <Link href="/jobs" className="mt-5 inline-block text-sm text-primary hover:underline">Create a job first</Link>}
              </div>
            </Panel>
          ) : (
            <ul className="space-y-3">
              {schedules.map((s) => {
                const job = byId.get(s.jobId);
                const n = generated(s.id);
                return (
                  <li key={s.id} className={cn('rise rounded-2xl border border-card-border bg-card p-4 md:p-5', !s.enabled && 'bg-card/60')} data-testid={`card-schedule-${s.id}`}>
                    <div className="flex flex-wrap items-start gap-3">
                      <span className="mt-1 h-10 w-1 rounded-full" style={{ backgroundColor: job?.color ?? '#999', opacity: s.enabled ? 1 : 0.4 }} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium" data-testid={`text-schedule-name-${s.id}`}>{s.name}</p>
                           <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', s.exhausted ? 'bg-muted text-muted-foreground' : s.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')} data-testid={`status-schedule-${s.id}`}>{s.exhausted ? 'ended' : s.enabled ? 'active' : 'paused'}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          <Link href={`/jobs/${s.jobId}`} className="inline-flex items-center gap-1 hover:text-primary"><Dot color={job?.color ?? '#999'} className="size-2" />{job?.name ?? 'Deleted job'}</Link>
                          {job?.archivedAt && ' (archived)'} · {fmtDur(s.durationMinutes * 60)} {fmtEvery(s.every)}
                          {s.endsOn && <> · through <span data-testid={`text-schedule-ends-${s.id}`}>{s.endsOn}</span></>}
                          {s.endsAt && <> · through <span data-testid={`text-schedule-ends-${s.id}`}>{fmtInZone(s.endsAt, s.timezone)}</span></>}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {s.exhausted ? 'No more occurrences; earlier sessions stay recorded' : s.enabled ? <>Next starts <span className="text-foreground">{fmtInZone(s.nextStart, s.timezone)}</span></> : 'Paused, nothing new is recorded'}
                          {' · '}{n} recorded{s.skipped > 0 && <> · <span className="text-accent-foreground">{s.skipped} skipped</span></>}
                          {s.timezone !== browserTimezone && <> · clock in {s.timezone}</>}
                        </p>
                        {s.lastIssue && (
                          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-accent/50 px-2.5 py-1.5 text-xs text-accent-foreground" data-testid={`text-schedule-issue-${s.id}`}>
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{s.lastIssue}
                          </p>
                        )}
                        {(s.noteEntries ?? []).length > 0 && <div className="mt-2"><NotesView notes={s.noteEntries ?? []} phases={['before', 'legacy']} compact testId={`text-schedule-notes-${s.id}`} /></div>}
                      </div>
                      <div className="flex gap-1">
                        {s.exhausted
                          ? <Button size="sm" variant="outline" disabled data-testid={`button-toggle-schedule-${s.id}`}>Ended</Button>
                          : <Button size="sm" variant="outline" onClick={() => setEnabled(s, !s.enabled)} disabled={actions.updateSchedule.isPending} data-testid={`button-toggle-schedule-${s.id}`}>
                            {s.enabled ? <><Pause /> Pause</> : <><Play /> Resume</>}
                          </Button>}
                        <Button size="icon" variant="ghost" onClick={() => { setEditing(s); setOpen(true); }} aria-label="Edit schedule" data-testid={`button-edit-schedule-${s.id}`}><Pencil /></Button>
                        <Button size="icon" variant="ghost" onClick={() => setToDelete(s)} aria-label="Delete schedule" data-testid={`button-delete-schedule-${s.id}`}><Trash2 /></Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <Panel title="How schedules work" className="rise-1 h-fit">
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>A schedule is a plan you write down. Tortes doesn’t detect devices, apps or locations; it records what you said would happen.</li>
            <li>Each occurrence becomes a session only after its scheduled end, marked as scheduled so it’s never mistaken for a timer.</li>
            <li>If an occurrence would overlap time already recorded, it is skipped and the reason shown here. Nothing is doubled.</li>
            <li>The server catches up after downtime, a large batch at a time, so long gaps fill in over a few refreshes.</li>
            <li>Archiving a job pauses its schedules. Restoring the job does not resume them; you choose when.</li>
            <li>Notes on a schedule are copied as before notes into each entry it records from then on. Editing them never changes entries already recorded; edit those in Sessions.</li>
            <li>Deleting a schedule keeps every session it already recorded. Edit or delete those in Sessions like any other.</li>
          </ul>
        </Panel>
      </div>

      <ScheduleDialog open={open} onOpenChange={setOpen} jobs={data.jobs} schedule={editing} />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Delete “{toDelete?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              No further occurrences will be recorded. The {toDelete ? generated(toDelete.id) : 0} session(s) it already recorded stay in your records. If you only need a break, pause it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-schedule">Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); confirmDelete(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="button-confirm-delete-schedule">
              {actions.deleteSchedule.isPending ? 'Deleting…' : 'Delete schedule'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
