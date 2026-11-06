import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { BudgetProgressStatus } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Dot, Empty, ErrorPage, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { addDays, fmtDay, fmtDur, usePageMeta, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

const STATUS: Record<BudgetProgressStatus, { label: string; tone: string }> = {
  'below-range': { label: 'Below range', tone: 'bg-muted text-muted-foreground' },
  'within-range': { label: 'Within range', tone: 'bg-primary/10 text-primary' },
  'above-range': { label: 'Above range', tone: 'bg-accent text-accent-foreground' },
};

export default function PlanningPage() {
  usePageMeta('Planning', 'Weekly reference ranges per group, actual focused time, and completed-week averages in Steady.');
  const [week, setWeek] = useState<string | undefined>(undefined);
  const q = useTracker(week);

  if (q.isLoading) return <LoadingPage />;
  const data = q.data;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const isCurrent = addDays(data.weekStart, 7) > data.today;
  const lastDay = addDays(data.weekEnd, -1);
  const completedWeeks = data.weekHistory.filter((w) => !w.partial);
  const partial = data.weekHistory.find((w) => w.partial);
  const avg = completedWeeks.length ? completedWeeks.reduce((s, w) => s + w.focusedSeconds, 0) / completedWeeks.length : 0;
  const maxHist = Math.max(1, ...data.weekHistory.map((w) => w.focusedSeconds));
  const maxDay = Math.max(1, ...data.dayTotals.map((d) => d.focusedSeconds + d.obligationSeconds));
  const weekFocused = data.dayTotals.reduce((s, d) => s + d.focusedSeconds, 0);
  const weekObl = data.dayTotals.reduce((s, d) => s + d.obligationSeconds, 0);

  return (
    <div>
      <PageHeader eyebrow={isCurrent ? 'Current week · in progress' : 'Past week'} title="Planning">
        <div className="flex items-center gap-1 rounded-xl border border-card-border bg-card p-1">
          <Button size="icon" variant="ghost" onClick={() => setWeek(addDays(data.weekStart, -7))} aria-label="Previous week" data-testid="button-prev-week"><ChevronLeft /></Button>
          <span className="min-w-40 text-center text-sm font-medium" data-testid="text-week-range">
            {fmtDay(data.weekStart, { month: 'short', day: 'numeric' })} – {fmtDay(lastDay, { month: 'short', day: 'numeric' })}
          </span>
          <Button size="icon" variant="ghost" onClick={() => setWeek(addDays(data.weekStart, 7))} disabled={isCurrent} aria-label="Next week" data-testid="button-next-week"><ChevronRight /></Button>
        </div>
        {!isCurrent && <Button variant="outline" onClick={() => setWeek(undefined)} data-testid="button-this-week">This week</Button>}
      </PageHeader>

      <p className="rise mb-6 max-w-2xl text-sm text-muted-foreground">
        Ranges are references, not quotas. Only focused sessions count toward a group; obligations are shown separately. Going above a range isn’t a problem, and being below one isn’t a debt.
      </p>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Group ranges" className="lg:col-span-2">
          {data.groups.length === 0 ? (
            <Empty title="No groups yet">Create groups with weekly ranges on the Activities page.</Empty>
          ) : (
            <ul className="grid gap-x-8 gap-y-6 md:grid-cols-2">
              {data.groups.map((g) => {
                const b = data.budgets.find((x) => x.groupId === g.id);
                const actual = b?.actualSeconds ?? 0;
                const lo = g.lowerHours * 3600;
                const hi = g.upperHours * 3600;
                const scale = Math.max(hi, actual, 1) * 1.12;
                const st = STATUS[b?.status ?? 'below-range'];
                return (
                  <li key={g.id} data-testid={`budget-${g.id}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="flex items-center gap-2 font-medium"><Dot color={g.color} />{g.name}</span>
                      <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', st.tone)} data-testid={`status-budget-${g.id}`}>{st.label}</span>
                    </div>
                    <div className="relative mt-3 h-3 rounded-full bg-muted">
                      <div className="absolute inset-y-0 rounded-full opacity-25" style={{ left: `${(lo / scale) * 100}%`, width: `${Math.max(0.5, ((hi - lo) / scale) * 100)}%`, backgroundColor: g.color }} />
                      <div className="grow-x absolute inset-y-0 left-0 w-full rounded-full" style={{ transform: `scaleX(${actual / scale})`, backgroundColor: g.color }} />
                    </div>
                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                      <span><span className="font-mono text-sm text-foreground">{fmtDur(actual)}</span> focused</span>
                      <span>range {g.lowerHours}–{g.upperHours}h</span>
                    </div>
                    <div className="mt-1 flex gap-4 text-xs text-muted-foreground">
                      <span>to lower: <span className="font-mono text-foreground">{fmtDur(b?.remainingLowerSeconds ?? lo)}</span></span>
                      <span>to upper: <span className="font-mono text-foreground">{fmtDur(b?.remainingUpperSeconds ?? hi)}</span></span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Days" aside={<span className="text-xs text-muted-foreground">{fmtDur(weekFocused)} focused · {fmtDur(weekObl)} obligations</span>}>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-2 font-medium">Day</th><th className="pb-2 font-medium" /><th className="pb-2 text-right font-medium">Focused</th><th className="pb-2 text-right font-medium">Oblig.</th></tr></thead>
            <tbody>
              {data.dayTotals.map((d) => (
                <tr key={d.date} className={cn('border-t border-border', d.date > data.today && 'opacity-40')}>
                  <td className={cn('py-2', d.date === data.today && 'font-semibold text-primary')}>{fmtDay(d.date)}</td>
                  <td className="w-1/3 px-3"><div className="flex h-1.5 overflow-hidden rounded-full bg-muted"><div className="bg-primary" style={{ width: `${(d.focusedSeconds / maxDay) * 100}%` }} /><div className="bg-chart-2" style={{ width: `${(d.obligationSeconds / maxDay) * 100}%` }} /></div></td>
                  <td className="py-2 text-right font-mono tabular">{fmtDur(d.focusedSeconds)}</td>
                  <td className="py-2 text-right font-mono tabular text-muted-foreground">{fmtDur(d.obligationSeconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Weekly focused time">
          <div className="mb-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-muted/60 p-3">
              <p className="text-xs text-muted-foreground">Completed-week average</p>
              <p className="font-display text-2xl" data-testid="text-week-average">{completedWeeks.length ? fmtDur(avg) : '—'}</p>
              <p className="text-xs text-muted-foreground">{completedWeeks.length} completed week{completedWeeks.length === 1 ? '' : 's'}</p>
            </div>
            <div className="rounded-xl border border-dashed border-input p-3">
              <p className="text-xs text-muted-foreground">Current week (partial)</p>
              <p className="font-display text-2xl" data-testid="text-week-partial">{partial ? fmtDur(partial.focusedSeconds) : '—'}</p>
              <p className="text-xs text-muted-foreground">not included in the average</p>
            </div>
          </div>
          {data.weekHistory.length === 0 ? <Empty title="No history yet" /> : (
            <ul className="space-y-1.5">
              {[...data.weekHistory].sort((a, b) => b.weekStart.localeCompare(a.weekStart)).slice(0, 10).map((w) => (
                <li key={w.weekStart} className="grid grid-cols-[5.5rem_1fr_4rem] items-center gap-3 text-xs">
                  <button className="text-left hover:text-primary" onClick={() => setWeek(w.weekStart)} data-testid={`button-week-${w.weekStart}`}>{fmtDay(w.weekStart, { month: 'short', day: 'numeric' })}{w.partial ? ' *' : ''}</button>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn('h-full', w.partial ? 'bg-primary/40' : 'bg-primary')} style={{ width: `${(w.focusedSeconds / maxHist) * 100}%` }} /></div>
                  <span className="text-right font-mono tabular">{fmtDur(w.focusedSeconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Activities this week" className="lg:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-2 font-medium">Activity</th><th className="pb-2 text-right font-medium">This week</th><th className="pb-2 text-right font-medium">Estimate</th><th className="pb-2 text-right font-medium">Completed-week avg</th><th className="pb-2 text-right font-medium">All time</th></tr></thead>
              <tbody>
                {data.activities.map((a) => {
                  const t = data.activityTotals.find((x) => x.activityId === a.id);
                  if (a.archivedAt && !t?.totalSeconds) return null;
                  const group = data.groups.find((g) => g.id === a.groupId);
                  return (
                    <tr key={a.id} className="border-t border-border" data-testid={`row-activity-total-${a.id}`}>
                      <td className="py-2.5">
                        <span className="flex items-center gap-2 font-medium"><Dot color={a.color} />{a.name}{a.archivedAt && <span className="text-xs font-normal text-muted-foreground">archived</span>}</span>
                        <span className="ml-4.5 text-xs text-muted-foreground">{a.kind === 'obligation' ? 'obligation' : group ? group.name : 'no group'}</span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular">{fmtDur(t?.weekSeconds ?? 0)}</td>
                      <td className="py-2.5 text-right font-mono tabular text-muted-foreground">{a.allocationHours != null ? `${a.allocationHours}h` : '—'}</td>
                      <td className="py-2.5 text-right">
                        <span className="font-mono tabular">{t?.completedWeekCount ? fmtDur(t.completedWeekAverageSeconds) : '—'}</span>
                        <span className="block text-xs text-muted-foreground">n = {t?.completedWeekCount ?? 0} week{t?.completedWeekCount === 1 ? '' : 's'}</span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular text-muted-foreground">{fmtDur(t?.totalSeconds ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Averages use only completed weeks within each activity’s active period. Estimates are optional references you set on the Activities page.</p>
        </Panel>
      </div>
    </div>
  );
}
