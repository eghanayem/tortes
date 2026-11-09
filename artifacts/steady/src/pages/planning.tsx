import { useState } from 'react';
import { Link } from 'wouter';
import { ChevronLeft, ChevronRight, CornerDownRight, Plus } from 'lucide-react';
import type { Goal, GoalPeriod, Job } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Dot, Empty, ErrorPage, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { GoalDialog, JobDialog, StatusPill } from '@/components/steady/job-bits';
import { AllocationNotes, AllocationTable } from '@/components/steady/allocation';
import { addDays, describeGoal, fmtDay, fmtDur, fmtPeriod, jobTree, usePageMeta, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

export default function PlanningPage() {
  usePageMeta('Planning', 'Weekly actuals per job and sub-job, with each job’s own goals, in Tortes.');
  const [week, setWeek] = useState<string | undefined>(undefined);
  const q = useTracker(week);
  const [jobOpen, setJobOpen] = useState(false);
  const [goalJob, setGoalJob] = useState<Job | null>(null);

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
  const reports = new Map(data.jobReports.map((r) => [r.jobId, r]));
  const weekOf = (id: string) => reports.get(id)?.weekSeconds ?? 0;
  const rows = jobTree(data.jobs, true).filter(({ job }) => !job.archivedAt || weekOf(job.id) > 0);
  const maxWeek = Math.max(1, ...rows.map((r) => weekOf(r.job.id)));
  const allocJobs = jobTree(data.jobs, true, true)
    .map(({ job }) => ({ job, report: reports.get(job.id) }))
    .filter((x): x is { job: Job; report: NonNullable<typeof x.report> } => !!x.report && (x.report.allocations ?? []).some((a) => !a.direct) && (!x.job.archivedAt || x.report.weekSeconds > 0));
  // For each goal, the period that overlaps the viewed week (or the current one).
  const periodFor = (g: Goal): GoalPeriod | undefined => {
    const gr = reports.get(g.jobId)?.goals.find((x) => x.goalId === g.id);
    if (!gr) return undefined;
    if (isCurrent) return gr.current;
    const anchor = g.period === 'day' ? lastDay : data.weekStart;
    return gr.history.find((h) => h.periodStart <= anchor && h.periodEnd > anchor);
  };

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
        Goals are references, not quotas. Only focused sessions count toward them; obligations are shown separately. Going past a ceiling is a cue to switch focus, and falling short isn’t a debt.
      </p>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Jobs this week" className="lg:col-span-2" aside={rows.length > 0 && <Button size="sm" variant="outline" onClick={() => setJobOpen(true)} data-testid="button-planning-new-job"><Plus /> Job</Button>}>
          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-input/80 bg-muted/40 px-5 py-10 text-center">
              <p className="font-display text-xl">Nothing to plan around yet</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Create a job, then give it daily, weekly or monthly goals if you want references. Planning shows actuals either way.</p>
              <Button className="mt-4" onClick={() => setJobOpen(true)} data-testid="button-planning-first-job"><Plus /> Create your first job</Button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map(({ job, depth, key }) => {
                const wk = weekOf(job.id);
                const goals = data.goals.filter((g) => g.jobId === job.id && !g.archivedAt && g.startsOn < data.weekEnd);
                return (
                  <li key={key} className="grid gap-3 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" data-testid={`row-plan-${job.id}`}>
                    <div style={{ paddingLeft: depth * 18 }}>
                      <div className="flex items-center gap-2">
                        {depth > 0 && <CornerDownRight className="size-3.5 text-muted-foreground/50" />}
                        <Dot color={job.color} />
                        <Link href={`/jobs/${job.id}`} className="truncate font-medium hover:text-primary">{job.name}</Link>
                        {job.archivedAt && <span className="text-[10px] text-muted-foreground">archived</span>}
                        {job.kind === 'obligation' && <span className="text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">obligation</span>}
                        <span className="ml-auto font-mono text-sm tabular" data-testid={`text-plan-week-${job.id}`}>{fmtDur(wk)}</span>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="grow-x h-full rounded-full" style={{ transform: `scaleX(${wk / maxWeek})`, backgroundColor: job.color }} />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                      {goals.map((g) => {
                        const p = periodFor(g);
                        return (
                          <Link key={g.id} href={`/jobs/${job.id}`} className={`rounded-xl border border-card-border bg-background/60 px-3 py-1.5 text-xs hover:border-primary ${g.selected ? '' : 'opacity-70'}`} data-testid={`chip-goal-${g.id}`}>
                            <span className="flex items-center gap-2"><span className="font-medium">{g.name}</span>{p && <StatusPill status={p.status} className="px-2 py-0 text-[10px]" />}</span>
                            <span className="text-muted-foreground">
                              {describeGoal(g)}
                              {p && <> · {g.kind === 'checkbox' ? (p.requiredDays != null ? `${p.completedDays ?? 0} of ${p.requiredDays} days` : p.checked ? 'done' : 'not checked') : fmtDur(p.seconds)} in {fmtPeriod(p.periodStart, p.periodEnd, g.period)}</>}
                            </span>
                          </Link>
                        );
                      })}
                      {!job.archivedAt && (
                        <Button size="sm" variant="ghost" className="h-auto py-1.5 text-xs" onClick={() => setGoalJob(job)} data-testid={`button-plan-add-goal-${job.id}`}><Plus /> Goal</Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {rows.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Week totals roll up sub-jobs once each and count focused time only. Goals show the period that covers this week in their own cadence: a monthly goal shows its month, not a weekly slice. Every goal counted toward a job’s status is required.</p>}
        </Panel>

        <Panel title="Planned vs actual" className="lg:col-span-2" aside={<span className="text-xs text-muted-foreground">shares of each parent’s week</span>}>
          {allocJobs.length === 0 ? (
            <Empty title="Nothing to compare yet">Give a job with sub-jobs a time target, or give its sub-jobs targets, and its plan shows up here beside what actually happened.</Empty>
          ) : (
            <div className="space-y-6">
              {allocJobs.map(({ job, report }) => (
                <section key={job.id} data-testid={`section-allocation-${job.id}`}>
                  <h3 className="mb-2 flex items-center gap-2 font-display text-lg"><Dot color={job.color} /><Link href={`/jobs/${job.id}`} className="hover:text-primary">{job.name}</Link></h3>
                  <AllocationTable report={report} jobs={data.jobs} />
                </section>
              ))}
            </div>
          )}
          <div className="mt-5 border-t border-border pt-4"><AllocationNotes /></div>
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

      </div>
      <JobDialog open={jobOpen} onOpenChange={setJobOpen} job={null} jobs={data.jobs} />
      {goalJob && <GoalDialog open={!!goalJob} onOpenChange={(o) => !o && setGoalJob(null)} goal={null} job={goalJob} today={data.today} />}
    </div>
  );
}
