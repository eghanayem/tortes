import { Link } from 'wouter';
import type { Job, JobReport } from '@workspace/api-client-react';
import { Dot } from '@/components/steady/bits';
import { fmtDur, fmtPct } from '@/lib/steady';
import { cn } from '@/lib/utils';

const SOURCE_LABEL: Record<string, string> = {
  explicit: 'from this job’s own selected time target',
  children: 'summed from sub-job targets, each counted once',
  none: 'no time target here or below',
};

function diffPts(actual: number | null, planned: number | null): { text: string; tone: string } {
  if (actual == null || planned == null) return { text: 'unavailable', tone: 'text-muted-foreground' };
  const d = Math.round((actual - planned) * 10) / 10;
  if (d === 0) return { text: '0 pts', tone: 'text-muted-foreground' };
  return { text: `${d > 0 ? '+' : ''}${d} pts`, tone: d > 0 ? 'text-accent-foreground' : 'text-primary' };
}

/** Planned vs actual weekly allocation for one job: its direct row plus immediate children. */
export function AllocationTable({ report, jobs, compact = false }: { report: JobReport; jobs: Job[]; compact?: boolean }) {
  const rows = report.allocations ?? [];
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const planned = report.plannedWeekSeconds ?? null;
  const source = report.planSource ?? 'none';

  return (
    <div data-testid={`allocation-${report.jobId}`}>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
        <span><span className="text-xs text-muted-foreground">Actual this week </span><span className="font-mono tabular">{fmtDur(report.weekSeconds)}</span></span>
        <span>
          <span className="text-xs text-muted-foreground">Planned per week </span>
          <span className="font-mono tabular" data-testid={`text-planned-${report.jobId}`}>{planned != null ? fmtDur(planned) : 'unavailable'}</span>
        </span>
        <span className="text-xs text-muted-foreground">{SOURCE_LABEL[source] ?? source}</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No sub-jobs or direct time to split yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="pb-2 font-medium">Part</th>
                <th className="pb-2 font-medium">Planned · actual share</th>
                <th className="pb-2 text-right font-medium">Difference</th>
                <th className="pb-2 text-right font-medium">Time</th>
                {!compact && <th className="pb-2 text-right font-medium">Of plan</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const j = byId.get(a.jobId);
                const diff = diffPts(a.actualPercent, a.plannedPercent);
                return (
                  <tr key={`${a.jobId}-${a.direct ? 'd' : 'c'}`} className="border-t border-border align-middle" data-testid={`row-allocation-${a.jobId}${a.direct ? '-direct' : ''}`}>
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-2">
                        <Dot color={j?.color ?? '#999'} className={cn(a.direct && 'opacity-60')} />
                        {a.direct ? <span className="text-muted-foreground">{a.name}, directly</span>
                          : <Link href={`/jobs/${a.jobId}`} className="truncate hover:text-primary">{a.name}</Link>}
                      </span>
                    </td>
                    <td className="w-[38%] py-2 pr-3">
                      <div className="space-y-1">
                        <Bar pct={a.plannedPercent} color="hsl(var(--muted-foreground) / 0.45)" label="planned" />
                        <Bar pct={a.actualPercent} color={j?.color ?? 'hsl(var(--primary))'} label="actual" />
                      </div>
                    </td>
                    <td className={cn('py-2 text-right font-mono text-xs tabular', diff.tone)}>{diff.text}</td>
                    <td className="py-2 text-right font-mono text-xs tabular">
                      {fmtDur(a.seconds)}
                      <span className="block text-muted-foreground">{a.plannedSeconds != null ? `of ${fmtDur(a.plannedSeconds)}` : 'no plan'}</span>
                    </td>
                    {!compact && <td className="py-2 text-right font-mono text-xs tabular text-muted-foreground">{fmtPct(a.actualOfPlanPercent)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Bar({ pct, color, label }: { pct: number | null; color: string; label: string }) {
  return (
    <div className="grid grid-cols-[1fr_4.5rem] items-center gap-2" title={`${label} share`}>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        {pct != null && <div className="grow-x h-full w-full rounded-full" style={{ transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})`, backgroundColor: color }} />}
      </div>
      <span className="text-right font-mono text-[11px] tabular text-muted-foreground">{pct != null ? fmtPct(pct) : 'unavailable'}</span>
    </div>
  );
}

export function AllocationNotes() {
  return (
    <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
      <li>Everything is on a week basis. Goals on other cadences are prorated to a week: a 4h monthly target becomes about 55m a week, a target every 3 weeks is divided by 3.</li>
      <li>A parent’s actual time counts each session once, even when it reaches the parent through several sub-jobs.</li>
      <li>A shared sub-job can appear in more than one row, so rows may overlap. Shares are each compared with the parent’s total; they are not slices that must add up to 100%.</li>
      <li data-testid="text-eligibility-planning">Allowed days shape the plan, never the record. A daily goal on a day its rules exclude contributes no planning reference for that day. Weekly and monthly goals keep their full target, to be met on the dates that remain allowed; it is never quietly reduced. Excluded days still show every minute you actually tracked.</li>
      <li>Difference is actual share minus planned share in percentage points. When there is no plan or no time to compare against, it shows as unavailable rather than zero.</li>
    </ul>
  );
}
