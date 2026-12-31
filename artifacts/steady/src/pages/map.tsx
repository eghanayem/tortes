import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowUpRight, Copy, LocateFixed, MapPin, RefreshCw } from 'lucide-react';
import { getGetMapViewQueryKey, useGetMapView, type MapItem } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorPage, FieldLabel, LoadingPage, PageHeader, Panel } from '@/components/steady/bits';
import { useNotify, usePageMeta, useTracker } from '@/lib/steady';
import { copyMapLink as copyMapLinkToClipboard } from '@/lib/map-link';

type PlaceGroup = { key: string; latitude: number; longitude: number; items: MapItem[]; name: string };
type ActivityDay = { key: string; label: string; items: MapItem[] };
type MapFilters = { jobId: string; fromDay: string; toDay: string; kind: 'all' | MapItem['kind'] };
type MapViewport = { latitude: number; longitude: number; zoom: number };
type MapStyle = 'street' | 'satellite';

const mapTileLayers: Record<MapStyle, { url: string; attribution: string }> = {
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  },
};

const kindLabel: Record<MapItem['kind'], string> = { session: 'Session', planned: 'Planned', scheduled: 'Scheduled' };
const kindTone: Record<MapItem['kind'], string> = {
  session: 'bg-primary/10 text-primary',
  planned: 'bg-chart-2/15 text-accent-foreground',
  scheduled: 'bg-chart-4/15 text-foreground',
};

