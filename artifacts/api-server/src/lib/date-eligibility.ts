import type { Records, Snapshot } from "./tracker-records";
import { requireValue } from "./tracker-records";
import { validDay, dayKey, eachDay, midnight, addDays, overlap } from "./tracker-time";

export type DateEligibility = NonNullable<Snapshot["jobs"][number]["eligibility"]>;
export const ALL_DATES: DateEligibility = {
  weekdays: [0, 1, 2, 3, 4, 5, 6], excludedMonthDays: [], excludedYearDates: [],
};

export function validateEligibility(rules: DateEligibility): void {
  requireValue(rules.weekdays.every(n => Number.isInteger(n) && n >= 0 && n <= 6) &&
    new Set(rules.weekdays).size === rules.weekdays.length, "Select each weekday at most once.");
  requireValue(rules.excludedMonthDays.every(n => Number.isInteger(n) && n >= 1 && n <= 31) &&
    new Set(rules.excludedMonthDays).size === rules.excludedMonthDays.length, "Monthly exclusions must be distinct days from 1 to 31.");
  requireValue(rules.excludedYearDates.every(d => /^\d{2}-\d{2}$/.test(d) && validDay(`2000-${d}`)) &&
    new Set(rules.excludedYearDates).size === rules.excludedYearDates.length,
  "Yearly exclusions must be distinct valid month/day pairs. February 29 is supported.");
}

export function eligibleDate(date: string, rules: DateEligibility = ALL_DATES): boolean {
  return rules.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) &&
    !rules.excludedMonthDays.includes(Number(date.slice(8, 10))) &&
    !rules.excludedYearDates.includes(date.slice(5));
}

// A goal inherits only its own job's default. Hierarchy membership does not
// silently propagate eligibility or combine conflicting parent calendars.
export function goalEligibility(records: Records, goal: Snapshot["goals"][number]): DateEligibility {
  return goal.eligibility ?? records.jobs?.find(j => j.id === goal.jobId)?.eligibility ?? ALL_DATES;
}
export function goalEligibleOn(records: Records, goal: Snapshot["goals"][number], date: string): boolean {
  return eligibleDate(date, goalEligibility(records, goal));
}

export function eligibleSeconds(from: number, to: number, zone: string, rules: DateEligibility): number {
  if (to <= from || !rules.weekdays.length) return 0;
  if (rules.weekdays.length === 7 && !rules.excludedMonthDays.length && !rules.excludedYearDates.length)
    return (to - from) / 1000;
  return eachDay(dayKey(from, zone), dayKey(to - 1, zone)).reduce((n, day) =>
    eligibleDate(day, rules) ? n + overlap(from, to, midnight(day, zone), midnight(addDays(day, 1), zone)) : n, 0);
}
