import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import type { DateEligibility, Goal, GoalInput, GoalTarget, GoalUpdate, Job, JobReportStatus, Place, RecurrenceUnit } from '@workspace/api-client-react';
import { EligibilityEditor } from '@/components/steady/eligibility-editor';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ColorPicker, Dot, FieldLabel, FormError } from '@/components/steady/bits';
import { PlaceEditor } from '@/components/steady/place-editor';
import {
  ALL_DAYS, SWATCHES, UNIT_LABEL, describeEligibility, isAllDays, combineLocal, describeFrequency, descendantIds, errMsg, fmtEvery, goalCadence, hasActiveChildren,
  isTrackable, jobTree, parentsOf, splitLocal, useNotify, useSteadyActions,
} from '@/lib/steady';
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
  const m = STATUS_META[status] ?? STATUS_META.inactive;
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium', m.tone, className)} data-testid={testId}>
      {m.label}
    </span>
  );
}

/* ---------- job select (tree-indented) ---------- */

/**
 * Picks a job to record work on. With `trackableOnly` (default), archived jobs and
 * grouping-only jobs (trackDirect off with active children) are left out.
 */
export function JobSelect({
  jobs, value, onChange, testId, placeholder = 'Choose a job', exclude, includeArchivedId, trackableOnly = true, clockInOnly = false,
}: {
  jobs: Job[]; value: string; onChange: (v: string) => void; testId: string; placeholder?: string; exclude?: string; includeArchivedId?: string; trackableOnly?: boolean; clockInOnly?: boolean;
}) {
  const rows = jobTree(jobs, true, true).filter((r) => {
    if (r.job.id === exclude) return false;
    if (r.job.id === includeArchivedId) return true;
    if (r.job.archivedAt) return false;
    return (!trackableOnly || isTrackable(jobs, r.job)) && (!clockInOnly || r.job.clockInEnabled !== false);
  });
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {rows.length === 0 && <div className="px-3 py-2 text-sm text-muted-foreground">No job can take time directly right now.</div>}
        {rows.map(({ job, depth }) => (
          <SelectItem key={job.id} value={job.id}>
            <span className="flex items-center gap-2" style={{ paddingLeft: depth * 12 }}>
              <Dot color={job.color} /> {job.name}
              {parentsOf(job).length > 1 && <span className="text-xs text-muted-foreground">shared</span>}
              {job.kind === 'obligation' && <span className="text-xs text-muted-foreground">obligation</span>}
              {job.archivedAt && <span className="text-xs text-muted-foreground">archived</span>}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Small inline list of every parent a job belongs to. */
export function Memberships({ job, jobs, className }: { job: Job; jobs: Job[]; className?: string }) {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const ps = parentsOf(job).map((id) => byId.get(id)).filter((j): j is Job => !!j);
  if (ps.length < 2) return null;
  return (
    <span className={cn('text-[11px] text-muted-foreground', className)} data-testid={`text-memberships-${job.id}`}>
      in {ps.map((p) => p.name).join(' + ')}
    </span>
  );
}

/* ---------- job dialog ---------- */

type JobDraft = { name: string; description: string; color: string; kind: Job['kind']; parentIds: string[]; trackDirect: boolean; clockInEnabled: boolean; eligibility: DateEligibility; defaultLocation: Place | null };
const ruleKey = (r: DateEligibility | null | undefined) => (r ? JSON.stringify([[...r.weekdays].sort(), [...r.excludedMonthDays].sort((a, b) => a - b), [...r.excludedYearDates].sort()]) : 'inherit');
const sameRule = (a: DateEligibility | null | undefined, b: DateEligibility | null | undefined) => ruleKey(a) === ruleKey(b);

export function JobDialog({
  open, onOpenChange, job, jobs, defaultParentId, onCreated,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; job: Job | null; jobs: Job[]; defaultParentId?: string | null; onCreated?: () => void;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const init = (): JobDraft =>
    job
       ? { name: job.name, description: job.description ?? '', color: job.color, kind: job.kind, parentIds: parentsOf(job), trackDirect: job.trackDirect !== false, clockInEnabled: job.clockInEnabled !== false, eligibility: job.eligibility ?? ALL_DAYS, defaultLocation: job.defaultLocation ?? null }
       : { name: '', description: '', color: SWATCHES[jobs.length % SWATCHES.length], kind: 'focused', parentIds: defaultParentId ? [defaultParentId] : [], trackDirect: true, clockInEnabled: true, eligibility: ALL_DAYS, defaultLocation: null };
  const [d, setD] = useState<JobDraft>(init);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) { setD(init()); setError(null); setQuery(''); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, job?.id, defaultParentId]);

  const byId = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const blocked = useMemo(() => (job ? descendantIds(jobs, job.id) : new Set<string>()), [jobs, job]);
  const options = jobTree(jobs, false, true).filter((r) => r.job.id !== job?.id && !blocked.has(r.job.id));
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((r) => r.job.name.toLowerCase().includes(q)) : options;
  const pending = actions.createJob.isPending || actions.updateJob.isPending;
  const showTrackDirect = !!job && hasActiveChildren(jobs, job.id);
  const original = job ? parentsOf(job) : [];
  const parentsChanged = !!job && (original.length !== d.parentIds.length || original.some((p) => !d.parentIds.includes(p)));

  const ruleChanged = !!job && !sameRule(job.eligibility ?? ALL_DAYS, d.eligibility);
  const childCount = job ? jobs.filter((j) => parentsOf(j).includes(job.id)).length : 0;

  const toggleParent = (id: string) =>
    setD((x) => ({ ...x, parentIds: x.parentIds.includes(id) ? x.parentIds.filter((p) => p !== id) : [...x.parentIds, id] }));

  const submit = () => {
    const name = d.name.trim();
    if (!name) return setError('Give the job a name.');
    if (name.length > 100) return setError('Keep the name under 100 characters.');
    if (d.defaultLocation && (!d.defaultLocation.name.trim() || !Number.isFinite(d.defaultLocation.latitude) || d.defaultLocation.latitude < -90 || d.defaultLocation.latitude > 90 || !Number.isFinite(d.defaultLocation.longitude) || d.defaultLocation.longitude < -180 || d.defaultLocation.longitude > 180))
      return setError('Finish entering a valid default place, or clear it before saving.');
    const data = {
      name, description: d.description.trim(), eligibility: d.eligibility, color: d.color, kind: d.kind,
      parentId: d.parentIds[0] ?? null, parentIds: d.parentIds,
      trackDirect: showTrackDirect ? d.trackDirect : job ? job.trackDirect !== false : true,
      clockInEnabled: d.clockInEnabled,
      defaultLocation: d.defaultLocation,
      goalMode: job?.goalMode ?? 'all',
    };
    const handlers = {
      onSuccess: () => { notify.ok(job ? 'Job updated' : 'Job created'); onOpenChange(false); if (!job) onCreated?.(); },
      onError: (e: unknown) => setError(errMsg(e)),
    };
    if (job) actions.updateJob.mutate({ id: job.id, data }, handlers);
    else actions.createJob.mutate({ data }, handlers);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{job ? 'Edit job' : 'New job'}</DialogTitle>
          <DialogDescription>A job is anything you spend time on: a class, a project, a habit. It can sit inside several other jobs at once.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div>
            <FieldLabel htmlFor="job-name">Name</FieldLabel>
            <Input id="job-name" autoFocus maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Organic Chemistry" data-testid="input-job-name" />
          </div>
          <div>
            <FieldLabel htmlFor="job-description">Description <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
            <Textarea id="job-description" maxLength={2000} rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="A little context for future you…" data-testid="input-job-description" />
            <p className="mt-1 text-[11px] text-muted-foreground">Shown beside this job in your list and on its page.</p>
          </div>
          <PlaceEditor value={d.defaultLocation} onChange={(v) => setD({ ...d, defaultLocation: v ?? null })} idBase="job-default" />

          <div>
            <FieldLabel>Inside</FieldLabel>
            <div className="mb-2 flex min-h-9 flex-wrap items-center gap-1.5" data-testid="list-selected-parents">
              {d.parentIds.length === 0 && <span className="text-sm text-muted-foreground">Top level, no parent</span>}
              {d.parentIds.map((id) => {
                const p = byId.get(id);
                return (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-input bg-background py-0.5 pl-2.5 pr-1 text-xs">
                    <Dot color={p?.color ?? '#999'} className="size-2" />{p?.name ?? 'Unknown job'}{p?.archivedAt ? ' (archived)' : ''}
                    <button type="button" onClick={() => toggleParent(id)} className="rounded-full p-0.5 hover:bg-muted" aria-label={`Remove ${p?.name ?? 'parent'}`} data-testid={`button-remove-parent-${id}`}><X className="size-3" /></button>
                  </span>
                );
              })}
            </div>
            {options.length > 0 ? (
              <div className="rounded-xl border border-input">
                {options.length > 6 && (
                  <div className="relative border-b border-input">
                    <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a parent" className="h-9 w-full rounded-t-xl bg-transparent pl-8 pr-3 text-sm outline-none" data-testid="input-parent-search" />
                  </div>
                )}
                <ul className="max-h-44 overflow-y-auto p-1">
                  {shown.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">No job matches “{query}”.</li>}
                  {shown.map(({ job: p, depth }) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted" style={{ paddingLeft: 8 + (q ? 0 : depth * 14) }}>
                        <Checkbox checked={d.parentIds.includes(p.id)} onCheckedChange={() => toggleParent(p.id)} data-testid={`checkbox-parent-${p.id}`} />
                        <Dot color={p.color} />
                        <span className="truncate">{p.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No other jobs to nest under yet.</p>
            )}
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Every ticked parent includes this job’s time, counted once per session. Tick as many as are true.
            </p>
            {parentsChanged && <p className="mt-1 text-xs text-accent-foreground">Changing parents affects future rollups only. Saved sessions keep the parent paths they were recorded under, so unticking a parent never erases its history.</p>}
            {job && blocked.size > 0 && <p className="mt-1 text-xs text-muted-foreground">Its own sub-jobs aren’t offered, so the tree can’t loop.</p>}
          </div>

          {showTrackDirect && (
            <label className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 text-sm">
              <Switch checked={d.trackDirect} onCheckedChange={(v) => setD({ ...d, trackDirect: v })} data-testid="switch-track-direct" />
              <span>
                <span className="font-medium">Allow time directly on this job</span>
                <span className="block text-xs text-muted-foreground">
                  {d.trackDirect
                    ? 'You can clock in to this job itself as well as its sub-jobs.'
                    : 'Grouping only: it won’t appear in timers, manual entry or schedules while it has active sub-jobs. Existing direct time stays in your records.'}
                </span>
              </span>
            </label>
          )}

          <label className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 text-sm">
            <Switch checked={d.clockInEnabled} onCheckedChange={(v) => setD({ ...d, clockInEnabled: v })} data-testid="switch-clockin-enabled" />
            <span>
              <span className="font-medium">Allow clock-ins to this job</span>
              <span className="block text-xs text-muted-foreground">
                {d.clockInEnabled
                  ? 'You can use the timer and automatic schedules here.'
                  : 'Timer and automatic schedules are off. Checkbox and quantity completions still work; you can still add a timed record explicitly.'}
              </span>
            </span>
          </label>

          <div>
            <FieldLabel>Days its goals count on</FieldLabel>
            <EligibilityEditor value={d.eligibility} onChange={(v) => setD({ ...d, eligibility: v })} idBase="job" />
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              The default for this job’s own goals only. Sub-jobs and parents keep their own rules{childCount > 0 ? `, including its ${childCount} sub-job${childCount === 1 ? '' : 's'}` : ''}. Excluded days affect goal credit only; time you track on them is always recorded and counted in totals, and schedules keep running.
            </p>
            {ruleChanged && <p className="mt-1 text-xs text-accent-foreground" data-testid="text-job-rule-recalc">Saving recalculates past goal results for every goal that inherits this rule. Sessions and check-ins already saved stay exactly as they are.</p>}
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
type Cadence = 'day' | 'week' | 'month' | 'custom';
type GoalDraft = {
  name: string; kind: Goal['kind']; cadence: Cadence; count: string; unit: RecurrenceUnit; anchorDate: string; anchorTime: string;
  startsOn: string; selected: boolean; targets: TargetRow[]; daysRequired: string; qualifyingMinutes: string;
  quantityTarget: string; quantityUnit: string;
  ruleMode: 'inherit' | 'own'; eligibility: DateEligibility;
};

const toRow = (t: GoalTarget): TargetRow =>
  t.minutes % 60 === 0 && t.minutes >= 60 ? { value: String(t.minutes / 60), unit: 'hours', role: t.role } : { value: String(t.minutes), unit: 'minutes', role: t.role };

const UNIT_TO_PERIOD: Record<RecurrenceUnit, Goal['period']> = { minute: 'day', hour: 'day', day: 'day', week: 'week', month: 'month' };
const UNIT_DAYS: Record<RecurrenceUnit, number> = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 31 };

export function GoalDialog({
  open, onOpenChange, goal, job, today,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; goal: Goal | null; job: Job; today: string;
}) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const init = (): GoalDraft => {
    const base: GoalDraft = {
      name: '', kind: 'duration', cadence: 'week', count: '1', unit: 'week', anchorDate: today, anchorTime: '00:00',
      startsOn: today, selected: true, targets: [{ value: '', unit: 'hours', role: 'minimum' }], daysRequired: '1', qualifyingMinutes: '',
      quantityTarget: '1', quantityUnit: '', ruleMode: 'inherit', eligibility: job.eligibility ?? ALL_DAYS,
    };
    if (!goal) return base;
    const a = goal.recurrence ? splitLocal(goal.recurrence.anchor) : null;
    return {
      ...base, name: goal.name, kind: goal.kind, cadence: goal.recurrence ? 'custom' : goal.period,
      count: String(goal.recurrence?.count ?? 1), unit: goal.recurrence?.unit ?? 'week',
      anchorDate: a?.date ?? goal.startsOn, anchorTime: a?.time ?? '00:00',
      startsOn: goal.startsOn, selected: goal.selected, targets: (goal.targets ?? []).map(toRow),
      daysRequired: String(goal.daysRequired ?? 1), qualifyingMinutes: goal.qualifyingMinutes != null ? String(goal.qualifyingMinutes) : '',
      quantityTarget: String(goal.quantityTarget ?? 1), quantityUnit: goal.quantityUnit ?? '',
      ruleMode: goal.eligibility ? 'own' : 'inherit', eligibility: goal.eligibility ?? job.eligibility ?? ALL_DAYS,
    };
  };
  const [d, setD] = useState<GoalDraft>(init);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setD(init()); setError(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal?.id]);

  const pending = actions.createGoal.isPending || actions.updateGoal.isPending;
  const isDuration = d.kind === 'duration';
  const isQuantity = d.kind === 'quantity';
  const isCustom = d.cadence === 'custom';
  const setRow = (i: number, patch: Partial<TargetRow>) => setD({ ...d, targets: d.targets.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const countN = Number(d.count);
  const windowDays = isCustom ? (Number.isFinite(countN) ? countN * UNIT_DAYS[d.unit] : 0) : d.cadence === 'day' ? 1 : d.cadence === 'week' ? 7 : 31;
  const daysN = Number(d.daysRequired);
  const customPreview = isCustom && Number.isInteger(countN) && countN >= 1 ? fmtEvery({ count: countN, unit: d.unit, anchor: '' }) : null;

  const archivedGoal = !!goal?.archivedAt;
  const ruleOut: DateEligibility | null = d.ruleMode === 'inherit' ? null : d.eligibility;
  const effective = ruleOut ?? job.eligibility ?? ALL_DAYS;
  const ruleChanged = !!goal && !sameRule(goal.eligibility ?? null, ruleOut);
  const startChanged = !!goal && d.startsOn !== goal.startsOn;

  const submit = () => {
    const name = d.name.trim();
    if (!name) return setError('Name this goal.');
    let targets: GoalTarget[] = [];
    if (isDuration) {
      if (d.targets.length === 0) return setError('A time goal needs at least one target.');
      if (d.targets.length > 4) return setError('Up to four targets per goal.');
      for (const r of d.targets) {
        const n = Number(r.value);
        if (!r.value.trim() || !Number.isFinite(n) || n <= 0) return setError('Each target needs an amount above zero.');
        const minutes = Math.round(r.unit === 'hours' ? n * 60 : n);
        if (minutes < 1) return setError('Targets must be at least one minute.');
        if (minutes > 5256000) return setError('Targets can be at most 5,256,000 minutes (about ten years).');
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
    const quantityTarget = Number(d.quantityTarget);
    if (isQuantity) {
      if (!Number.isSafeInteger(quantityTarget) || quantityTarget < 1 || quantityTarget > 1_000_000)
        return setError('Quantity targets must be a whole number from 1 to 1,000,000.');
      if (!d.quantityUnit.trim() || d.quantityUnit.trim().length > 40)
        return setError('Enter a unit name of 1 to 40 characters.');
    }
    const handlers = {
      onSuccess: () => { notify.ok(goal ? 'Goal updated' : 'Goal added'); onOpenChange(false); },
      onError: (e: unknown) => setError(errMsg(e)),
    };
    if (goal) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startsOn)) return setError('Pick a start date.');
      if (d.startsOn < '2000-01-01') return setError('Goals can’t start before the year 2000.');
      const upd: GoalUpdate = { name };
      if (!archivedGoal) {
        upd.selected = d.selected;
        if (goal.kind === 'duration') upd.targets = targets;
        if (goal.kind === 'quantity') {
          upd.quantityTarget = quantityTarget;
          upd.quantityUnit = d.quantityUnit.trim();
        }
      }
      if (startChanged) upd.startsOn = d.startsOn;
      if (ruleChanged) upd.eligibility = ruleOut;
      actions.updateGoal.mutate({ id: goal.id, data: upd }, handlers);
      return;
    }

    const data: GoalInput = {
      jobId: job.id, name, kind: d.kind, period: 'week', targets, selected: d.selected, startsOn: d.startsOn, eligibility: ruleOut,
      ...(isQuantity ? { quantityTarget, quantityUnit: d.quantityUnit.trim() } : {}),
    };
    if (isCustom) {
      if (!Number.isInteger(countN) || countN < 1 || countN > 10000) return setError('Repeat every 1 to 10,000 units, in whole numbers.');
      const anchor = combineLocal(d.anchorDate, d.anchorTime);
      if (!anchor) return setError('Pick the date and time the first window begins.');
      if (d.anchorDate < '2000-01-01') return setError('The first window can’t begin before the year 2000.');
      data.recurrence = { count: countN, unit: d.unit, anchor };
      data.period = UNIT_TO_PERIOD[d.unit];
      data.startsOn = d.anchorDate;
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startsOn)) return setError('Pick a start date.');
      data.period = d.cadence as Goal['period'];
    }
    if (d.kind === 'checkbox') {
      if (!Number.isInteger(daysN) || daysN < 1 || daysN > 100000) return setError('Days required must be a whole number from 1.');
      data.daysRequired = daysN;
      if (d.qualifyingMinutes.trim()) {
        const qm = Number(d.qualifyingMinutes);
        if (!Number.isFinite(qm) || qm < 0 || qm > 5256000) return setError('Qualifying minutes must be zero or more.');
        data.qualifyingMinutes = Math.round(qm);
      }
    }
    actions.createGoal.mutate({ data }, handlers);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{goal ? 'Edit goal' : `New goal for ${job.name}`}</DialogTitle>
          <DialogDescription>
            {goal
              ? archivedGoal
                ? 'This goal is archived. You can still correct its name, start date and allowed days so its history reads truthfully.'
                : 'Type and cadence stay fixed so history keeps its meaning. Target changes apply to the current and future windows; finished windows keep the targets they were judged by. Start date and allowed days can be corrected.'
              : 'Goals describe what you’d like, not what you owe. Each goal is judged in its own window.'}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div>
            <FieldLabel htmlFor="goal-name">Name</FieldLabel>
            <Input id="goal-name" maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={isDuration ? 'e.g. Study time' : 'e.g. Review flashcards'} data-testid="input-goal-name" />
          </div>

          {goal ? (
            <div className="rounded-xl border border-dashed border-input px-3 py-2 text-xs text-muted-foreground" data-testid="text-goal-fixed">
              <span className="font-medium text-foreground">{goal.kind === 'duration' ? 'Time goal' : goal.kind === 'quantity' ? 'Quantity goal' : 'Days goal'}</span>, {goal.kind === 'checkbox' ? describeFrequency(goal) : goalCadence(goal)}.
            </div>
          ) : (
            <>
              <div>
                <FieldLabel>Type</FieldLabel>
                <div className="grid grid-cols-2 gap-2">
                  {(['duration', 'quantity', 'checkbox'] as const).map((k) => (
                    <button type="button" key={k} data-testid={`button-goalkind-${k}`}
                      onClick={() => setD({ ...d, kind: k, targets: k === 'duration' ? d.targets.length ? d.targets : [{ value: '', unit: 'hours', role: 'minimum' }] : [] })}
                      className={cn('rounded-xl border px-3 py-2 text-left text-sm transition-colors', d.kind === k ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted')}>
                      <span className="font-medium">{k === 'duration' ? 'Time' : k === 'quantity' ? 'Quantity' : 'Checkbox'}</span>
                      <span className="block text-xs text-muted-foreground">
                        {k === 'duration' ? 'Measured from tracked sessions' : k === 'quantity' ? 'Count a custom unit, with or without a timer' : 'One check-off per eligible day'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <FieldLabel>Repeats</FieldLabel>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['day', 'week', 'month', 'custom'] as const).map((c) => (
                    <button type="button" key={c} onClick={() => setD({ ...d, cadence: c })} data-testid={`button-cadence-${c}`}
                      className={cn('rounded-lg border px-2 py-1.5 text-sm transition-colors', d.cadence === c ? 'border-primary bg-primary/5 font-medium' : 'border-input hover:bg-muted')}>
                      {c === 'custom' ? 'Custom' : `Each ${c}`}
                    </button>
                  ))}
                </div>
                {isCustom ? (
                  <div className="mt-3 space-y-3 rounded-xl bg-muted/50 p-3">
                    <div className="grid grid-cols-[auto_6rem_1fr] items-center gap-2">
                      <span className="text-sm">Every</span>
                      <Input type="number" inputMode="numeric" min={1} max={10000} step={1} value={d.count} onChange={(e) => setD({ ...d, count: e.target.value })} aria-label="Repeat count" data-testid="input-recurrence-count" />
                      <Select value={d.unit} onValueChange={(v) => setD({ ...d, unit: v as RecurrenceUnit })}>
                        <SelectTrigger data-testid="select-recurrence-unit"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(Object.keys(UNIT_LABEL) as RecurrenceUnit[]).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u]}s</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><FieldLabel htmlFor="goal-anchor-date">First window begins</FieldLabel><Input id="goal-anchor-date" type="date" min="2000-01-01" value={d.anchorDate} onChange={(e) => setD({ ...d, anchorDate: e.target.value })} data-testid="input-recurrence-anchor-date" /></div>
                      <div><FieldLabel htmlFor="goal-anchor-time">at</FieldLabel><Input id="goal-anchor-time" type="time" value={d.anchorTime} onChange={(e) => setD({ ...d, anchorTime: e.target.value })} data-testid="input-recurrence-anchor-time" /></div>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground" data-testid="text-anchor-explainer">
                      The anchor is where window one starts; every later window starts exactly {customPreview ?? 'one interval'} after the previous one.
                      Minutes and hours are exact elapsed time. Calendar days and months keep the same local clock time, even across daylight-saving changes and months of different length.
                    </p>
                  </div>
                ) : (
                  <div className="mt-3">
                    <FieldLabel htmlFor="goal-start">Starts on</FieldLabel>
                    <Input id="goal-start" type="date" value={d.startsOn} onChange={(e) => setD({ ...d, startsOn: e.target.value })} data-testid="input-goal-start" />
                    <p className="mt-1 text-xs text-muted-foreground">Weeks use your week-start setting (Sunday by default); months follow the calendar.</p>
                  </div>
                )}
              </div>

              {isQuantity && (
                <div className="grid gap-3 rounded-xl border border-input/70 bg-card/50 p-3 sm:grid-cols-2" data-testid="fields-quantity-goal">
                  <div>
                    <FieldLabel htmlFor="goal-quantity-target">Target per period</FieldLabel>
                    <Input id="goal-quantity-target" type="number" inputMode="numeric" min={1} max={1_000_000} step={1} value={d.quantityTarget} onChange={(e) => setD({ ...d, quantityTarget: e.target.value })} data-testid="input-quantity-target" />
                  </div>
                  <div>
                    <FieldLabel htmlFor="goal-quantity-unit">Counted as</FieldLabel>
                    <Input id="goal-quantity-unit" maxLength={40} value={d.quantityUnit} onChange={(e) => setD({ ...d, quantityUnit: e.target.value })} placeholder="problems, pages, reps" data-testid="input-quantity-unit" />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                    Entries add toward this target within each period. Tracked session time stays separate and is counted only once.
                  </p>
                </div>
              )}

              {d.kind === 'checkbox' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor="goal-days">Days required per window</FieldLabel>
                    <Input id="goal-days" type="number" inputMode="numeric" min={1} step={1} value={d.daysRequired} onChange={(e) => setD({ ...d, daysRequired: e.target.value })} data-testid="input-days-required" />
                    {Number.isFinite(daysN) && windowDays > 0 && daysN > Math.ceil(windowDays) && <p className="mt-1 text-xs text-accent-foreground">That’s more days than one window holds.</p>}
                  </div>
                  <div>
                    <FieldLabel htmlFor="goal-qual">Tracked time that counts a day</FieldLabel>
                    <Input id="goal-qual" type="number" inputMode="numeric" min={0} step={1} value={d.qualifyingMinutes} onChange={(e) => setD({ ...d, qualifyingMinutes: e.target.value })} placeholder="any time" data-testid="input-qualifying-minutes" />
                    <p className="mt-1 text-xs text-muted-foreground">Minutes of focused work. Blank means any amount.</p>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                    A day counts once if you check it in by hand or track enough focused time on it. A check-in never creates a timer or adds minutes.
                  </p>
                </div>
              )}
            </>
          )}

          {goal && (
            <div>
              <FieldLabel htmlFor="goal-edit-start">Counts from</FieldLabel>
              <Input id="goal-edit-start" type="date" min="2000-01-01" value={d.startsOn} onChange={(e) => setD({ ...d, startsOn: e.target.value })} data-testid="input-goal-edit-start" />
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {goal.recurrence
                  ? <>Windows stay on the same grid, anchored at {new Date(goal.recurrence.anchor).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}. Moving the start earlier or later only changes which windows are judged; the anchor never moves.</>
                  : 'Move it earlier to include past periods, or later to stop judging periods before it.'}
              </p>
              {startChanged && <p className="mt-1 text-xs text-accent-foreground" data-testid="text-goal-start-recalc">Saving recalculates which past periods are judged. Sessions and check-ins already saved are kept, even outside the new range.</p>}
            </div>
          )}

          <div>
            <FieldLabel>Days this goal counts on</FieldLabel>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Allowed days source">
              {(['inherit', 'own'] as const).map((m) => (
                <button type="button" key={m} role="radio" aria-checked={d.ruleMode === m} onClick={() => setD({ ...d, ruleMode: m })} data-testid={`button-rulemode-${m}`}
                  className={cn('rounded-xl border px-3 py-2 text-left text-sm transition-colors', d.ruleMode === m ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted')}>
                  <span className="font-medium">{m === 'inherit' ? `Same as ${job.name}` : 'Its own days'}</span>
                  <span className="block text-xs text-muted-foreground">{m === 'inherit' ? 'Follows the job’s setting, including later changes' : 'Overrides the job’s setting completely'}</span>
                </button>
              ))}
            </div>
            {d.ruleMode === 'own' && <div className="mt-2"><EligibilityEditor value={d.eligibility} onChange={(v) => setD({ ...d, eligibility: v })} idBase="goal" /></div>}
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground" data-testid="text-goal-effective-rule">
              Effective rule: <span className="font-medium text-foreground">{describeEligibility(effective)}</span>{d.ruleMode === 'inherit' && isAllDays(job.eligibility) ? ' (the job allows every day)' : ''}.
              {' '}Weekly and monthly targets stay whole, to be met on the allowed dates. Excluded days never change tracked time.
            </p>
            {ruleChanged && <p className="mt-1 text-xs text-accent-foreground" data-testid="text-goal-rule-recalc">Saving recalculates this goal’s past results under the new rule. Sessions and existing check-ins stay recorded.</p>}
          </div>

          {isDuration && !archivedGoal && (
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
                Minimum: met once you reach it. Maximum: a ceiling, judged when the window closes; going over is a nudge to switch focus, not a penalty. Reference: a line to compare against, never pass or fail. Only focused time counts.
              </p>
            </div>
          )}
          {!archivedGoal && <label className="flex items-start gap-3 rounded-xl bg-muted/50 p-3 text-sm">
            <Switch checked={d.selected} onCheckedChange={(v) => setD({ ...d, selected: v })} data-testid="switch-goal-selected" />
            <span>
              <span className="font-medium">Count toward this job’s status</span>
              <span className="block text-xs text-muted-foreground">Each counted goal is required. Leave this off to watch a goal without it affecting the job’s status.</span>
            </span>
          </label>}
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
