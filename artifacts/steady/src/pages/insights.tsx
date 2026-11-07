import { Link } from 'wouter';
import { Plus } from 'lucide-react';
import type { InsightEntry, Job } from '@workspace/api-client-react';
import { Dot, ErrorPage, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { fmtPoints, fmtRate, usePageMeta, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

type Kind = 'improved' | 'consistent' | 'attention';

const COPY: Record<Kind, { title: string; blurb: string; empty: string }> = {
  improved: {
    title: 'Most improved',
    blurb: 'Change in met-rate between the last 28 days and the 28 before, in percentage points.',
    empty: 'Needs at least 4 closed reviews in each 28-day window for a job. Nothing qualifies yet, so no one is crowned.',
  },
  consistent: {
    title: 'Most consistent',
    blurb: 'Share of closed reviews met in the last 28 days.',
    empty: 'Needs at least 4 closed reviews in the last 28 days. Keep tracking; this fills in on its own.',
  },
  attention: {
    title: 'Could use attention',
    blurb: 'Lowest recent met-rates. Information, not a verdict.',
    empty: 'Nothing to flag with enough evidence yet.',
  },
};

function Ranking({ kind, entries, jobs }: { kind: Kind; entries: InsightEntry[]; jobs: Map<string, Job> }) {
  const c = COPY[kind];
  const maxPts = Math.max(1, ...entries.map((e) => Math.abs(e.improvementPoints ?? 0)));
  return (
    <Panel title={c.title} className={cn(kind === 'improved' ? 'rise-1' : kind === 'consistent' ? 'rise-2' : 'rise-3')}>
      <p className="-mt-2 mb-4 text-xs text-muted-foreground">{c.blurb}</p>
      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-input/80 bg-muted/40 p-4 text-sm text-muted-foreground" data-testid={`text-empty-${kind}`}>{c.empty}</p>
      ) : (
        <ol className="space-y-4">
          {entries.map((e, i) => {
            const job = jobs.get(e.jobId);
            const val = kind === 'improved' ? Math.abs(e.improvementPoints ?? 0) / maxPts : e.consistencyRate / 100;
            return (
              <li key={e.jobId} data-testid={`row-${kind}-${e.jobId}`}>
                <div className="flex items-baseline gap-3">
                  <span className="w-4 font-mono text-xs text-muted-foreground">{i + 1}</span>
                  <Link href={`/jobs/${e.jobId}`} className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium hover:text-primary">
                    <Dot color={job?.color ?? '#999'} /><span className="truncate">{job?.name ?? 'Removed job'}</span>
                  </Link>
                  <span className="font-display text-lg tabular">{kind === 'improved' ? fmtPoints(e.improvementPoints) : fmtRate(e.consistencyRate)}</span>
                </div>
                <div className="ml-7 mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="grow-x h-full rounded-full" style={{ transform: `scaleX(${Math.max(0, Math.min(1, val))})`, backgroundColor: job?.color ?? 'hsl(var(--primary))' }} />
                </div>
                <p className="ml-7 mt-1 text-[11px] text-muted-foreground">
                  {kind === 'improved'
                    ? `${fmtRate(e.consistencyRate)} recent (n = ${e.recentPeriods}) vs previous (n = ${e.previousPeriods})`
                    : `n = ${e.recentPeriods} closed reviews in last 28 days${e.improvementPoints != null ? ` · ${fmtPoints(e.improvementPoints)} vs prior` : ''}`}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

export default function InsightsPage() {
  usePageMeta('Insights', 'Which jobs are improving, most consistent, or could use attention, with the evidence behind each.');
  const q = useTracker();
  if (q.isLoading) return <LoadingPage />;
  const data = q.data;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;
  const jobs = new Map(data.jobs.map((j) => [j.id, j]));
  const ins = data.insights;
  const anyGoals = data.goals.some((g) => !g.archivedAt);
  const totalReviews = data.jobReports.reduce((n, r) => n + r.eligiblePeriods, 0);

  return (
    <div>
      <PageHeader eyebrow="Patterns, with receipts" title="Insights" />
      {data.jobs.length === 0 ? (
        <Panel>
          <div className="mx-auto max-w-md py-10 text-center">
            <p className="font-display text-2xl">No jobs, so nothing to read yet</p>
            <p className="mt-2 text-sm text-muted-foreground">Insights compare closed goal periods. Create a job, add a goal, and let a few days or weeks close.</p>
            <Link href="/jobs" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground" data-testid="link-insights-create-job"><Plus className="size-4" /> Create a job</Link>
          </div>
        </Panel>
      ) : (
        <>
          {!anyGoals && (
            <p className="rise mb-5 rounded-xl bg-accent/60 px-4 py-3 text-sm text-accent-foreground">
              Rankings need goals to judge against. Open a job and add a daily, weekly or monthly goal. Time is still tracked without them.
            </p>
          )}
          <p className="rise mb-6 max-w-3xl text-sm text-muted-foreground" data-testid="text-review-count">
            {totalReviews} closed review{totalReviews === 1 ? '' : 's'} in the last 28 days across all jobs. Current, unfinished periods and reference-only goals are never scored.
          </p>
          <div className="grid gap-5 lg:grid-cols-3">
            <Ranking kind="improved" entries={ins.mostImproved} jobs={jobs} />
            <Ranking kind="consistent" entries={ins.mostConsistent} jobs={jobs} />
            <Ranking kind="attention" entries={ins.needsAttention} jobs={jobs} />
          </div>
          <Panel title="How this is counted" className="mt-5">
            <p className="text-sm text-muted-foreground" data-testid="text-methodology">{ins.methodology}</p>
            <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground">
              <li>A review is one closed day, week or month for a job. Goals sharing a cadence are reviewed together, and every selected goal must be met; different cadences are reviewed separately and pooled, so a monthly goal counts once per month, not as daily failures.</li>
              <li>Rankings need at least 4 recent reviews; improvement needs at least 4 in each 28-day window. Improvement is in percentage points, not percent.</li>
              <li>Daily statuses for weekly or monthly goals are snapshots of that period so far, not repeat achievements.</li>
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}
