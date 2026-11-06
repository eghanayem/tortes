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
          <p className="mt-2 text-sm text-muted-foreground">Days, weeks (Monday to Sunday) and habit dates are calculated in this zone. Sessions that cross midnight or a week boundary are split automatically.</p>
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
            <li>Focused sessions count toward their group’s range. Obligations are tracked separately.</li>
            <li>A habit day is complete once its linked activity reaches the goal, whatever the number of sessions. Habit time isn’t added on top of planning time.</li>
            <li>Weekly averages only use completed weeks; the current week is shown on its own.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
