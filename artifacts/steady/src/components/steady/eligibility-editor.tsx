import { useState } from 'react';
import { CalendarOff, Plus, X } from 'lucide-react';
import type { DateEligibility } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MONTHS, MONTH_DAYS, WEEKDAYS, describeEligibility, fmtYearDate, ordinal } from '@/lib/steady';
import { cn } from '@/lib/utils';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Accessible editor for allowed dates: weekday toggles, monthly day exclusions and
 * annual month/day exclusions (Feb 29 included). Shows a plain-language preview.
 */
export function EligibilityEditor({
  value, onChange, idBase, weekStartsOn = 0, disabled,
}: {
  value: DateEligibility; onChange: (v: DateEligibility) => void; idBase: string; weekStartsOn?: number; disabled?: boolean;
}) {
  const [month, setMonth] = useState('1');
  const [day, setDay] = useState('1');
  const order = Array.from({ length: 7 }, (_, i) => (weekStartsOn + i) % 7);
  const maxDay = MONTH_DAYS[Number(month) - 1];
  const dayN = Math.min(Number(day), maxDay);
  const mmdd = `${pad(Number(month))}-${pad(dayN)}`;

  const toggleWd = (d: number) =>
    onChange({ ...value, weekdays: value.weekdays.includes(d) ? value.weekdays.filter((x) => x !== d) : [...value.weekdays, d].sort((a, b) => a - b) });
  const toggleMd = (d: number) =>
    onChange({ ...value, excludedMonthDays: value.excludedMonthDays.includes(d) ? value.excludedMonthDays.filter((x) => x !== d) : [...value.excludedMonthDays, d].sort((a, b) => a - b) });
  const addYear = () => {
    if (value.excludedYearDates.includes(mmdd)) return;
    onChange({ ...value, excludedYearDates: [...value.excludedYearDates, mmdd].sort() });
  };
  const removeYear = (d: string) => onChange({ ...value, excludedYearDates: value.excludedYearDates.filter((x) => x !== d) });

  return (
    <div className="space-y-4 rounded-xl border border-input bg-background/60 p-3.5" data-testid={`editor-eligibility-${idBase}`}>
      <fieldset disabled={disabled}>
        <legend className="mb-1.5 text-xs font-medium">Allowed weekdays</legend>
        <div className="flex flex-wrap gap-1" role="group">
          {order.map((d) => {
            const on = value.weekdays.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} aria-label={WEEKDAYS[d]} onClick={() => toggleWd(d)} data-testid={`toggle-weekday-${idBase}-${d}`}
                className={cn('h-8 min-w-10 rounded-lg border px-2 text-xs font-medium transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input text-muted-foreground line-through decoration-1 hover:bg-muted')}>
                {WEEKDAYS[d].slice(0, 3)}
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex gap-2 text-[11px]">
          <button type="button" className="text-primary hover:underline" onClick={() => onChange({ ...value, weekdays: [0, 1, 2, 3, 4, 5, 6] })} data-testid={`button-weekdays-all-${idBase}`}>All</button>
          <button type="button" className="text-primary hover:underline" onClick={() => onChange({ ...value, weekdays: [1, 2, 3, 4, 5] })} data-testid={`button-weekdays-work-${idBase}`}>Mon to Fri</button>
          <button type="button" className="text-primary hover:underline" onClick={() => onChange({ ...value, weekdays: [0, 6] })} data-testid={`button-weekdays-weekend-${idBase}`}>Weekends</button>
        </div>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend className="mb-1.5 text-xs font-medium">Skip these days of every month</legend>
        <div className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(16,minmax(0,1fr))]" role="group">
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => {
            const off = value.excludedMonthDays.includes(d);
            return (
              <button key={d} type="button" aria-pressed={off} aria-label={`Skip the ${ordinal(d)} of each month`} onClick={() => toggleMd(d)} data-testid={`toggle-monthday-${idBase}-${d}`}
                className={cn('h-7 rounded-md border font-mono text-[11px] tabular transition-colors', off ? 'border-transparent bg-accent text-accent-foreground line-through' : 'border-input/70 hover:bg-muted')}>
                {d}
              </button>
            );
          })}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">Days 29 to 31 only apply in months that have them.</p>
      </fieldset>

      <fieldset disabled={disabled}>
        <legend className="mb-1.5 text-xs font-medium">Skip these dates every year</legend>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="h-8 w-36" aria-label="Month" data-testid={`select-year-month-${idBase}`}><SelectValue /></SelectTrigger>
            <SelectContent>{MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={String(dayN)} onValueChange={setDay}>
            <SelectTrigger className="h-8 w-20" aria-label="Day" data-testid={`select-year-day-${idBase}`}><SelectValue /></SelectTrigger>
            <SelectContent>{Array.from({ length: maxDay }, (_, i) => <SelectItem key={i} value={String(i + 1)}>{i + 1}</SelectItem>)}</SelectContent>
          </Select>
          <Button type="button" size="sm" variant="outline" onClick={addYear} disabled={value.excludedYearDates.includes(mmdd) || value.excludedYearDates.length >= 366} data-testid={`button-add-yeardate-${idBase}`}><Plus /> Skip {fmtYearDate(mmdd)}</Button>
        </div>
        {mmdd === '02-29' && <p className="mt-1 text-[11px] text-muted-foreground">Feb 29 only exists in leap years; other years are unaffected.</p>}
        {value.excludedYearDates.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" data-testid={`list-yeardates-${idBase}`}>
            {value.excludedYearDates.map((d) => (
              <li key={d} className="inline-flex items-center gap-1 rounded-full border border-input bg-card py-0.5 pl-2.5 pr-1 text-xs">
                <CalendarOff className="size-3 text-muted-foreground" />{fmtYearDate(d)}
                <button type="button" onClick={() => removeYear(d)} className="rounded-full p-0.5 hover:bg-muted" aria-label={`Stop skipping ${fmtYearDate(d)}`} data-testid={`button-remove-yeardate-${idBase}-${d}`}><X className="size-3" /></button>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs" aria-live="polite" data-testid={`text-eligibility-preview-${idBase}`}>
        <span className="text-muted-foreground">Counts on: </span><span className="font-medium">{describeEligibility(value)}</span>
        {value.weekdays.length === 0 && <span className="block text-accent-foreground">With no weekdays allowed, no date can earn goal credit.</span>}
      </p>
    </div>
  );
}