function formatMoment(value: string) {
  return new Date(value).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function groupItemsByLocalDay(items: MapItem[]): ActivityDay[] {
  const byDay = new Map<string, ActivityDay>();
  const dateLabel = new Intl.DateTimeFormat([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  for (const item of items.slice().sort((a, b) => b.start.localeCompare(a.start))) {
    const date = new Date(item.start);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const day = byDay.get(key);
    if (day) day.items.push(item);
    else byDay.set(key, { key, label: dateLabel.format(date), items: [item] });
  }
  return [...byDay.values()];
}

function localDayStart(day: string) {
  if (!day) return undefined;
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toISOString();
}

function localDayAfter(day: string) {
  if (!day) return undefined;
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date + 1).toISOString();
}

function validLocalDay(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? '' : value;
}

function normalizeMapFilters(filters: MapFilters): MapFilters {
  const fromDay = validLocalDay(filters.fromDay);
  const toDay = validLocalDay(filters.toDay);
  const invalidRange = fromDay && toDay && fromDay > toDay;
  return {
    jobId: filters.jobId && filters.jobId !== 'all' ? filters.jobId : 'all',
    fromDay: invalidRange ? '' : fromDay,
    toDay: invalidRange ? '' : toDay,
    kind: ['session', 'planned', 'scheduled'].includes(filters.kind) ? filters.kind : 'all',
  };
}

function readMapFilters(): MapFilters {
  const params = new URLSearchParams(window.location.search);
  return normalizeMapFilters({
    jobId: params.get('jobId') ?? 'all',
    fromDay: params.get('from') ?? '',
    toDay: params.get('to') ?? '',
    kind: (params.get('kind') ?? 'all') as MapFilters['kind'],
  });
}

function readMapViewport(): MapViewport | null {
  const params = new URLSearchParams(window.location.search);
  const latitudeValue = params.get('mapLat');
  const longitudeValue = params.get('mapLng');
  const zoomValue = params.get('mapZoom');
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  const zoom = Number(zoomValue);
  if (
    !latitudeValue?.trim() ||
    !longitudeValue?.trim() ||
    !zoomValue?.trim() ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    !Number.isFinite(zoom) ||
    zoom < 0 ||
    zoom > 19
  ) return null;
  return { latitude, longitude, zoom };
}

function readSelectedPlace() {
  const value = new URLSearchParams(window.location.search).get('place');
  return value && value.length <= 100 ? value : null;
}

function writeMapFilters(filters: MapFilters, replace = false) {
  const url = new URL(window.location.href);
  const values: Record<string, string> = {
    jobId: filters.jobId === 'all' ? '' : filters.jobId,
    from: filters.fromDay,
    to: filters.toDay,
    kind: filters.kind === 'all' ? '' : filters.kind,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  const destination = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (destination === current) return;
  if (replace) window.history.replaceState(window.history.state, '', destination);
  else window.history.pushState(window.history.state, '', destination);
}

function updateMapUrl(updates: Record<string, string | null>, replace = true) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(updates)) {
    if (value != null) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  const destination = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (destination === current) return;
  if (replace) window.history.replaceState(window.history.state, '', destination);
  else window.history.pushState(window.history.state, '', destination);
}

function clearInvalidMapViewport() {
  const params = new URLSearchParams(window.location.search);
  const hasViewport = ['mapLat', 'mapLng', 'mapZoom'].some((key) => params.has(key));
  if (hasViewport && !readMapViewport()) {
    updateMapUrl({ mapLat: null, mapLng: null, mapZoom: null });
  }
}

function MapCanvas({
  groups,
  selectedKey,
  onSelect,
  initialViewport,
  restoreToken,
  restoredViewport,
  preserveViewport,
  onViewportChange,
  mapStyle,
}: {
  groups: PlaceGroup[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  initialViewport: MapViewport | null;
  restoreToken: number;
  restoredViewport: MapViewport | null;
  preserveViewport: boolean;
  onViewportChange: (viewport: MapViewport) => void;
  mapStyle: MapStyle;
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);
  const previousGroups = useRef<PlaceGroup[] | null>(null);
  const onViewportChangeRef = useRef(onViewportChange);
  useEffect(() => { onViewportChangeRef.current = onViewportChange; }, [onViewportChange]);

  useEffect(() => {
    if (!element.current || map.current) return;
    const initialCenter: L.LatLngTuple = initialViewport
      ? [initialViewport.latitude, initialViewport.longitude]
      : [20, 0];
    const instance = L.map(element.current, { zoomControl: false, scrollWheelZoom: true })
      .setView(initialCenter, initialViewport?.zoom ?? 2);
    L.control.zoom({ position: 'bottomright' }).addTo(instance);
    markers.current = L.layerGroup().addTo(instance);
    map.current = instance;
    instance.on('moveend', () => {
      const center = instance.getCenter();
      onViewportChangeRef.current({ latitude: center.lat, longitude: center.lng, zoom: instance.getZoom() });
    });
    return () => { instance.remove(); map.current = null; markers.current = null; };
  }, [initialViewport]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const source = mapTileLayers[mapStyle];
    const layer = L.tileLayer(source.url, {
      maxZoom: 19,
      attribution: source.attribution,
    }).addTo(instance);
    return () => { layer.removeFrom(instance); };
  }, [mapStyle]);

  useEffect(() => {
    if (restoreToken === 0 || !map.current) return;
    if (restoredViewport) {
      map.current.setView(
        [restoredViewport.latitude, restoredViewport.longitude],
        restoredViewport.zoom,
        { animate: false },
      );
    } else if (groups.length === 1) {
      map.current.setView([groups[0].latitude, groups[0].longitude], 12, { animate: false });
    } else if (groups.length > 1) {
      map.current.fitBounds(L.latLngBounds(groups.map((group) => [group.latitude, group.longitude] as L.LatLngTuple)), { padding: [48, 48], maxZoom: 13, animate: false });
    } else {
      map.current.setView([20, 0], 2, { animate: false });
    }
  }, [restoreToken, restoredViewport, groups]);

  useEffect(() => {
    const instance = map.current;
    const layer = markers.current;
    if (!instance || !layer) return;
    layer.clearLayers();
    groups.forEach((group) => {
      const active = group.key === selectedKey;
      const markerIcon = L.divIcon({
        className: 'tortes-marker-host',
        html: `<span data-testid="map-marker-${group.latitude}-${group.longitude}" class="tortes-marker${active ? ' tortes-marker-active' : ''}"><span>${group.items.length > 1 ? group.items.length : ''}</span></span>`,
        iconSize: [38, 46],
        iconAnchor: [19, 42],
      });
      L.marker([group.latitude, group.longitude], { icon: markerIcon, title: `${group.name}${group.items.length > 1 ? ` · ${group.items.length} items` : ''}` })
        .on('click', () => onSelect(group.key))
        .addTo(layer);
    });
    if (previousGroups.current !== groups && !preserveViewport) {
      if (groups.length === 1) instance.setView([groups[0].latitude, groups[0].longitude], Math.max(instance.getZoom(), 12), { animate: true });
      else if (groups.length > 1) instance.fitBounds(L.latLngBounds(groups.map((group) => [group.latitude, group.longitude] as L.LatLngTuple)), { padding: [48, 48], maxZoom: 13, animate: true });
    }
    previousGroups.current = groups;
  }, [groups, onSelect, selectedKey, preserveViewport]);

  useEffect(() => {
    const instance = map.current;
    const selected = groups.find((group) => group.key === selectedKey);
    if (!instance || !selected) return;
    const point = L.latLng(selected.latitude, selected.longitude);
    if (!instance.getBounds().contains(point)) {
      instance.panTo(point, { animate: true, duration: 0.25 });
    }
  }, [groups, selectedKey]);

  return <div
    ref={element}
    role="region"
    aria-label="Map of saved places"
    aria-describedby="text-map-result-count"
    className="h-[48vh] min-h-[360px] w-full overflow-hidden rounded-2xl md:h-[min(70vh,760px)]"
    data-testid="map-canvas"
  />;
}

export default function MapPage() {
  usePageMeta('Map', 'See sessions and plans connected to places you have saved.');
  const tracker = useTracker();
  const notify = useNotify();
  const [filters, setFilters] = useState<MapFilters>(readMapFilters);
  const filtersRef = useRef(filters);
  const [selectedKey, setSelectedKey] = useState<string | null>(readSelectedPlace);
  const [initialViewport] = useState<MapViewport | null>(readMapViewport);
  const [restoreState, setRestoreState] = useState(() => ({ token: 0, viewport: initialViewport }));
  const [preserveViewport, setPreserveViewport] = useState(() => initialViewport !== null);
  const [mapStyle, setMapStyle] = useState<MapStyle>('street');
  const { jobId, fromDay, toDay, kind } = filters;
  const updateFilters = useCallback((updates: Partial<MapFilters>, replace = false) => {
    const next = normalizeMapFilters({ ...filtersRef.current, ...updates });
    filtersRef.current = next;
    setFilters(next);
    setSelectedKey(null);
    writeMapFilters(next, replace);
    updateMapUrl({ place: null });
    setPreserveViewport(false);
  }, []);

  useEffect(() => {
    writeMapFilters(filtersRef.current, true);
    clearInvalidMapViewport();
    const onPopState = () => {
      const next = readMapFilters();
      filtersRef.current = next;
      setFilters(next);
      const viewport = readMapViewport();
      clearInvalidMapViewport();
      setRestoreState((previous) => ({ token: previous.token + 1, viewport }));
      setPreserveViewport(viewport !== null);
      setSelectedKey(readSelectedPlace());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!tracker.data || jobId === 'all') return;
    if (!tracker.data.jobs.some((job) => job.id === jobId)) updateFilters({ jobId: 'all' }, true);
  }, [tracker.data, jobId, updateFilters]);

  const mapParams = useMemo(() => ({
    ...(jobId !== 'all' ? { jobId } : {}),
    ...(localDayStart(fromDay) ? { from: localDayStart(fromDay) } : {}),
    ...(localDayAfter(toDay) ? { to: localDayAfter(toDay) } : {}),
    ...(kind !== 'all' ? { kind: kind as MapItem['kind'] } : {}),
  }), [jobId, fromDay, toDay, kind]);
  const query = useGetMapView(mapParams, {
    query: {
      queryKey: getGetMapViewQueryKey(mapParams),
      placeholderData: (previous) => previous,
    },
  });
  const groups = useMemo<PlaceGroup[]>(() => {
    const byCoordinate = new Map<string, PlaceGroup>();
    for (const item of query.data?.items ?? []) {
      const key = `${item.location.latitude},${item.location.longitude}`;
      const existing = byCoordinate.get(key);
      if (existing) existing.items.push(item);
      else byCoordinate.set(key, { key, latitude: item.location.latitude, longitude: item.location.longitude, items: [item], name: item.location.name });
    }
    return [...byCoordinate.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [query.data?.items]);
  const stableSelect = useCallback((key: string) => {
    setSelectedKey(key);
    updateMapUrl({ place: key });
  }, []);
  const handleViewportChange = useCallback((viewport: MapViewport) => {
    updateMapUrl({
      mapLat: viewport.latitude.toFixed(6),
      mapLng: viewport.longitude.toFixed(6),
      mapZoom: viewport.zoom.toFixed(2),
    });
  }, []);
  const selected = groups.find((group) => group.key === selectedKey) ?? null;
  const selectedDays = useMemo(() => selected ? groupItemsByLocalDay(selected.items) : [], [selected]);
  const hasFilters = jobId !== 'all' || !!fromDay || !!toDay || kind !== 'all';
  const clearFilters = () => {
    updateFilters({ jobId: 'all', fromDay: '', toDay: '', kind: 'all' });
  };
  const copyMapLink = async () => {
    await copyMapLinkToClipboard(window.location.href, (value) => navigator.clipboard.writeText(value), notify);
  };

  useEffect(() => {
    if (!query.data || query.isFetching) return;
    if (selectedKey && groups.some((group) => group.key === selectedKey)) return;
    if (selectedKey) setSelectedKey(null);
    if (new URLSearchParams(window.location.search).has('place')) updateMapUrl({ place: null });
  }, [groups, query.data, query.isFetching, selectedKey]);

  if (query.isLoading) return <LoadingPage />;
  if (!query.data) return <ErrorPage error={query.error} onRetry={() => query.refetch()} />;

  return <div>
    <PageHeader eyebrow="Places in your time" title="Map">
      <Button variant="outline" onClick={() => void copyMapLink()} data-testid="button-copy-map-link"><Copy /> Copy map link</Button>
      <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching} data-testid="button-refresh-map"><RefreshCw /> {query.isFetching ? 'Updating…' : 'Refresh'}</Button>
    </PageHeader>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">A quiet view of the places connected to your recorded sessions and plans. Tortes uses only the locations you chose to save.</p>
      <p className="text-xs text-muted-foreground" data-testid="text-map-horizon">Repeating occurrences shown through <span className="font-medium text-foreground">{new Date(query.data.recurringHorizonEnd).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}</span></p>
    </div>
    {query.data.recurringTruncated && <p className="mb-4 rounded-xl border border-chart-3/30 bg-chart-3/10 px-4 py-3 text-sm text-foreground" role="status" data-testid="status-map-projection-limit">The map reached its 5,000 upcoming-occurrence limit. Some frequent repeats beyond those shown are not displayed.</p>}
    <Panel className="mb-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-medium">Find map items</h2>
          <p className="mt-1 text-xs text-muted-foreground">Narrow places by job, date, or item type.</p>
        </div>
        {hasFilters && <Button variant="ghost" size="sm" onClick={clearFilters} data-testid="button-clear-map-filters">Clear filters</Button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <FieldLabel htmlFor="map-job-filter">Job</FieldLabel>
          <Select value={jobId} onValueChange={(value) => updateFilters({ jobId: value })}>
            <SelectTrigger id="map-job-filter" data-testid="select-map-job"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All jobs</SelectItem>
              {(tracker.data?.jobs ?? []).map((job) =>
                <SelectItem key={job.id} value={job.id}>{job.name}{job.archivedAt ? ' · archived' : ''}</SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
        <div>
          <FieldLabel htmlFor="map-from-filter">From</FieldLabel>
          <Input id="map-from-filter" type="date" value={fromDay} max={toDay || undefined} onChange={(event) => updateFilters({ fromDay: event.target.value })} data-testid="input-map-from" />
        </div>
        <div>
          <FieldLabel htmlFor="map-to-filter">Through</FieldLabel>
          <Input id="map-to-filter" type="date" value={toDay} min={fromDay || undefined} onChange={(event) => updateFilters({ toDay: event.target.value })} data-testid="input-map-to" />
        </div>
        <div>
          <FieldLabel htmlFor="map-kind-filter">Item type</FieldLabel>
          <Select value={kind} onValueChange={(value) => updateFilters({ kind: value as MapFilters['kind'] })}>
            <SelectTrigger id="map-kind-filter" data-testid="select-map-kind"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All item types</SelectItem>
              <SelectItem value="session">Completed sessions</SelectItem>
              <SelectItem value="planned">One-time plans</SelectItem>
              <SelectItem value="scheduled">Repeating occurrences</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <p id="text-map-result-count" className="mt-3 text-xs text-muted-foreground" aria-live="polite" data-testid="text-map-result-count">{groups.length} places · {query.data.items.length} located items{query.isFetching ? ' · Updating…' : ''}</p>
    </Panel>
    {query.data.items.length === 0 && !hasFilters ? (
      <Panel className="overflow-hidden">
        <div className="grid min-h-[300px] place-items-center rounded-xl border border-dashed border-border bg-[radial-gradient(circle,#d5d9e2_1px,transparent_1px)] bg-size-[18px_18px] px-6 text-center" data-testid="status-map-empty">
          <div className="max-w-sm">
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-accent-foreground"><MapPin className="size-5" /></span>
            <h2 className="mt-4 font-display text-2xl">Your map begins with a place</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Add a place to a job, a session, or something on your calendar. Located items will find their way here; nothing is inferred from your device.</p>
            <Button asChild className="mt-5"><Link href="/jobs" data-testid="link-map-add-place">Visit jobs <ArrowUpRight /></Link></Button>
          </div>
        </div>
      </Panel>
    ) : groups.length === 0 ? (
      <Panel>
        <div className="grid min-h-48 place-items-center rounded-xl border border-dashed border-border px-5 text-center" data-testid="status-map-filter-empty">
          <div>
            <h2 className="font-display text-xl font-medium">No items match these filters</h2>
            <p className="mt-2 text-sm text-muted-foreground">Try widening the date range or choosing a different job or item type.</p>
            <Button variant="outline" className="mt-4" onClick={clearFilters}>Clear filters</Button>
          </div>
        </div>
      </Panel>
    ) : (
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,.8fr)]">
        <Panel className="order-2 overflow-hidden p-2 sm:p-3 xl:order-none xl:col-start-1 xl:row-span-2 xl:row-start-1">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-xs font-medium text-muted-foreground">Map style</span>
            <div className="inline-flex flex-wrap gap-1" role="group" aria-label="Map style" data-testid="group-map-style">
              <Button
                type="button"
                size="sm"
                variant={mapStyle === 'street' ? 'secondary' : 'ghost'}
                aria-pressed={mapStyle === 'street'}
                onClick={() => setMapStyle('street')}
                data-testid="button-map-style-street"
              >Street</Button>
              <Button
                type="button"
                size="sm"
                variant={mapStyle === 'satellite' ? 'secondary' : 'ghost'}
                aria-pressed={mapStyle === 'satellite'}
                onClick={() => setMapStyle('satellite')}
                data-testid="button-map-style-satellite"
              >Satellite</Button>
            </div>
          </div>
          <MapCanvas
            groups={groups}
            selectedKey={selectedKey}
            onSelect={stableSelect}
            initialViewport={initialViewport}
            restoreToken={restoreState.token}
            restoredViewport={restoreState.viewport}
            preserveViewport={preserveViewport}
            onViewportChange={handleViewportChange}
            mapStyle={mapStyle}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><LocateFixed className="size-3.5 text-primary" />{groups.length} places · {query.data.items.length} located items</span>
            <span>{mapStyle === 'street' ? 'Street map © OpenStreetMap contributors' : 'Satellite imagery © Esri and its imagery sources'}</span>
          </div>
        </Panel>
        <Panel className="order-1 min-w-0 xl:order-none xl:col-start-2 xl:row-start-1">
          <div>
            <h2 id="map-places-heading" className="font-display text-2xl font-medium">Places <span className="font-sans text-sm font-normal text-muted-foreground">({groups.length})</span></h2>
            <p id="map-places-help" className="mt-1 text-xs text-muted-foreground">Choose a place here or on the map to see its sessions and plans.</p>
          </div>
          <ul aria-labelledby="map-places-heading" aria-describedby="map-places-help" className="mt-3 max-h-56 space-y-1 overflow-y-auto pr-1">
            {groups.map((group) => {
              const isSelected = group.key === selectedKey;
              return (
                <li key={group.key}>
                  <button
                    type="button"
                    aria-label={`${group.name}, ${group.items.length} ${group.items.length === 1 ? 'item' : 'items'}`}
                    aria-pressed={isSelected}
                    aria-controls="map-selected-place-details"
                    onClick={() => stableSelect(group.key)}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
                      isSelected
                        ? 'border-primary/30 bg-primary/10 text-foreground'
                        : 'border-transparent text-foreground hover:bg-muted/60'
                    }`}
                    data-testid={`button-map-place-${group.key}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <MapPin className={`size-4 shrink-0 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
                      <span className="truncate">{group.name}</span>
                    </span>
                    <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground">{group.items.length}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="sr-only" aria-live="polite" aria-atomic="true">
            {selected ? `Selected ${selected.name}, ${selected.items.length} ${selected.items.length === 1 ? 'item' : 'items'}.` : 'No place selected.'}
          </p>
          {selected && <p className="mt-3 rounded-lg bg-primary/5 px-3 py-2 text-xs text-muted-foreground">Selected <span className="font-medium text-foreground">{selected.name}</span> · {selected.items.length} {selected.items.length === 1 ? 'item' : 'items'}</p>}
        </Panel>
        <Panel className="order-3 min-h-72 min-w-0 xl:order-none xl:col-start-2 xl:row-start-2">
          <div id="map-selected-place-details">
            {selected ? (
              <section aria-labelledby="map-selected-place-heading">
                <h2 id="map-selected-place-heading" className="font-display text-2xl font-medium">{selected.name}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)}</p>
                <div className="mb-3 mt-3 flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground" data-testid="status-selected-location">
                  <MapPin className="size-4 shrink-0 text-primary" /><span className="min-w-0 truncate">{selected.name}</span><span className="ml-auto shrink-0 font-mono tabular">{selected.items.length}</span>
                </div>
                <div className="space-y-4">
                  {selectedDays.map((day) => (
                    <section key={day.key} data-testid={`section-map-day-${day.key}`}>
                      <h3 className="border-b border-border pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{day.label}</h3>
                      <ul className="divide-y divide-border">
                        {day.items.map((item) => (
                          <li key={`${item.kind}-${item.id}`} className="py-3" data-testid={`row-map-item-${item.id}`}>
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 text-sm font-medium">{item.name}</p>
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${kindTone[item.kind]}`}>{kindLabel[item.kind]}</span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">{formatMoment(item.start)}{item.end ? ` – ${new Date(item.end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</p>
                            {item.location.details && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.location.details}</p>}
                            {item.kind === 'session' && item.sessionId && <Link href={`/sessions?sessionId=${encodeURIComponent(item.sessionId)}`} className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline" data-testid={`link-map-session-${item.sessionId}`}>Open session <ArrowUpRight className="size-3" /></Link>}
                            {item.kind !== 'session' && <p className="mt-2 text-[11px] text-muted-foreground">{item.kind === 'scheduled' ? 'Repeating occurrence' : 'Planned event'}{item.occurrenceIndex != null ? ` · occurrence ${item.occurrenceIndex + 1}` : ''}</p>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              </section>
            ) : (
              <p className="grid min-h-24 place-items-center rounded-xl border border-dashed border-border px-5 text-center text-sm text-muted-foreground" role="status" data-testid="status-map-unselected">Choose a place from the list or select its marker to open its saved items.</p>
            )}
          </div>
        </Panel>
      </div>
    )}
  </div>;
}
