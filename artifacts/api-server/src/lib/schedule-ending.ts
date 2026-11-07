import type { Snapshot } from "./tracker-records";
import { requireValue } from "./tracker-records";
import { validDay, addDays, dayKey, midnight } from "./tracker-time";

type Ending = Pick<NonNullable<Snapshot["schedules"]>[number], "endsOn" | "endsAt" | "start" | "timezone">;

// Recurrence endings limit occurrence starts, not the duration of a session.
// Date-only endings include the complete local date, even on 23/25-hour days.
export function scheduleCutoff(schedule: Ending): number {
  if (schedule.endsOn) return midnight(addDays(schedule.endsOn, 1), schedule.timezone) - 1;
  return schedule.endsAt ? Date.parse(schedule.endsAt) : Infinity;
}
export function validateScheduleEnding(schedule: Ending): void {
  requireValue(!(schedule.endsOn && schedule.endsAt), "Choose an end date or an end date and time, not both.");
  if (schedule.endsOn != null) {
    requireValue(validDay(schedule.endsOn) && schedule.endsOn >= "2000-01-01", "Choose a valid final date in 2000 or later.");
    requireValue(schedule.endsOn >= dayKey(schedule.start, schedule.timezone), "The final date cannot precede the first start.");
  }
  if (schedule.endsAt != null) {
    requireValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(schedule.endsAt) &&
      validDay(schedule.endsAt.slice(0, 10)) && Number.isFinite(Date.parse(schedule.endsAt)),
    "Choose a valid final date and time with a timezone.");
    requireValue(Date.parse(schedule.endsAt) >= Date.parse(schedule.start), "The final time cannot precede the first start.");
  }
}
