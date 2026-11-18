import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Copy, Download, Link2, RefreshCw, Unplug } from 'lucide-react';
import {
  getGetCalendarStatusQueryKey,
  getListWritableCalendarsQueryKey,
  useAuthorizeGoogleCalendar,
  useDisconnectGoogleCalendar,
  useGetCalendarStatus,
  useListWritableCalendars,
  useRevokeCalendarFeed,
  useRotateCalendarFeed,
  useSyncCalendar,
  useUpdateCalendarSettings,
} from '@workspace/api-client-react';
import { Panel } from '@/components/steady/bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { fmtDateTime, useNotify } from '@/lib/steady';
import { cn } from '@/lib/utils';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

function Seg({ value, onChange, disabled }: { value: 'automatic' | 'manual'; onChange: (v: 'automatic' | 'manual') => void; disabled?: boolean }) {
  return (
    <div className="inline-flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Publishing mode">
      {(['manual', 'automatic'] as const).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} disabled={disabled}
          onClick={() => value !== m && onChange(m)} data-testid={`button-mode-${m}`}
          className={cn('rounded-lg px-4 py-1.5 text-sm capitalize transition-colors', value === m ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {m}
        </button>
      ))}
    </div>
  );
}

export function GoogleCalendarPanel() {
  const qc = useQueryClient();
  const notify = useNotify();
  const status = useGetCalendarStatus({ query: { queryKey: getGetCalendarStatusQueryKey(), refetchInterval: 7000 } });
  const s = status.data;
  const calendars = useListWritableCalendars({ query: { queryKey: getListWritableCalendarsQueryKey(), enabled: !!s?.connected && !s?.needsReauth } });
  const refresh = () => void qc.invalidateQueries({ queryKey: getGetCalendarStatusQueryKey() });
  const authorize = useAuthorizeGoogleCalendar({ mutation: { onSuccess: ({ url }) => window.location.assign(url), onError: (e) => notify.fail(e, 'Could not reach Google') } });
  const update = useUpdateCalendarSettings({ mutation: { onSettled: refresh } });
  const sync = useSyncCalendar({ mutation: { onSettled: refresh } });
  const disconnect = useDisconnectGoogleCalendar({ mutation: { onSettled: () => { refresh(); qc.removeQueries({ queryKey: getListWritableCalendarsQueryKey() }); } } });
  const [since, setSince] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);
  const [confirmBackfill, setConfirmBackfill] = useState(false);
  const [pick, setPick] = useState<string | null>(null);

  if (!s) {
    return (
      <Panel title="Calendar publishing">
        {status.error ? (
          <div className="space-y-3" role="alert">
            <p className="text-sm text-destructive">Could not load calendar publishing settings.</p>
            <Button variant="outline" onClick={() => void status.refetch()}>Retry</Button>
          </div>
        ) : (
          <div className="space-y-2" role="status" aria-live="polite">
            <div className="h-24 animate-pulse rounded-xl bg-muted" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">Loading calendar publishing settings…</p>
          </div>
        )}
      </Panel>
    );
  }

  const save = (data: { mode?: 'automatic' | 'manual'; calendarId?: string }, msg: string) =>
    update.mutate({ data }, { onSuccess: () => { notify.ok(msg); setPick(null); }, onError: (e) => notify.fail(e) });

  const list = calendars.data ?? [];
  const locked = !!s.calendarId;

  return (
    <Panel title="Calendar publishing" aside={s.connected && <span className="rounded-full bg-chart-4/15 px-2.5 py-0.5 text-xs text-chart-4" data-testid="status-calendar-connected">connected</span>}>
      {!s.configured ? (
        <p className="text-sm text-muted-foreground" data-testid="text-calendar-unconfigured">Direct publishing to Google Calendar isn’t set up on this server yet. The .ics download and private feed below still work with compatible calendar apps.</p>
      ) : !s.connected || s.needsReauth ? (
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Direct connection · Google Calendar</p>
          <p className="text-sm">{s.needsReauth ? 'Google needs you to approve access again before Tortes can keep publishing.' : 'Connect your own Google account to write sessions into a calendar you pick. This is separate from how you sign in to Tortes.'}</p>
          {s.calendarName && <p className="text-xs text-muted-foreground">Previous destination: {s.calendarName}. Reconnecting and keeping it reuses the events Tortes already made there.</p>}
          <Button onClick={() => authorize.mutate()} disabled={authorize.isPending} data-testid="button-connect-google"><Link2 /> {authorize.isPending ? 'Opening Google…' : s.needsReauth ? 'Reconnect Google' : 'Connect Google Calendar'}</Button>
          <p className="text-xs text-muted-foreground">You’ll approve access on Google’s own consent page, then come back here.</p>
        </div>
      ) : (
        <div className="space-y-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Direct connection · Google Calendar</p>
          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="cal-pick">Publish into</label>
            {calendars.isLoading ? (
              <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
                <div className="h-9 w-48 animate-pulse rounded-md bg-muted" aria-hidden="true" />
                <span className="text-xs text-muted-foreground">Loading available calendars…</span>
              </div>
            ) : calendars.error ? (
              <Button variant="outline" size="sm" onClick={() => void calendars.refetch()}>Could not load calendars. Retry</Button>
            ) : (
              <Select value={pick ?? s.calendarId ?? undefined} disabled={locked || update.isPending} onValueChange={setPick}>
                <SelectTrigger id="cal-pick" className="max-w-sm" data-testid="select-calendar"><SelectValue placeholder="Choose a writable calendar" /></SelectTrigger>
                <SelectContent>
                  {list.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  {locked && !list.some((c) => c.id === s.calendarId) && <SelectItem value={s.calendarId as string}>{s.calendarName ?? s.calendarId}</SelectItem>}
                </SelectContent>
              </Select>
            )}
            {pick && !locked && (
              <div className="rise mt-3 flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => save({ calendarId: pick }, 'Calendar selected')} disabled={update.isPending} data-testid="button-save-calendar">Use this calendar</Button>
                <span className="text-xs text-muted-foreground">Only sessions from now on publish. Older ones wait for an explicit backfill.</span>
              </div>
            )}
            {locked && <p className="mt-2 text-xs text-muted-foreground">To use a different calendar, disconnect first. Events already published to {s.calendarName ?? 'the old calendar'} stay there.</p>}
          </div>

          {locked && (
            <>
              <div>
                <p className="mb-2 text-sm font-medium">Publishing</p>
                <Seg value={s.mode} disabled={update.isPending} onChange={(m) => save({ mode: m }, m === 'automatic' ? 'Publishing automatically' : 'Publishing only when you sync')} />
                <p className="mt-2 text-xs text-muted-foreground">
                  {s.mode === 'automatic'
                    ? 'Clock-ins appear with a provisional display end, extended while you work; the real end replaces it at clock-out. The provisional time never changes your Tortes record.'
                    : 'Tortes session changes are written when you press Sync now. Edits made directly in Google Calendar to a Tortes event are still restored automatically.'}
                </p>
              </div>

              <div className="grid gap-3 rounded-xl bg-muted/60 p-4 text-sm sm:grid-cols-4" data-testid="status-calendar-sync">
                <div><p className="text-xs text-muted-foreground">Waiting</p><p className="font-mono tabular">{s.pending}</p></div>
                <div><p className="text-xs text-muted-foreground">Errors</p><p className={cn('font-mono tabular', s.errors > 0 && 'text-destructive')}>{s.errors}</p></div>
                <div><p className="text-xs text-muted-foreground">Last synced</p><p className="font-mono text-xs">{s.lastSyncedAt ? fmtDateTime(s.lastSyncedAt) : 'not yet'}</p></div>
                <div data-testid="status-calendar-last-repair"><p className="text-xs text-muted-foreground">Last edit restored</p><p className="font-mono text-xs">{s.lastRepairAt ? fmtDateTime(s.lastRepairAt) : 'none detected'}</p></div>
                {s.publishFrom && <p className="text-xs text-muted-foreground sm:col-span-3">Publishing sessions from {fmtDateTime(s.publishFrom)}.</p>}
                {s.lastError && <p className="flex gap-2 text-xs text-destructive sm:col-span-3"><AlertTriangle className="size-3.5 shrink-0" />{s.lastError}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" disabled={sync.isPending} onClick={() => sync.mutate({ data: {} }, { onSuccess: () => notify.ok('Sync queued', 'Changes usually land within about ten seconds.'), onError: (e) => notify.fail(e) })} data-testid="button-sync-now">
                  <RefreshCw className={cn(sync.isPending && 'animate-spin')} /> {sync.isPending ? 'Queueing sync…' : 'Sync now'}
                </Button>
                <Button variant="ghost" className="text-destructive" onClick={() => setConfirmOff(true)} data-testid="button-disconnect-google"><Unplug /> Disconnect</Button>
              </div>
              <p className="text-xs text-muted-foreground">Automatic publishing and checks for external edits run about every ten seconds while the server is running. After downtime, automatic publishing catches up. An already requested manual sync retries until delivered; switching from automatic to manual cancels unsent automatic work.</p>

              <div className="border-t border-border pt-5">
                <p className="text-sm font-medium">Publish older sessions</p>
                <p className="mt-1 text-xs text-muted-foreground">Optional. Completed sessions since this UTC date are added once. Nothing historical is ever published without this.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Input type="date" value={since} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSince(e.target.value)} className="w-44" data-testid="input-backfill-since" />
                  <Button variant="outline" disabled={!since || sync.isPending} onClick={() => setConfirmBackfill(true)} data-testid="button-backfill">Backfill</Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {s.connected && (!locked || s.needsReauth) && <Button variant="ghost" className="mt-3 text-destructive" onClick={() => setConfirmOff(true)} data-testid="button-disconnect-google"><Unplug /> Disconnect</Button>}
      {s.lastError && (!locked || !s.connected) && <p className="mt-3 text-xs text-destructive" role="alert">{s.lastError}</p>}
      <p className="mt-3 text-xs text-muted-foreground">If Google’s consent app is still in testing, only its listed test users can connect and Google may expire test grants after seven days. Public access can require Google verification.</p>
      {new URLSearchParams(window.location.search).get('calendar') === 'authorization-failed' && <p className="mt-3 text-xs text-destructive" role="alert">Google authorization did not finish. Check that the Calendar API is enabled, this redirect address is registered, and your Google account is allowed as a test user. Then connect again.</p>}
      <p className="mt-5 text-xs leading-relaxed text-muted-foreground">Event titles use “job: label”, or the job name when the label is blank. Notes appear only when present; multiple notes in one phase are numbered, and legacy notes stay labeled as such. Tortes restores its event details after changes made directly in Google Calendar. Calendar-only locations are preserved. Anyone with access to the destination calendar may be able to read your notes.</p>

      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Disconnect Google Calendar?</AlertDialogTitle>
            <AlertDialogDescription>Tortes stops writing and revokes its access. Events already in {s.calendarName ?? 'your calendar'} stay there. Reconnecting the same calendar picks up where it left off; choosing another leaves the old copies behind. Your private feed is unaffected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="button-confirm-disconnect"
              onClick={(e) => { e.preventDefault(); disconnect.mutate(undefined, { onSuccess: () => { setConfirmOff(false); notify.ok('Disconnected', 'Existing events were left in place.'); }, onError: (er) => notify.fail(er) }); }}>
              {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmBackfill} onOpenChange={setConfirmBackfill}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Publish history since {since}?</AlertDialogTitle>
            <AlertDialogDescription>Every completed session from {since} (UTC) onward will be written to {s.calendarName ?? 'your calendar'}, including its notes.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction data-testid="button-confirm-backfill"
              onClick={(e) => { e.preventDefault(); sync.mutate({ data: { since } }, { onSuccess: () => { setConfirmBackfill(false); setSince(''); notify.ok('Backfill queued'); }, onError: (er) => notify.fail(er) }); }}>
              {sync.isPending ? 'Queuing…' : 'Publish history'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}

export function PortabilityPanel() {
  const qc = useQueryClient();
  const notify = useNotify();
  const status = useGetCalendarStatus({ query: { queryKey: getGetCalendarStatusQueryKey(), refetchInterval: 7000 } });
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: getGetCalendarStatusQueryKey() });
  const rotate = useRotateCalendarFeed({ mutation: { onSettled: refresh } });
  const revoke = useRevokeCalendarFeed({ mutation: { onSettled: refresh } });
  const enabled = status.data?.feedEnabled ?? false;

  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { notify.fail('Copy failed. Select the link and copy it manually.'); }
  };

  return (
    <Panel title="Take your records elsewhere">
      <div className="space-y-6">
        <div>
          <p className="text-sm font-medium">Download a snapshot</p>
          <p className="mt-1 text-xs text-muted-foreground">An .ics snapshot of completed sessions as they are right now. Compatible calendar apps can import it; it won’t update later.</p>
          <a href={`${basePath}/api/steady/calendar/export`} download className="mt-3 inline-flex items-center gap-2 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted" data-testid="link-export-ics"><Download className="size-4" /> Download .ics</a>
        </div>
        <div className="border-t border-border pt-5">
          <p className="text-sm font-medium">Private subscription feed</p>
          <p className="mt-1 text-xs text-muted-foreground">A read-only iCalendar feed for apps that support calendar subscriptions. Completed sessions and opted-in planned events are included; corrections, cancellations, and deletions follow when the app refreshes, which can take hours. It works independently of the direct calendar connection. Nothing is imported back.</p>
          {link ? (
            <div className="rise mt-3 space-y-2">
              <div className="flex gap-2">
                <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" data-testid="input-feed-url" />
                <Button variant="outline" size="icon" onClick={() => void copy()} aria-label="Copy link" data-testid="button-copy-feed">{copied ? <Check /> : <Copy />}</Button>
              </div>
              <p className="flex gap-2 rounded-lg bg-accent px-3 py-2 text-xs text-accent-foreground"><AlertTriangle className="size-3.5 shrink-0" />Anyone with this link can read your sessions and notes. It is shown only now; Tortes can’t display it again.</p>
            </div>
          ) : enabled ? (
            <p className="mt-3 text-xs" data-testid="text-feed-active">A feed link is active. For privacy it can’t be shown again; generate a replacement to see a link (the old one stops working).</p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" disabled={rotate.isPending} data-testid="button-rotate-feed"
              onClick={() => rotate.mutate(undefined, { onSuccess: ({ url }) => { setLink(url); notify.ok(enabled ? 'New link made' : 'Feed link created', enabled ? 'The previous link no longer works.' : undefined); }, onError: (e) => notify.fail(e) })}>
              <Link2 /> {rotate.isPending ? 'Generating…' : enabled ? 'Replace link' : 'Create feed link'}
            </Button>
            {enabled && <Button variant="ghost" className="text-destructive" onClick={() => setConfirmRevoke(true)} data-testid="button-revoke-feed">Turn off feed</Button>}
          </div>
        </div>
      </div>
      <AlertDialog open={confirmRevoke} onOpenChange={setConfirmRevoke}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Turn off the feed?</AlertDialogTitle>
            <AlertDialogDescription>The current link stops working for every app subscribed to it. You can create a new one later.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="button-confirm-revoke"
              onClick={(e) => { e.preventDefault(); revoke.mutate(undefined, { onSuccess: () => { setLink(null); setConfirmRevoke(false); notify.ok('Feed turned off'); }, onError: (er) => notify.fail(er) }); }}>
              {revoke.isPending ? 'Turning off…' : 'Turn off'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
