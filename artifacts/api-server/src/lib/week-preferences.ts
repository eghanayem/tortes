import type { Records } from "./tracker-records";
import { dayKey } from "./tracker-time";

// Preference revisions affect open/future goal windows only. On the change
// date a partial transition window is used; fully closed periods keep their
// original boundaries. Reporting weeks always use the current preference.
export function initializeWeekPreference(records: Records, now = Date.now()): void {
  if (records.weekStartsOn !== undefined) {
    records.weekStartHistory ??= [{ effectiveOn: "2000-01-01", day: records.weekStartsOn }];
    return;
  }
  records.weekStartsOn = 0;
  records.weekStartHistory = [
    { effectiveOn: "2000-01-01", day: 1 },
    { effectiveOn: dayKey(now, records.timezone), day: 0 },
  ];
}

export function setWeekPreference(records: Records, day: number, now = Date.now()): void {
  initializeWeekPreference(records, now);
  if (records.weekStartsOn === day) return;
  const effectiveOn = dayKey(now, records.timezone);
  const history = records.weekStartHistory!;
  if (history.at(-1)?.effectiveOn === effectiveOn) history.pop();
  if (history.at(-1)?.day !== day) history.push({ effectiveOn, day });
  records.weekStartsOn = day;
}
