import { useEffect, useState } from 'react';
import { MapPin, RotateCcw } from 'lucide-react';
import type { Place } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldLabel } from '@/components/steady/bits';
import { cn } from '@/lib/utils';

type PlaceValue = Place | null | undefined;

export function PlaceEditor({
  value,
  onChange,
  allowInherit = false,
  inheritedName = 'job default',
  idBase = 'place',
  disabled = false,
}: {
  /** undefined inherits when allowInherit is enabled; null explicitly means no location. */
  value: PlaceValue;
  onChange: (value: PlaceValue) => void;
  allowInherit?: boolean;
  inheritedName?: string;
  idBase?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<Place>(() => value && value !== null
    ? value
    : { name: '', latitude: Number.NaN, longitude: Number.NaN, details: '' });
  const mode = value === undefined ? 'inherit' : value === null ? 'none' : 'place';

  useEffect(() => {
    if (value) setDraft(value);
  }, [value]);

  const update = (next: Place) => {
    setDraft(next);
    const hasPlace = !!next.name.trim() && Number.isFinite(next.latitude) && Number.isFinite(next.longitude);
    onChange(hasPlace
      ? { ...next, name: next.name.trim(), ...(next.details?.trim() ? { details: next.details.trim() } : { details: undefined }) }
      : { ...next, details: undefined });
  };

  return (
    <section className="rounded-2xl border border-border bg-muted/25 p-4" data-testid={`place-editor-${idBase}`}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><MapPin className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Place <span className="font-normal text-muted-foreground">(optional)</span></p>
          <p className="mt-0.5 text-xs text-muted-foreground">Add a name and coordinates. Details are saved only with a place.</p>
        </div>
      </div>
      <div className={cn('mt-3 flex flex-wrap gap-2', allowInherit ? '' : 'hidden')} aria-label="Location choice">
        <button type="button" disabled={disabled} onClick={() => onChange(undefined)} aria-pressed={mode === 'inherit'}
          className={cn('rounded-full border px-3 py-1.5 text-xs transition-colors', mode === 'inherit' ? 'border-primary bg-primary/10 text-primary' : 'border-input text-muted-foreground hover:bg-muted')} data-testid={`button-place-inherit-${idBase}`}>
          Use {inheritedName}
        </button>
        <button type="button" disabled={disabled} onClick={() => onChange(null)} aria-pressed={mode === 'none'}
          className={cn('rounded-full border px-3 py-1.5 text-xs transition-colors', mode === 'none' ? 'border-primary bg-primary/10 text-primary' : 'border-input text-muted-foreground hover:bg-muted')} data-testid={`button-place-none-${idBase}`}>
          No location
        </button>
        <button type="button" disabled={disabled} onClick={() => {
          const next = draft.name.trim() ? draft : { ...draft, name: 'New place' };
          setDraft(next);
          onChange(next);
        }} aria-pressed={mode === 'place'}
          className={cn('rounded-full border px-3 py-1.5 text-xs transition-colors', mode === 'place' ? 'border-primary bg-primary/10 text-primary' : 'border-input text-muted-foreground hover:bg-muted')} data-testid={`button-place-custom-${idBase}`}>
          Choose a place
        </button>
      </div>
      {!allowInherit && <div className="mt-3 flex gap-2">
        <Button type="button" size="sm" variant={mode === 'place' ? 'secondary' : 'outline'} disabled={disabled} onClick={() => {
          const next = draft.name.trim() ? draft : { ...draft, name: 'New place' };
          setDraft(next); onChange(next);
        }} data-testid={`button-place-add-${idBase}`}><MapPin /> {mode === 'place' ? 'Editing place' : 'Add a place'}</Button>
        {mode === 'place' && <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(null)} data-testid={`button-place-clear-${idBase}`}><RotateCcw /> Clear</Button>}
      </div>}
      {mode === 'inherit' && allowInherit && <p className="mt-3 rounded-lg bg-card/70 px-3 py-2 text-xs text-muted-foreground" data-testid={`status-place-inherit-${idBase}`}>This will use the job’s current default place.</p>}
      {mode === 'none' && <p className="mt-3 rounded-lg bg-card/70 px-3 py-2 text-xs text-muted-foreground" data-testid={`status-place-none-${idBase}`}>No place will be attached.</p>}
      {mode === 'place' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><FieldLabel htmlFor={`${idBase}-name`}>Place name</FieldLabel><Input id={`${idBase}-name`} value={draft.name} maxLength={200} disabled={disabled} onChange={(e) => update({ ...draft, name: e.target.value })} placeholder="e.g. North library" data-testid={`input-place-name-${idBase}`} /></div>
          <div><FieldLabel htmlFor={`${idBase}-lat`}>Latitude</FieldLabel><Input id={`${idBase}-lat`} type="number" min={-90} max={90} step="any" value={Number.isFinite(draft.latitude) ? draft.latitude : ''} disabled={disabled} onChange={(e) => update({ ...draft, latitude: e.target.value === '' ? NaN : Number(e.target.value) })} placeholder="37.7749" data-testid={`input-place-latitude-${idBase}`} /></div>
          <div><FieldLabel htmlFor={`${idBase}-lng`}>Longitude</FieldLabel><Input id={`${idBase}-lng`} type="number" min={-180} max={180} step="any" value={Number.isFinite(draft.longitude) ? draft.longitude : ''} disabled={disabled} onChange={(e) => update({ ...draft, longitude: e.target.value === '' ? NaN : Number(e.target.value) })} placeholder="-122.4194" data-testid={`input-place-longitude-${idBase}`} /></div>
          <div className="sm:col-span-2"><FieldLabel htmlFor={`${idBase}-details`}>Details <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id={`${idBase}-details`} value={draft.details ?? ''} maxLength={1000} rows={2} disabled={disabled} onChange={(e) => update({ ...draft, details: e.target.value })} placeholder="Room, entrance, or a note for yourself" data-testid={`input-place-details-${idBase}`} /></div>
          {(!draft.name.trim() || !Number.isFinite(draft.latitude) || draft.latitude < -90 || draft.latitude > 90 || !Number.isFinite(draft.longitude) || draft.longitude < -180 || draft.longitude > 180) && (
            <p className="text-xs text-destructive sm:col-span-2" role="status" data-testid={`status-place-validation-${idBase}`}>Enter a place name and valid coordinates to save it.</p>
          )}
        </div>
      )}
    </section>
  );
}
