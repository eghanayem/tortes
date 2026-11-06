import { useState } from 'react';
import { Archive, Pencil, Plus, RotateCcw } from 'lucide-react';
import type { Activity, Group, TrackerState } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ColorPicker, Dot, Empty, ErrorPage, FieldLabel, FormError, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { SWATCHES, errMsg, useNotify, usePageMeta, useSteadyActions, useTracker } from '@/lib/steady';
import { cn } from '@/lib/utils';

function ActivityDialog({ open, onOpenChange, activity, data }: { open: boolean; onOpenChange: (o: boolean) => void; activity: Activity | null; data: TrackerState }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [name, setName] = useState('');
  const [color, setColor] = useState(SWATCHES[0]);
  const [kind, setKind] = useState<'focused' | 'obligation'>('focused');
  const [groupId, setGroupId] = useState('none');
  const [alloc, setAlloc] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState('');
  const key = `${open}-${activity?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) {
      setName(activity?.name ?? '');
      setColor(activity?.color ?? SWATCHES[data.activities.length % SWATCHES.length]);
      setKind(activity?.kind ?? 'focused');
      setGroupId(activity?.groupId ?? 'none');
      setAlloc(activity?.allocationHours != null ? String(activity.allocationHours) : '');
      setError(null);
    }
  }
  const pending = actions.createActivity.isPending || actions.updateActivity.isPending;
  const submit = () => {
    if (!name.trim()) return setError('Name is required.');
    const a = alloc.trim() === '' ? null : Number(alloc);
    if (a !== null && (Number.isNaN(a) || a < 0)) return setError('Estimate must be zero or more hours.');
    const body = { name: name.trim(), color, kind, groupId: groupId === 'none' ? null : groupId, allocationHours: a };
    const h = { onSuccess: () => { notify.ok(activity ? 'Activity updated' : 'Activity created'); onOpenChange(false); }, onError: (e: unknown) => setError(errMsg(e)) };
    if (activity) actions.updateActivity.mutate({ id: activity.id, data: body }, h);
    else actions.createActivity.mutate({ data: body }, h);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{activity ? 'Edit activity' : 'New activity'}</DialogTitle>
          <DialogDescription>Focused time counts toward group ranges. Obligations (classes, shifts) are tracked separately.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div><FieldLabel htmlFor="a-name">Name</FieldLabel><Input id="a-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Organic chemistry" data-testid="input-activity-name" /></div>
          <div><FieldLabel>Color</FieldLabel><ColorPicker value={color} onChange={setColor} /></div>
          <div>
            <FieldLabel>Kind</FieldLabel>
            <div className="flex rounded-lg bg-muted p-1 text-sm">
              {(['focused', 'obligation'] as const).map((k) => (
                <button key={k} type="button" onClick={() => setKind(k)} data-testid={`button-kind-${k}`} className={cn('flex-1 rounded-md px-3 py-1.5 capitalize transition-colors', kind === k ? 'bg-card shadow-sm' : 'text-muted-foreground')}>{k}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Group</FieldLabel>
              <Select value={groupId} onValueChange={setGroupId}>
                <SelectTrigger data-testid="select-activity-group"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No group</SelectItem>
                  {data.groups.map((g) => <SelectItem key={g.id} value={g.id}><span className="flex items-center gap-2"><Dot color={g.color} />{g.name}</span></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><FieldLabel htmlFor="a-alloc">Weekly estimate (h)</FieldLabel><Input id="a-alloc" type="number" min={0} step={0.5} value={alloc} onChange={(e) => setAlloc(e.target.value)} placeholder="Optional" data-testid="input-activity-allocation" /></div>
          </div>
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-activity">Cancel</Button>
          <Button onClick={submit} disabled={pending} data-testid="button-save-activity">{pending ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupDialog({ open, onOpenChange, group }: { open: boolean; onOpenChange: (o: boolean) => void; group: Group | null }) {
  const actions = useSteadyActions();
  const notify = useNotify();
  const [name, setName] = useState('');
  const [color, setColor] = useState(SWATCHES[1]);
  const [lo, setLo] = useState('5');
  const [hi, setHi] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState('');
  const key = `${open}-${group?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) {
      setName(group?.name ?? ''); setColor(group?.color ?? SWATCHES[1]);
      setLo(String(group?.lowerHours ?? 5)); setHi(String(group?.upperHours ?? 10)); setError(null);
    }
  }
  const pending = actions.createGroup.isPending || actions.updateGroup.isPending;
  const submit = () => {
    const l = Number(lo); const u = Number(hi);
    if (!name.trim()) return setError('Name is required.');
    if ([l, u].some((n) => Number.isNaN(n) || n < 0 || n > 168)) return setError('Hours must be between 0 and 168.');
    if (u < l) return setError('Upper bound must be at least the lower bound.');
    const data = { name: name.trim(), color, lowerHours: l, upperHours: u };
    const h = { onSuccess: () => { notify.ok(group ? 'Group updated' : 'Group created'); onOpenChange(false); }, onError: (e: unknown) => setError(errMsg(e)) };
    if (group) actions.updateGroup.mutate({ id: group.id, data }, h);
    else actions.createGroup.mutate({ data }, h);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-medium">{group ? 'Edit group' : 'New group'}</DialogTitle>
          <DialogDescription>A weekly range of focused hours, as a reference. Nothing is owed if you land outside it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div><FieldLabel htmlFor="g-name">Name</FieldLabel><Input id="g-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Coursework" data-testid="input-group-name" /></div>
          <div><FieldLabel>Color</FieldLabel><ColorPicker value={color} onChange={setColor} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><FieldLabel htmlFor="g-lo">Lower (h/week)</FieldLabel><Input id="g-lo" type="number" min={0} max={168} step={0.5} value={lo} onChange={(e) => setLo(e.target.value)} data-testid="input-group-lower" /></div>
            <div><FieldLabel htmlFor="g-hi">Upper (h/week)</FieldLabel><Input id="g-hi" type="number" min={0} max={168} step={0.5} value={hi} onChange={(e) => setHi(e.target.value)} data-testid="input-group-upper" /></div>
          </div>
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel-group">Cancel</Button>
          <Button onClick={submit} disabled={pending} data-testid="button-save-group">{pending ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ActivitiesPage() {
  usePageMeta('Activities', 'Create, edit, archive and restore the activities and groups you track in Steady.');
  const q = useTracker();
  const actions = useSteadyActions();
  const notify = useNotify();
  const [aDialog, setADialog] = useState<{ open: boolean; activity: Activity | null }>({ open: false, activity: null });
  const [gDialog, setGDialog] = useState<{ open: boolean; group: Group | null }>({ open: false, group: null });

  if (q.isLoading) return <LoadingPage />;
  const data = q.data;
  if (!data) return <ErrorPage error={q.error} onRetry={() => q.refetch()} />;

  const live = data.activities.filter((a) => !a.archivedAt);
  const archived = data.activities.filter((a) => a.archivedAt);

  const toggle = (a: Activity) => {
    const archive = !a.archivedAt;
    actions.updateActivity.mutate({ id: a.id, data: { archived: archive } }, {
      onSuccess: () => notify.ok(archive ? `${a.name} archived` : `${a.name} restored`, archive ? 'Past sessions are kept.' : undefined),
      onError: (e) => notify.fail(e),
    });
  };

  const row = (a: Activity) => {
    const g = data.groups.find((x) => x.id === a.groupId);
    return (
      <li key={a.id} className="flex items-center gap-3 px-4 py-3" data-testid={`row-activity-${a.id}`}>
        <Dot color={a.color} className="size-3" />
        <div className="min-w-0 flex-1">
          <p className={cn('font-medium', a.archivedAt && 'text-muted-foreground')}>{a.name}</p>
          <p className="text-xs text-muted-foreground">
            {a.kind === 'obligation' ? 'Obligation' : 'Focused'}{g ? ` · ${g.name}` : ''}{a.allocationHours != null ? ` · est. ${a.allocationHours}h/week` : ''}
          </p>
        </div>
        {!a.archivedAt && <Button size="icon" variant="ghost" onClick={() => setADialog({ open: true, activity: a })} aria-label="Edit" data-testid={`button-edit-activity-${a.id}`}><Pencil /></Button>}
        <Button size="sm" variant="ghost" onClick={() => toggle(a)} disabled={actions.updateActivity.isPending} data-testid={`button-archive-activity-${a.id}`}>
          {a.archivedAt ? <><RotateCcw /> Restore</> : <><Archive /> Archive</>}
        </Button>
      </li>
    );
  };

  return (
    <div>
      <PageHeader eyebrow="What you spend time on" title="Activities">
        <Button variant="outline" onClick={() => setGDialog({ open: true, group: null })} data-testid="button-add-group"><Plus /> Group</Button>
        <Button onClick={() => setADialog({ open: true, activity: null })} data-testid="button-add-activity"><Plus /> Activity</Button>
      </PageHeader>
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <Panel title="Active" aside={<span className="text-xs text-muted-foreground">{live.length}</span>}>
            {live.length === 0 ? <Empty title="No active activities">Add one to start clocking in. Habits are optional.</Empty> : <ul className="-mx-5 divide-y divide-border md:-mx-6">{live.map(row)}</ul>}
          </Panel>
          <Panel title="Archived" aside={<span className="text-xs text-muted-foreground">{archived.length}</span>}>
            {archived.length === 0 ? <p className="text-sm text-muted-foreground">Archived activities keep their sessions and can be restored here.</p> : <ul className="-mx-5 divide-y divide-border md:-mx-6">{archived.map(row)}</ul>}
          </Panel>
        </div>
        <Panel title="Groups">
          {data.groups.length === 0 ? <Empty title="No groups">Groups give focused activities a shared weekly range.</Empty> : (
            <ul className="space-y-2">
              {data.groups.map((g) => {
                const members = data.activities.filter((a) => a.groupId === g.id && !a.archivedAt);
                return (
                  <li key={g.id} className="rounded-xl border border-border p-4" data-testid={`card-group-${g.id}`}>
                    <div className="flex items-center gap-2">
                      <Dot color={g.color} className="size-3" />
                      <span className="flex-1 font-medium">{g.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{g.lowerHours}–{g.upperHours}h</span>
                      <Button size="icon" variant="ghost" onClick={() => setGDialog({ open: true, group: g })} aria-label="Edit group" data-testid={`button-edit-group-${g.id}`}><Pencil /></Button>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{members.length ? members.map((m) => m.name).join(', ') : 'No active activities in this group'}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
      <ActivityDialog open={aDialog.open} activity={aDialog.activity} data={data} onOpenChange={(o) => setADialog((d) => ({ ...d, open: o }))} />
      <GroupDialog open={gDialog.open} group={gDialog.group} onOpenChange={(o) => setGDialog((d) => ({ ...d, open: o }))} />
    </div>
  );
}
