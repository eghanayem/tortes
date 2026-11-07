import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Goal, GoalTarget, Job, JobReportStatus } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ColorPicker, Dot, FieldLabel, FormError } from '@/components/steady/bits';
import { SWATCHES, descendantIds, errMsg, jobTree, useNotify, useSteadyActions } from '@/lib/steady';
import { cn } from '@/lib/utils';

/* ---------- status ---------- */

export const STATUS_META: Record<JobReportStatus, { label: string; tone: string; fill: string }> = {
  met: { label: 'Met', tone: 'bg-primary/10 text-primary', fill: 'hsl(var(--chart-1))' },
  pending: { label: 'In progress', tone: 'bg-secondary text-secondary-foreground', fill: 'hsl(var(--chart-3))' },
  missed: { label: 'Not met', tone: 'bg-muted text-muted-foreground', fill: 'hsl(200 10% 70%)' },
  'above-limit': { label: 'Above limit', tone: 'bg-accent text-accent-foreground', fill: 'hsl(var(--chart-2))' },
  reference: { label: 'Reference', tone: 'bg-muted/70 text-muted-foreground', fill: 'hsl(var(--chart-4))' },
  inactive: { label: 'No goal', tone: 'bg-transparent text-muted-foreground/70 border border-dashed border-input', fill: 'hsl(36 18% 82%)' },
};

export function StatusPill({ status, className, testId }: { status: JobReportStatus; className?: string; testId?: string }) {
  const m = STATUS_META[status];
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium', m.tone, className)} data-testid={testId}>
      {m.label}
    </span>
  );
}

/* ---------- job select (tree-indented) ---------- */

