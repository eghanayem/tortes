import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, RotateCcw } from 'lucide-react';
import type { Place } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldLabel } from '@/components/steady/bits';
import { cn } from '@/lib/utils';

type PlaceValue = Place | null | undefined;

function CoordinatePicker({ latitude, longitude, onPick, idBase }: {
  latitude: number; longitude: number; onPick: (latitude: number, longitude: number) => void; idBase: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  useEffect(() => {
    if (!element.current || map.current) return;
    const valid = Number.isFinite(latitude) && Number.isFinite(longitude);
    const instance = L.map(element.current, { scrollWheelZoom: false })
      .setView(valid ? [latitude, longitude] : [20, 0], valid ? 13 : 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
    }).addTo(instance);
    const setMarker = (lat: number, lng: number) => {
      if (marker.current) marker.current.setLatLng([lat, lng]);
      else marker.current = L.marker([lat, lng], { draggable: true }).addTo(instance);
      marker.current.off('dragend');
      marker.current.on('dragend', () => {
        const point = marker.current!.getLatLng();
        onPickRef.current(point.lat, point.lng);
      });
    };
    if (valid) setMarker(latitude, longitude);
    instance.on('click', (event: L.LeafletMouseEvent) => {
      setMarker(event.latlng.lat, event.latlng.lng);
      onPickRef.current(event.latlng.lat, event.latlng.lng);
    });
    map.current = instance;
    return () => {
      instance.remove();
      marker.current = null;
      map.current = null;
    };
  }, []);
  return <div className="overflow-hidden rounded-xl border border-border">
    <div ref={element} className="h-56 w-full" aria-label="Click or drag the marker to choose coordinates" data-testid={`map-place-picker-${idBase}`} />
    <p className="border-t border-border bg-card px-3 py-2 text-[11px] text-muted-foreground">Click the map or drag the pin. Map tiles © OpenStreetMap contributors.</p>
  </div>;
}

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
  const [pickerOpen, setPickerOpen] = useState(false);
  const mode = value === undefined ? 'inherit' : value === null ? 'none' : 'place';

  useEffect(() => {
    setDraft(value ?? { name: '', latitude: Number.NaN, longitude: Number.NaN, details: '' });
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
          <div className="sm:col-span-2">
            <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setPickerOpen((open) => !open)} data-testid={`button-place-map-${idBase}`}>
              {pickerOpen ? 'Close map' : 'Pick coordinates on map'}
            </Button>
            {pickerOpen && <div className="mt-3"><CoordinatePicker latitude={draft.latitude} longitude={draft.longitude}
              onPick={(latitude, longitude) => update({ ...draft, latitude, longitude })} idBase={idBase} /></div>}
          </div>
          <div className="sm:col-span-2"><FieldLabel htmlFor={`${idBase}-details`}>Details <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Textarea id={`${idBase}-details`} value={draft.details ?? ''} maxLength={1000} rows={2} disabled={disabled} onChange={(e) => update({ ...draft, details: e.target.value })} placeholder="Room, entrance, or a note for yourself" data-testid={`input-place-details-${idBase}`} /></div>
          {(!draft.name.trim() || !Number.isFinite(draft.latitude) || draft.latitude < -90 || draft.latitude > 90 || !Number.isFinite(draft.longitude) || draft.longitude < -180 || draft.longitude > 180) && (
            <p className="text-xs text-destructive sm:col-span-2" role="status" data-testid={`status-place-validation-${idBase}`}>Enter a place name and valid coordinates to save it.</p>
          )}
        </div>
      )}
    </section>
  );
}
