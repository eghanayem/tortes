import { useState } from 'react';
import { Link } from 'wouter';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import type { Job } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dot, ErrorPage, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { childrenOf, errMsg, fmtDur, parentsOf, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';

export default function ArchivePage() {
  usePageMeta('Archive', 'Archived jobs in Steady: restore them, or permanently delete one and its records.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const [target, setTarget] = useState<Job | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const data = q.data;

  if (q.isLoading) return <LoadingPage />;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const archived = data.jobs.filter((j) => j.archivedAt).sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''));
  const byId = new Map(data.jobs.map((j) => [j.id, j]));
  const reports = new Map(data.jobReports.map((r) => [r.jobId, r]));

  const restore = (j: Job) => {
    actions.updateJob.mutate({ id: j.id, data: { archived: false } }, {
      onSuccess: () => notify.ok(`${j.name} restored`, 'Paused schedules stay paused until you resume them.'),
      onError: (e) => notify.fail(e, 'Could not restore'),
    });
  };

  const counts = (j: Job) => ({
    sessions: data.sessions.filter((s) => s.activityId === j.id).length,
    goals: data.goals.filter((g) => g.jobId === j.id).length,
    checkins: data.checkins.filter((c) => data.goals.some((g) => g.id === c.goalId && g.jobId === j.id)).length,
    schedules: (data.schedules ?? []).filter((s) => s.jobId === j.id).length,
    children: childrenOf(data.jobs, j.id),
  });

  const open = (j: Job) => { setTarget(j); setConfirmText(''); setError(null); };
  const doDelete = () => {
    if (!target) return;
    actions.deleteJob.mutate({ id: target.id }, {
      onSuccess: () => { notify.ok(`${target.name} permanently deleted`); setTarget(null); },
      onError: (e) => setError(errMsg(e)),
    });
  };
  const c = target ? counts(target) : null;

  return (
    <div>
      <PageHeader eyebrow="Out of the way, not gone" title="Archive" />
      <p className="rise mb-6 max-w-2xl text-sm text-muted-foreground">
        Archived jobs take no new work: no timers, manual entries or schedules. Their history still shows in Sessions, Planning and Insights. Restore one to use it again, or delete it for good.
      </p>

      {archived.length === 0 ? (
        <Panel>
          <div className="mx-auto max-w-md py-10 text-center" data-testid="status-archive-empty">
            <p className="font-display text-3xl">Nothing archived.</p>
            <p className="mt-2 text-sm text-muted-foreground">When a class ends or a project wraps up, archive it from its page. It will wait here with its history intact.</p>
            <Link href="/jobs" className="mt-5 inline-block text-sm text-primary underline-offset-4 hover:underline" data-testid="link-archive-to-jobs">Go to jobs</Link>
          </div>
        </Panel>
      ) : (
        <Panel className="p-0 md:p-0">
          <ul className="divide-y divide-border">
            {archived.map((j) => {
              const ps = parentsOf(j).map((id) => byId.get(id)?.name).filter(Boolean);
              return (
                <li key={j.id} className="flex flex-wrap items-center gap-3 px-5 py-4" data-testid={`row-archived-job-${j.id}`}>
                  <Dot color={j.color} className="opacity-60" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/jobs/${j.id}`} className="font-medium hover:text-primary" data-testid={`link-archived-job-${j.id}`}>{j.name}</Link>
                    <p className="text-xs text-muted-foreground">
                      archived {new Date(j.archivedAt!).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                      {ps.length > 0 && <> · in {ps.join(' + ')}</>}
                      {' · '}<span className="font-mono">{fmtDur(reports.get(j.id)?.totalSeconds ?? 0)}</span> recorded
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => restore(j)} disabled={actions.updateJob.isPending} data-testid={`button-restore-job-${j.id}`}><ArchiveRestore /> Restore</Button>
                  <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => open(j)} data-testid={`button-delete-job-${j.id}`}><Trash2 /> Delete forever</Button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <AlertDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl font-medium">Permanently delete {target?.name}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>This can’t be undone. Restoring is the gentler option if you might want it back.</p>
                {c && (
                  <ul className="space-y-1 rounded-xl bg-destructive/5 p-3 text-foreground" data-testid="list-delete-consequences">
                    <li>Deletes <b>{c.sessions}</b> session{c.sessions === 1 ? '' : 's'} recorded directly on it</li>
                    <li>Deletes <b>{c.goals}</b> goal{c.goals === 1 ? '' : 's'} and <b>{c.checkins}</b> check-in{c.checkins === 1 ? '' : 's'}</li>
                    <li>Deletes <b>{c.schedules}</b> schedule{c.schedules === 1 ? '' : 's'}</li>
                    <li>Parent totals lose this job’s time, including history recorded under them</li>
                    <li>{c.children.length > 0
                      ? <>Sub-jobs are kept, just detached: {c.children.map((x) => x.name).join(', ')}</>
                      : 'It has no sub-jobs'}</li>
                  </ul>
                )}
                <div>
                  <label htmlFor="confirm-delete-name" className="mb-1 block text-xs">Type <b className="text-foreground">{target?.name}</b> to confirm</label>
                  <Input id="confirm-delete-name" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" data-testid="input-confirm-delete-name" />
                </div>
                <FormError message={error} />
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete-job">Keep it archived</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); doDelete(); }}
              disabled={confirmText.trim() !== target?.name.trim() || actions.deleteJob.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-job"
            >
              {actions.deleteJob.isPending ? 'Deleting…' : 'Delete permanently'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
