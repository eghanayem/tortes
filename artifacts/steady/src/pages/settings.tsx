import { PageHeader, Panel } from '@/components/steady/bits';
import { browserTimezone, usePageMeta } from '@/lib/steady';

export default function SettingsPage() {
  usePageMeta('Settings', 'How Steady stores your records in this browser and which timezone it uses.');
  return (
    <div>
      <PageHeader eyebrow="Good to know" title="Settings & help" />
      <div className="grid max-w-3xl gap-5">
        <Panel title="Timezone">
          <p className="text-sm">Steady uses your browser’s timezone automatically:</p>
          <p className="mt-2 font-mono text-lg" data-testid="text-timezone">{browserTimezone}</p>
          <p className="mt-2 text-sm text-muted-foreground">Days, weeks (Monday to Sunday), months and checkbox dates are calculated in this zone. Sessions that cross midnight or a week boundary are split automatically.</p>
        </Panel>
        <Panel title="Where your records live">
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>There is no account. Your records are tied to this browser by a cookie the server sets.</li>
            <li>Another browser, device or private window starts with a separate, empty record.</li>
            <li>Clearing this site’s cookies will disconnect you from your records.</li>
            <li>Steady doesn’t sync across devices, block apps or connect to other services.</li>
          </ul>
        </Panel>
        <Panel title="How time is counted">
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>Clock in starts a timer; clock out saves the session. To take a break, clock out. Breaks aren’t counted.</li>
            <li>Switching ends the current session and starts the next at the same moment, so nothing overlaps.</li>
            <li>Jobs can nest. A parent’s total includes each sub-job session exactly once; direct time is only what was logged on the job itself.</li>
            <li>Moving a job under a new parent changes future rollups. Saved sessions keep the parent path they were recorded under.</li>
            <li>Only focused jobs count toward goal time. Obligations are logged and shown separately.</li>
            <li>Each goal is judged in its own day, week or month against the same tracked time. Targets never add up: with ALL, goals of 2h and 3h need 3h.</li>
            <li>Maximums are judged when their period closes. Going over is a suggestion to switch focus, never a penalty. Reference targets are never scored.</li>
            <li>Editing targets affects the current and future periods; closed periods keep their result. Archived goals keep their history and can be restored.</li>
            <li>Checkbox goals are ticked per day and never turn into time.</li>
            <li>Weekly averages only use completed weeks; the current week is shown on its own.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