export function JobSelect({
  jobs, value, onChange, testId, placeholder = 'Choose a job', exclude, includeArchivedId,
}: {
  jobs: Job[]; value: string; onChange: (v: string) => void; testId: string; placeholder?: string; exclude?: string; includeArchivedId?: string;
}) {
  const rows = jobTree(jobs, true).filter((r) => (!r.job.archivedAt || r.job.id === includeArchivedId) && r.job.id !== exclude);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {rows.map(({ job, depth }) => (
          <SelectItem key={job.id} value={job.id}>
            <span className="flex items-center gap-2" style={{ paddingLeft: depth * 12 }}>
              <Dot color={job.color} /> {job.name}
              {job.kind === 'obligation' && <span className="text-xs text-muted-foreground">obligation</span>}
              {job.archivedAt && <span className="text-xs text-muted-foreground">archived</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/* ---------- job dialog ---------- */

type JobDraft = { name: string; color: string; kind: Job['kind']; parentId: string; goalMode: Job['goalMode'] };

export function JobDialog({
  open, onOpenChange, job, jobs, defaultParentId, onCreated,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; job: Job | null; jobs: Job[]; defaultParentId?: string | null; onCreated?: () => void;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const init = (): JobDraft =>
    job
      ? { name: job.name, color: job.color, kind: job.kind, parentId: job.parentId ?? 'none', goalMode: job.goalMode }
      : { name: '', color: SWATCHES[jobs.length % SWATCHES.length], kind: 'focused', parentId: defaultParentId ?? 'none', goalMode: 'any' };
  const [d, setD] = useState<JobDraft>(init);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setD(init()); setError(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, job?.id, defaultParentId]);

  const blocked = useMemo(() => (job ? descendantIds(jobs, job.id) : new Set<string>()), [jobs, job]);
  const parentOptions = jobTree(jobs).filter((r) => r.job.id !== job?.id && !blocked.has(r.job.id));
  const pending = actions.createJob.isPending || actions.updateJob.isPending;

  const submit = () => {
    const name = d.name.trim();
    if (!name) return setError('Give the job a name.');
    if (name.length > 100) return setError('Keep the name under 100 characters.');
    const data = { name, color: d.color, kind: d.kind, parentId: d.parentId === 'none' ? null : d.parentId, goalMode: d.goalMode };
    const handlers = {
      onSuccess: () => { notify.ok(job ? 'Job updated' : 'Job created'); onOpenChange(false); if (!job) onCreated?.(); },
      onError: (e: unknown) => setError(errMsg(e)),
    };
    if (job) actions.updateJob.mutate({ id: job.id, data }, handlers);
    else actions.createJob.mutate({ data }, handlers);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{job ? 'Edit job' : 'New job'}</DialogTitle>
          <DialogDescription>A job is anything you spend time on: a class, a project, a habit. Nest jobs as deep as your thinking goes.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div>
            <FieldLabel htmlFor="job-name">Name</FieldLabel>
            <Input id="job-name" autoFocus maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Organic Chemistry" data-testid="input-job-name" />
          </div>
          <div>
            <FieldLabel>Inside</FieldLabel>
            <Select value={d.parentId} onValueChange={(v) => setD({ ...d, parentId: v })}>
              <SelectTrigger data-testid="select-job-parent"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Top level (no parent)</SelectItem>
                {parentOptions.map(({ job: p, depth }) => (
                  <SelectItem key={p.id} value={p.id}>
                    <span className="flex items-center gap-2" style={{ paddingLeft: depth * 12 }}><Dot color={p.color} />{p.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {job && d.parentId !== (job.parentId ?? 'none') && <p className="mt-1 text-xs text-muted-foreground">Moving changes future rollups only. Sessions already saved keep the parent path they were recorded under.</p>}
            {job && blocked.size > 0 && <p className="mt-1 text-xs text-muted-foreground">Its own sub-jobs aren’t offered, so the tree can’t loop.</p>}
          </div>
          <div>
            <FieldLabel>Kind</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              {(['focused', 'obligation'] as const).map((k) => (
                <button type="button" key={k} onClick={() => setD({ ...d, kind: k })} data-testid={`button-kind-${k}`}
                  className={cn('rounded-xl border px-3 py-2 text-left text-sm transition-colors', d.kind === k ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted')}>
                  <span className="font-medium capitalize">{k}</span>
                  <span className="block text-xs text-muted-foreground">{k === 'focused' ? 'Counts toward goal time' : 'Shifts, lectures; logged apart'}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <FieldLabel>When it has several goals</FieldLabel>
            <div className="grid grid-cols-2 gap-2">
              {(['any', 'all'] as const).map((m) => (
                <button type="button" key={m} onClick={() => setD({ ...d, goalMode: m })} data-testid={`button-goalmode-${m}`}
                  className={cn('rounded-xl border px-3 py-2 text-left text-sm transition-colors', d.goalMode === m ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted')}>
                  <span className="font-medium">{m === 'any' ? 'Any goal' : 'All goals'}</span>
                  <span className="block text-xs text-muted-foreground">{m === 'any' ? 'One selected goal is enough' : 'Every selected goal counts'}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <FieldLabel>Color</FieldLabel>
            <ColorPicker value={d.color} onChange={(c) => setD({ ...d, color: c })} />
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-job">Cancel</Button>
            <Button type="submit" disabled={pending} data-testid="button-save-job">{pending ? 'Saving…' : job ? 'Save job' : 'Create job'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- goal dialog ---------- */

type TargetRow = { value: string; unit: 'minutes' | 'hours'; role: GoalTarget['role'] };
type GoalDraft = { name: string; kind: Goal['kind']; period: Goal['period']; startsOn: string; selected: boolean; targets: TargetRow[] };

const toRow = (t: GoalTarget): TargetRow =>
  t.minutes % 60 === 0 && t.minutes >= 60 ? { value: String(t.minutes / 60), unit: 'hours', role: t.role } : { value: String(t.minutes), unit: 'minutes', role: t.role };

export function GoalDialog({
  open, onOpenChange, goal, job, today,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; goal: Goal | null; job: Job; today: string;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const init = (): GoalDraft =>
    goal
      ? { name: goal.name, kind: goal.kind, period: goal.period, startsOn: goal.startsOn, selected: goal.selected, targets: goal.targets.map(toRow) }
      : { name: '', kind: 'duration', period: 'week', startsOn: today, selected: true, targets: [{ value: '', unit: 'hours', role: 'minimum' }] };
  const [d, setD] = useState<GoalDraft>(init);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setD(init()); setError(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal?.id]);

  const pending = actions.createGoal.isPending || actions.updateGoal.isPending;
  const isDuration = d.kind === 'duration';
  const setRow = (i: number, patch: Partial<TargetRow>) => setD({ ...d, targets: d.targets.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  const submit = () => {
    const name = d.name.trim();
    if (!name) return setError('Name this goal.');
    let targets: GoalTarget[] = [];
    if (isDuration) {
      if (d.targets.length === 0) return setError('A duration goal needs at least one target.');
      if (d.targets.length > 4) return setError('Up to four targets per goal.');
      for (const r of d.targets) {
        const n = Number(r.value);
        if (!r.value.trim() || !Number.isFinite(n) || n <= 0) return setError('Each target needs an amount above zero.');
        const minutes = Math.round(r.unit === 'hours' ? n * 60 : n);
        if (minutes < 1) return setError('Targets must be at least one minute.');
        if (minutes > 44640) return setError('That target is longer than a month.');
        targets.push({ minutes, role: r.role });
      }
      const mins = targets.filter((t) => t.role === 'minimum');
      const maxs = targets.filter((t) => t.role === 'maximum');
      if (mins.length > 1) return setError('Only one minimum per goal.');
      if (maxs.length > 1) return setError('Only one maximum per goal.');
      if (mins[0] && maxs[0] && maxs[0].minutes < mins[0].minutes) return setError('The maximum can’t be below the minimum.');
    } else {
      targets = [];
    }
    const handlers = {
      onSuccess: () => { notify.ok(goal ? 'Goal updated' : 'Goal added'); onOpenChange(false); },
      onError: (e: unknown) => setError(errMsg(e)),
    };
    if (goal) actions.updateGoal.mutate({ id: goal.id, data: { name, targets, selected: d.selected } }, handlers);
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startsOn)) setError('Pick a start date.');
    else actions.createGoal.mutate({ data: { jobId: job.id, name, kind: d.kind, period: isDuration ? d.period : 'day', targets, selected: d.selected, startsOn: d.startsOn } }, handlers);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{goal ? 'Edit goal' : `New goal for ${job.name}`}</DialogTitle>
          <DialogDescription>
            {goal
              ? 'Type, period and start date stay fixed so history keeps its meaning. Target changes apply to the current and future periods; finished periods keep the targets they were judged by.'
              : 'Goals describe what you’d like, not what you owe. Each goal is judged in its own period.'}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div>
            <FieldLabel htmlFor="goal-name">Name</FieldLabel>
            <Input id="goal-name" maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={isDuration ? 'e.g. Study time' : 'e.g. Review flashcards'} data-testid="input-goal-name" />
          </div>
          {!goal && (
            <>
              <div>
                <FieldLabel>Type</FieldLabel>
                <div className="grid grid-cols-2 gap-2">
                  {(['duration', 'checkbox'] as const).map((k) => (
                    <button type="button" key={k} data-testid={`button-goalkind-${k}`}
                      onClick={() => setD({ ...d, kind: k, period: k === 'checkbox' ? 'day' : d.period, targets: k === 'checkbox' ? [] : d.targets.length ? d.targets : [{ value: '', unit: 'hours', role: 'minimum' }] })}
                      className={cn('rounded-xl border px-3 py-2 text-left text-sm transition-colors', d.kind === k ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted')}>
                      <span className="font-medium">{k === 'duration' ? 'Time' : 'Checkbox'}</span>
                      <span className="block text-xs text-muted-foreground">{k === 'duration' ? 'Measured from tracked sessions' : 'Tick it off each day, no timer'}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel>Period</FieldLabel>
                  <Select value={d.period} onValueChange={(v) => setD({ ...d, period: v as Goal['period'] })} disabled={!isDuration}>
                    <SelectTrigger data-testid="select-goal-period"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="day">Each day</SelectItem>
                      <SelectItem value="week">Each week</SelectItem>
                      <SelectItem value="month">Each month</SelectItem>
                    </SelectContent>
                  </Select>
                  {!isDuration && <p className="mt-1 text-xs text-muted-foreground">Checkbox goals are daily.</p>}
                </div>
                <div>
                  <FieldLabel htmlFor="goal-start">Starts on</FieldLabel>
                  <Input id="goal-start" type="date" value={d.startsOn} onChange={(e) => setD({ ...d, startsOn: e.target.value })} data-testid="input-goal-start" />
                </div>
              </div>
            </>
          )}
          {isDuration && (
            <div>
              <FieldLabel>Targets</FieldLabel>
              <ul className="space-y-2">
                {d.targets.map((r, i) => (
                  <li key={i} className="grid grid-cols-[1fr_6.5rem_7.5rem_auto] gap-2" data-testid={`row-target-${i}`}>
                    <Input type="number" inputMode="decimal" min="0" step="any" value={r.value} onChange={(e) => setRow(i, { value: e.target.value })} placeholder="Amount" aria-label="Amount" data-testid={`input-target-value-${i}`} />
                    <Select value={r.unit} onValueChange={(v) => setRow(i, { unit: v as TargetRow['unit'] })}>
                      <SelectTrigger data-testid={`select-target-unit-${i}`}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="minutes">minutes</SelectItem><SelectItem value="hours">hours</SelectItem></SelectContent>
                    </Select>
                    <Select value={r.role} onValueChange={(v) => setRow(i, { role: v as GoalTarget['role'] })}>
                      <SelectTrigger data-testid={`select-target-role-${i}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="minimum">minimum</SelectItem>
                        <SelectItem value="maximum">maximum</SelectItem>
                        <SelectItem value="reference">reference</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button type="button" size="icon" variant="ghost" onClick={() => setD({ ...d, targets: d.targets.filter((_, j) => j !== i) })} aria-label="Remove target" data-testid={`button-remove-target-${i}`}><Trash2 /></Button>
                  </li>
                ))}
              </ul>
              {d.targets.length < 4 && (
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setD({ ...d, targets: [...d.targets, { value: '', unit: 'minutes', role: 'reference' }] })} data-testid="button-add-target"><Plus /> Add target</Button>
              )}
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Minimum: met once you reach it. Maximum: a ceiling, judged when the period closes; going over is a nudge to switch focus, not a penalty. Reference: a line to compare against, never pass or fail. Only focused time counts; obligations are logged apart.
              </p>
            </div>
          )}
          <label className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 text-sm">
            <Switch checked={d.selected} onCheckedChange={(v) => setD({ ...d, selected: v })} data-testid="switch-goal-selected" />
            <span>
              <span className="font-medium">Count toward this job’s status</span>
              <span className="block text-xs text-muted-foreground">This job uses {job.goalMode === 'any' ? 'ANY: one selected goal met is enough' : 'ALL: every selected goal must be met'}.</span>
            </span>
          </label>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-goal">Cancel</Button>
            <Button type="submit" disabled={pending} data-testid="button-save-goal">{pending ? 'Saving…' : goal ? 'Save goal' : 'Add goal'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
