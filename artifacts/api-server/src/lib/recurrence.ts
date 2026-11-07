import type { Records, Snapshot } from "./tracker-records";
import { requireValue } from "./tracker-records";
import { addDays, dayKey, midnight, startOfWeek, validTimezone } from "./tracker-time";

export type Recurrence = NonNullable<Snapshot["goals"][number]["recurrence"]>;
const MINUTE = 60000;
const units = { minute: MINUTE, hour: 60 * MINUTE };
const formatters = new Map<string, Intl.DateTimeFormat>();
function wallParts(instant: number, zone: string): number[] {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    formatters.set(zone, formatter);
  }
  const parts = formatter.formatToParts(new Date(instant));
  return ["year", "month", "day", "hour", "minute", "second"].map(key => Number(parts.find(p => p.type === key)!.value));
}
function wallToInstant(parts: number[], zone: string): number {
  const [y, m, d, h, min, sec] = parts;
  const desired = Date.UTC(y!, m! - 1, d, h, min, sec);
  let result = desired;
  // Calendar recurrences keep local clock time. For nonexistent spring-forward
  // times choose the later instant; ambiguous autumn times choose the earlier.
  const candidates: number[] = [];
  for (let i = 0; i < 5; i++) {
    const p = wallParts(result, zone);
    const actual = Date.UTC(p[0]!, p[1]! - 1, p[2], p[3], p[4], p[5]);
    candidates.push(result);
    if (actual === desired) return result;
    result += desired - actual;
  }
  return Math.max(...candidates.slice(-2));
}
export function validateRecurrence(r: Recurrence, zone: string): void {
  requireValue(validTimezone(zone), "Choose a valid timezone.");
  requireValue(Number.isInteger(r.count) && r.count >= 1 && r.count <= 10000, "Repeat count must be a whole number from 1 to 10,000.");
  requireValue(["minute", "hour", "day", "week", "month"].includes(r.unit), "Choose a recurrence unit.");
  requireValue(Number.isFinite(Date.parse(r.anchor)) && Date.parse(r.anchor) >= Date.UTC(2000, 0, 1),
    "Choose a valid recurrence start in 2000 or later.");
}
export function occurrence(r: Recurrence, index: number, zone: string): number {
  const anchor = Date.parse(r.anchor);
  if (r.unit === "minute" || r.unit === "hour") return anchor + index * r.count * units[r.unit];
  const p = wallParts(anchor, zone);
  const [year, month, day] = p;
  if (r.unit === "month") {
    const date = new Date(Date.UTC(year!, month! - 1 + index * r.count, 1));
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    p[0] = date.getUTCFullYear(); p[1] = date.getUTCMonth() + 1; p[2] = Math.min(day!, last);
  } else {
    const date = new Date(Date.UTC(year!, month! - 1, day! + index * r.count * (r.unit === "week" ? 7 : 1)));
    p[0] = date.getUTCFullYear(); p[1] = date.getUTCMonth() + 1; p[2] = date.getUTCDate();
  }
  return wallToInstant(p, zone);
}
export function recurrenceIndex(r: Recurrence, instant: number, zone: string): number {
  const anchor = Date.parse(r.anchor);
  if (r.unit === "minute" || r.unit === "hour") return Math.floor((instant - anchor) / (r.count * units[r.unit]));
  const a = wallParts(anchor, zone), b = wallParts(instant, zone);
  let index = r.unit === "month" ? Math.floor(((b[0]! - a[0]!) * 12 + b[1]! - a[1]!) / r.count) :
    Math.floor((Date.parse(dayKey(instant, zone)) - Date.parse(dayKey(anchor, zone))) /
      (86400000 * r.count * (r.unit === "week" ? 7 : 1)));
  while (occurrence(r, index, zone) > instant) index--;
  while (occurrence(r, index + 1, zone) <= instant) index++;
  return index;
}
export function goalWindow(goal: Snapshot["goals"][number], instant: number, zone: string, preferences?: Pick<Records, "weekStartsOn" | "weekStartHistory">):
  { start: number; end: number; from: string; to: string; index: number; partial?: boolean; nominalSeconds?: number; nominalStart?: number; nominalEnd?: number } {
  if (goal.recurrence) {
    const index = recurrenceIndex(goal.recurrence, instant, zone);
    const start = occurrence(goal.recurrence, index, zone), end = occurrence(goal.recurrence, index + 1, zone);
    return { start, end, from: new Date(start).toISOString(), to: new Date(end).toISOString(), index, nominalStart: start, nominalEnd: end };
  }
  const date = dayKey(instant, zone);
  let from = date, to = addDays(date, 1);
  let nominalFrom = from, nominalTo = to;
  let partial = false, nominalSeconds: number | undefined;
  if (goal.period === "week") {
    const history = preferences?.weekStartHistory ?? [{ effectiveOn: "2000-01-01", day: preferences?.weekStartsOn ?? 0 }];
    const revision = [...history].reverse().find(v => v.effectiveOn <= date) ?? history[0]!;
    const next = history.find(v => v.effectiveOn > date);
    from = startOfWeek(date, revision.day); to = addDays(from, 7);
    nominalFrom = from; nominalTo = to;
    nominalSeconds = (midnight(to, zone) - midnight(from, zone)) / 1000;
    if (from < revision.effectiveOn) { from = revision.effectiveOn; partial = true; }
    if (next && to > next.effectiveOn) { to = next.effectiveOn; partial = true; }
  }
  if (goal.period === "month") {
    from = `${date.slice(0, 7)}-01`;
    const d = new Date(`${from}T12:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); to = d.toISOString().slice(0, 10);
    nominalFrom = from; nominalTo = to;
  }
  return { start: midnight(from, zone), end: midnight(to, zone), from, to, index: 0, partial, nominalSeconds,
    nominalStart: midnight(nominalFrom, zone), nominalEnd: midnight(nominalTo, zone) };
}
