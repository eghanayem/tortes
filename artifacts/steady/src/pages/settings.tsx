import { useUser } from '@clerk/react';
import { CircleUserRound } from 'lucide-react';
import { Link } from 'wouter';
import { HistoryOffer } from '@/components/steady/history-offer';
import { GoogleCalendarPanel, PortabilityPanel } from '@/components/steady/calendar-panel';
import { DeleteAccountPanel } from '@/components/steady/delete-account';
import { ErrorPage, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { browserTimezone, WEEKDAYS, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';

export default function SettingsPage() {
  usePageMeta('Settings', 'Your Tortes account, calendar publishing, exports, reporting week and timezone.');
  const tracker = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const { user } = useUser();
  if (!tracker.data) return tracker.error ? <ErrorPage error={tracker.error} onRetry={() => void tracker.refetch()} /> : <LoadingPage />;
  const weekStartsOn = tracker.data.weekStartsOn ?? 0;
  return (
    <div>
      <PageHeader eyebrow="Good to know" title="Settings & help" />
      <div className="grid max-w-3xl gap-5">
        <Panel title="Reporting week">
          <label htmlFor="week-start" className="mb-2 block text-sm font-medium">Start the week on</label>
          <Select value={String(weekStartsOn)} disabled={actions.updatePreferences.isPending}
            onValueChange={(value) => actions.updatePreferences.mutate({ data: { weekStartsOn: Number(value) } }, {
              onSuccess: () => notify.ok('Week preference saved'),
              onError: (error) => notify.fail(error),
            })}>
            <SelectTrigger id="week-start" className="max-w-xs" data-testid="select-week-start"><SelectValue /></SelectTrigger>
            <SelectContent>{WEEKDAYS.map((day, index) => <SelectItem key={day} value={String(index)}>{day}{index === 0 ? ' (default)' : ''}</SelectItem>)}</SelectContent>
          </Select>
          <p className="mt-3 text-sm text-muted-foreground" aria-live="polite">{actions.updatePreferences.isPending ? 'Saving…' : `Reporting weeks run ${WEEKDAYS[weekStartsOn]} through ${WEEKDAYS[(weekStartsOn + 6) % 7]}.`}</p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Changing this updates weekly reports and calendar-week goals, not recorded session times or anchored custom intervals. Closed goal periods keep their original boundaries. Around a change, shortened goal windows are shown but are not scored once closed; full weeks resume on your chosen day.</p>
        </Panel>
        <Panel title="Timezone">
          <p className="text-sm">Tortes uses your browser’s timezone automatically:</p>
          <p className="mt-2 font-mono text-lg" data-testid="text-timezone">{browserTimezone}</p>
          <p className="mt-2 text-sm text-muted-foreground">Days, weeks, months and checkbox dates are calculated in this zone. Weeks use your selected start day. Sessions that cross midnight or a week boundary are split automatically.</p>
        </Panel>
        <Panel title="Account">
          <p className="text-sm">Signed in as <span className="font-medium" data-testid="text-settings-email">{user?.primaryEmailAddress?.emailAddress ?? user?.fullName ?? 'you'}</span>.</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li>Your records belong to this account and follow you to any device where you sign in.</li>
            <li>Signing out hides them on this device; nothing is deleted.</li>
          </ul>
          <Link href="/account" className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted" data-testid="link-manage-account">
            <CircleUserRound className="size-4" aria-hidden="true" />Manage profile & sign-in
          </Link>
          <div className="mt-4"><HistoryOffer alwaysExplain /></div>
        </Panel>
        <DeleteAccountPanel />
        <GoogleCalendarPanel />
        <PortabilityPanel />
        <Panel title="How time is counted">
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>Clock in starts a timer; clock out saves the session. To take a break, clock out. Breaks aren’t counted.</li>
            <li>Switching ends the current session and starts the next at the same moment, so nothing overlaps.</li>
            <li>Jobs can nest to any depth, and one job can sit inside several parents. Every parent includes its time, and each session is counted once per parent even if it arrives through several paths.</li>
            <li>A job with sub-jobs can be set to grouping only, so time goes to its sub-jobs rather than the job itself.</li>
            <li>Moving a job under a new parent changes future rollups. Saved sessions keep the parent path they were recorded under.</li>
            <li>Only focused jobs count toward goal time. Obligations are logged and shown separately.</li>
            <li>Each goal is judged in its own day, week or month against the same tracked time. Every goal switched on to count is required. Targets never add up: goals of 2h and 3h are both met by 3h.</li>
            <li>Maximums are judged when their period closes. Going over is a suggestion to switch focus, never a penalty. Reference targets are never scored.</li>
            <li>Editing targets affects the current and future periods; closed periods keep their result. Archived goals keep their history and can be restored.</li>
            <li>Days goals count distinct days in a window. A day counts with a manual check-in or enough focused time; a check-in never becomes timer time.</li>
            <li>Custom cadences start from an anchor date and time. Minute and hour windows are exact lengths; calendar day and month windows keep the same local clock time.</li>
            <li>Notes are kept as separate entries in three phases. Before notes are written when you clock in, during notes can be added, edited or removed while the timer runs (save them without stopping), and after notes are added when you clock out. Every phase can be edited later in Sessions.</li>
            <li>Older records that combined before and during notes in one field are shown as Legacy notes (previously combined), never guessed into a phase. Older after notes became after-phase entries.</li>
            <li>Schedules can carry before notes that are copied into each future scheduled entry. Editing a schedule never changes entries it already recorded.</li>
            <li>A session holds at most 100 notes and 50,000 characters in total; one note holds up to 5,000.</li>
            <li>Sessions are labelled by where they came from: timer, entered by hand, or scheduled. Schedules record planned blocks after they end; they don’t detect anything on your devices.</li>
            <li>Archived jobs keep their history and take no new work. Permanent deletion in the archive removes the job’s own sessions, goals, check-ins and schedules; sub-jobs are kept and detached.</li>
            <li>Weekly averages only use completed weeks; the current week is shown on its own.</li>
            <li>Tortes publishes timed sessions and opted-in planned events to connected calendars or iCalendar feeds. External edits never change Tortes, and untimed habit completions stay off calendars.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
