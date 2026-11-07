import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Archive, ChevronRight, CornerDownRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dot, Empty, ErrorPage, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { JobDialog, Memberships, StatusPill } from '@/components/steady/job-bits';
import { fmtDur, isTrackable, jobTree, usePageMeta, useTracker } from '@/lib/steady';

export default function JobsPage() {
  usePageMeta('Jobs', 'Your jobs and sub-jobs in Steady, with direct and rolled-up time and goal status.');
  const q = useTracker();
  const [open, setOpen] = useState(false);
  const [parent, setParent] = useState<string | null>(null);
  const data = q.data;
  const reports = useMemo(() => new Map((data?.jobReports ?? []).map((r) => [r.jobId, r])), [data]);

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const rows = jobTree(data.jobs);
  const archived = data.jobs.filter((j) => j.archivedAt);
  const goalCount = (id: string) => data.goals.filter((g) => g.jobId === id && !g.archivedAt).length;
  const create = (pid: string | null) => { setParent(pid); setOpen(true); };


  return (
    <div>
      <PageHeader eyebrow="How you think about your time" title="Jobs">
        <Button onClick={() => create(null)} data-testid="button-new-job"><Plus /> New job</Button>
      </PageHeader>
      <p className="rise mb-6 max-w-2xl text-sm text-muted-foreground">
        A parent’s total includes every sub-job’s session exactly once, even when a job sits inside several parents; shared jobs appear under each. <span className="text-foreground">Direct</span> is time logged on the job itself; <span className="text-foreground">total</span> rolls up its descendants. Obligation time is logged but kept out of focused totals and goals.
      </p>

      {rows.length === 0 ? (
        <Panel>
          <div className="mx-auto max-w-md py-10 text-center">
            <p className="font-display text-3xl">Nothing here yet, by design.</p>
            <p className="mt-2 text-sm text-muted-foreground">Steady doesn’t guess what matters to you. Start with one job, like a class or a project, and add sub-jobs whenever it helps.</p>
            <Button className="mt-6" size="lg" onClick={() => create(null)} data-testid="button-first-job"><Plus /> Create your first job</Button>
          </div>
        </Panel>
      ) : (
        <Panel className="p-0 md:p-0">
          <div className="hidden grid-cols-[1fr_6rem_6rem_6rem_7.5rem_2.5rem] gap-3 border-b border-border px-5 py-3 text-xs font-medium text-muted-foreground md:grid">
            <span>Job</span><span className="text-right">Direct</span><span className="text-right">This week</span><span className="text-right">All time</span><span className="text-right">Status</span><span />
          </div>
          <ul className="divide-y divide-border">
            {rows.map(({ job, depth, key }) => {
              const r = reports.get(job.id);
              const gc = goalCount(job.id);
              return (
                <li key={key} className="group relative" data-testid={`row-job-${job.id}`}>
                  <div className="grid grid-cols-[1fr_auto] items-center gap-3 px-5 py-3 md:grid-cols-[1fr_6rem_6rem_6rem_7.5rem_2.5rem]">
                    <Link href={`/jobs/${job.id}`} className="flex min-w-0 items-center gap-2" style={{ paddingLeft: depth * 20 }} data-testid={`link-job-${job.id}`}>
                      {depth > 0 && <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground/60" />}
                      <Dot color={job.color} />
                      <span className="truncate font-medium group-hover:text-primary">{job.name}</span>
                      {job.kind === 'obligation' && <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">obligation</span>}
                      <span className="hidden text-xs text-muted-foreground sm:inline">{gc ? `${gc} goal${gc === 1 ? '' : 's'}` : ''}{!isTrackable(data.jobs, job) ? ' · grouping only' : ''}</span>
                      <Memberships job={job} jobs={data.jobs} className="hidden sm:inline" /><span></span>
                    </Link>
                    <span className="hidden text-right font-mono text-sm tabular text-muted-foreground md:block">{fmtDur(r?.ownSeconds ?? 0)}</span>
                    <span className="hidden text-right font-mono text-sm tabular md:block" data-testid={`text-job-week-${job.id}`}>{fmtDur(r?.weekSeconds ?? 0)}</span>
                    <span className="hidden text-right font-mono text-sm tabular text-muted-foreground md:block">{fmtDur(r?.totalSeconds ?? 0)}</span>
                    <span className="text-right"><StatusPill status={r?.status ?? 'inactive'} testId={`status-job-${job.id}`} /></span>
                    <Button size="icon" variant="ghost" className="hidden md:inline-flex md:opacity-0 md:group-hover:opacity-100" onClick={() => create(job.id)} aria-label={`Add sub-job to ${job.name}`} data-testid={`button-add-child-${job.id}`}><Plus /></Button>
                    <p className="col-span-2 font-mono text-xs tabular text-muted-foreground md:hidden" style={{ paddingLeft: depth * 20 }}>
                      week {fmtDur(r?.weekSeconds ?? 0)} · direct {fmtDur(r?.ownSeconds ?? 0)} · all {fmtDur(r?.totalSeconds ?? 0)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {archived.length > 0 && (
        <Link href="/archive" className="rise-2 mt-5 flex items-center gap-3 rounded-2xl border border-dashed border-input px-5 py-4 text-sm text-muted-foreground hover:border-primary hover:text-foreground" data-testid="link-jobs-archive">
          <Archive className="size-4" />
          <span className="flex-1">{archived.length} archived job{archived.length === 1 ? '' : 's'}, history kept. Restore or delete in the archive.</span>
          <ChevronRight className="size-4" />
        </Link>
      )}

      <JobDialog open={open} onOpenChange={setOpen} job={null} jobs={data.jobs} defaultParentId={parent} />
    </div>
  );
}
