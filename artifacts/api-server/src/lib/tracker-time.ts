// Calendar dates are independent of instants. All boundaries use the user's IANA
// timezone, including 23/25-hour DST days; never divide timestamps by 24 hours.
const formatters = new Map<string, Intl.DateTimeFormat>();

export function validTimezone(zone: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }).format(); return true; }
  catch { return false; }
}

export function dayKey(instant: number | string, timezone: string): string {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    });
    formatters.set(timezone, formatter);
  }
  const parts = formatter.formatToParts(new Date(instant));
  const part = (name: string) => parts.find(p => p.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function validDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day;
}

export function monday(day: string): string {
  return startOfWeek(day, 1);
}

export function startOfWeek(day: string, weekStartsOn = 0): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -((weekday - weekStartsOn + 7) % 7));
}

// Binary search the first instant belonging to a local date, handling DST at
// midnight without assuming a fixed UTC offset.
export function midnight(day: string, timezone: string): number {
  const approximate = Date.parse(`${day}T00:00:00Z`);
  let low = approximate - 36 * 3600000;
  let high = approximate + 36 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (dayKey(mid, timezone) < day) low = mid; else high = mid;
  }
  return high;
}

export function overlap(start: number, end: number, from: number, to: number): number {
  return Math.max(0, Math.min(end, to) - Math.max(start, from)) / 1000;
}

export function eachDay(from: string, toInclusive: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= toInclusive; day = addDays(day, 1)) days.push(day);
  return days;
}
