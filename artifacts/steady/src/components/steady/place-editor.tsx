import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bookmark, Check, ChevronDown, MapPin, Pencil, Save, Trash2, X } from 'lucide-react';
import type { Place } from '@workspace/api-client-react';
import {
  getGetPlacesQueryKey, useCreateSavedPlace, useDeleteSavedPlace, useGetPlaces,
  useRecordRecentPlace, useRenameSavedPlace,
} from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FieldLabel } from '@/components/steady/bits';
import {
  Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useNotify } from '@/lib/steady';

type PlaceValue = Place | null | undefined;

type PhotonFeature = {
  properties?: Record<string, unknown>;
  geometry?: { coordinates?: unknown };
};

type PlaceSearchResult = {
  id: string;
  place: Place;
  primary: string;
  secondary: string;
};

function propertyText(properties: Record<string, unknown>, key: string): string {
  const value = properties[key];
  return typeof value === 'string' ? value.trim() : '';
}

function toPlaceResult(feature: PhotonFeature, index: number): PlaceSearchResult | null {
  const coordinates = feature.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const longitude = Number(coordinates[0]);
  const latitude = Number(coordinates[1]);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;

  const properties = feature.properties ?? {};
  const street = propertyText(properties, 'street');
  const houseNumber = propertyText(properties, 'housenumber');
  const address = [houseNumber, street].filter(Boolean).join(' ');
  const primary = propertyText(properties, 'name') || address
    || propertyText(properties, 'city') || propertyText(properties, 'state')
    || propertyText(properties, 'country');
  if (!primary) return null;

  const secondaryParts = [
    propertyText(properties, 'locality'),
    propertyText(properties, 'district'),
    propertyText(properties, 'city'),
    propertyText(properties, 'state'),
    propertyText(properties, 'country'),
  ].filter((part, partIndex, parts) => part && part !== primary && parts.indexOf(part) === partIndex);
  const secondary = secondaryParts.join(', ');
  const name = [primary, secondary].filter(Boolean).join(', ').slice(0, 200);
  const sourceId = properties.osm_id == null ? String(index) : String(properties.osm_id);
  const sourceType = properties.osm_type == null ? 'place' : String(properties.osm_type);

  return {
    id: `${sourceType}-${sourceId}-${latitude}-${longitude}`,
    place: { name, latitude, longitude },
    primary,
    secondary,
  };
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
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [details, setDetails] = useState(value && value !== null ? value.details ?? '' : '');
  const [editingSavedId, setEditingSavedId] = useState<string | null>(null);
  const [savedLabel, setSavedLabel] = useState('');
  const library = useGetPlaces({ query: { queryKey: getGetPlacesQueryKey(), enabled: open } });
  const refreshLibrary = () => void queryClient.invalidateQueries({ queryKey: getGetPlacesQueryKey() });
  const savePlaceMutation = useCreateSavedPlace({ mutation: { onSuccess: refreshLibrary } });
  const recordRecent = useRecordRecentPlace({ mutation: { onSuccess: refreshLibrary } });
  const renamePlace = useRenameSavedPlace({ mutation: { onSuccess: refreshLibrary } });
  const deletePlace = useDeleteSavedPlace({ mutation: { onSuccess: refreshLibrary } });
  const savedPlaces = library.data?.savedPlaces ?? [];
  const recentPlaces = (library.data?.recentPlaces ?? []).filter((place) =>
    !savedPlaces.some((saved) => saved.place.latitude === place.latitude && saved.place.longitude === place.longitude));
  const selectedPlace = value && value !== null ? value : null;
  const selectedIsSaved = !!selectedPlace && savedPlaces.some((saved) =>
    saved.place.latitude === selectedPlace.latitude && saved.place.longitude === selectedPlace.longitude);
  const buttonLabel = selectedPlace?.name
    ?? (allowInherit
      ? value === null ? 'No location' : `Use ${inheritedName}`
      : 'Search a place or leave blank');
  const buttonIsPlaceholder = !selectedPlace && !(allowInherit && value === null);

  useEffect(() => {
    setDetails(value && value !== null ? value.details ?? '' : '');
  }, [value]);

  useEffect(() => {
    const searchText = query.trim();
    if (!open || searchText.length < 2) {
      setResults([]);
      setSearchState('idle');
      return;
    }

    const controller = new AbortController();
    setResults([]);
    setSearchState('idle');
    const timeout = window.setTimeout(() => {
      setSearchState('loading');
      void (async () => {
        try {
          const url = new URL('https://photon.komoot.io/api/');
          url.searchParams.set('q', searchText);
          url.searchParams.set('limit', '6');
          url.searchParams.set('lang', 'en');
          const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
          if (!response.ok) throw new Error('Place search failed');
          const payload = await response.json() as { features?: unknown };
          if (controller.signal.aborted) return;
          const features = Array.isArray(payload.features) ? payload.features as PhotonFeature[] : [];
          setResults(features.map(toPlaceResult).filter((place): place is PlaceSearchResult => place !== null));
          setSearchState('ready');
        } catch {
          if (!controller.signal.aborted) {
            setResults([]);
            setSearchState('error');
          }
        }
      })();
    }, 350);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [open, query]);

  const choose = (next: PlaceValue) => {
    onChange(next);
    if (next) recordRecent.mutate({ data: next }, { onError: (error) => notify.fail(error, 'Could not update recent places') });
    setOpen(false);
    setQuery('');
    setResults([]);
    setSearchState('idle');
  };

  const changeDetails = (nextDetails: string) => {
    setDetails(nextDetails);
    if (selectedPlace) onChange({ ...selectedPlace, details: nextDetails.trim() ? nextDetails : undefined });
  };

  const startRename = (id: string, label: string) => {
    setEditingSavedId(id);
    setSavedLabel(label);
  };

  const saveRenamedPlace = (id: string) => {
    renamePlace.mutate({ id, data: { label: savedLabel.trim() } }, {
      onSuccess: () => {
        setEditingSavedId(null);
        notify.ok('Saved place renamed');
      },
      onError: (error) => notify.fail(error),
    });
  };

  const saveCurrentPlace = () => {
    if (!selectedPlace) return;
    savePlaceMutation.mutate({ data: { label: selectedPlace.name, place: selectedPlace } }, {
      onSuccess: () => notify.ok('Place saved'),
      onError: (error) => notify.fail(error),
    });
  };

  return (
    <section className="rounded-2xl border border-border bg-muted/25 p-4" data-testid={`place-editor-${idBase}`}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><MapPin className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Place <span className="font-normal text-muted-foreground">(optional)</span></p>
          <p className="mt-0.5 text-xs text-muted-foreground">Search by place name or address. You can leave this empty.</p>
        </div>
      </div>
      <Popover open={open} onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        setQuery('');
        if (!nextOpen) {
          setResults([]);
          setSearchState('idle');
        }
      }}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="mt-3 w-full justify-between bg-background text-left font-normal"
            data-testid={`button-place-search-${idBase}`}
          >
            <span className={cn('flex min-w-0 items-center gap-2 truncate', buttonIsPlaceholder && 'text-muted-foreground')}>
              {selectedPlace && <MapPin className="size-4 shrink-0" />}
              <span className="truncate">{buttonLabel}</span>
            </span>
            <ChevronDown className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0">
          <Command shouldFilter={false}>
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder="Search a place or address…"
              aria-label="Search a place or address"
              data-testid={`input-place-search-${idBase}`}
            />
            <CommandList>
              {savedPlaces.length > 0 && <CommandGroup heading="Saved places">
                {savedPlaces.map((saved) => (
                  <div key={saved.id} className="flex items-center gap-1 px-1">
                    {editingSavedId === saved.id ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1 py-1">
                        <Input
                          value={savedLabel}
                          maxLength={100}
                          aria-label={`Rename ${saved.label}`}
                          onChange={(event) => setSavedLabel(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') { event.preventDefault(); saveRenamedPlace(saved.id); }
                            if (event.key === 'Escape') setEditingSavedId(null);
                          }}
                          data-testid={`input-saved-place-name-${idBase}-${saved.id}`}
                        />
                        <Button type="button" size="icon" variant="ghost" aria-label="Save name"
                          disabled={!savedLabel.trim() || renamePlace.isPending}
                          onClick={() => saveRenamedPlace(saved.id)}>
                          <Save className="size-4" />
                        </Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Cancel rename"
                          onClick={() => setEditingSavedId(null)}>
                          <X className="size-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <CommandItem
                          className="min-w-0 flex-1"
                          value={`saved-${saved.label}-${saved.place.name}-${saved.id}`}
                          onSelect={() => choose(saved.place)}
                          data-testid={`button-saved-place-${idBase}-${saved.id}`}
                        >
                          <Bookmark className="size-4 shrink-0" />
                          <span className="min-w-0">
                            <span className="block truncate">{saved.label}</span>
                            {saved.place.name !== saved.label && <span className="block truncate text-xs text-muted-foreground">{saved.place.name}</span>}
                          </span>
                        </CommandItem>
                        <Button type="button" size="icon" variant="ghost" aria-label={`Rename ${saved.label}`}
                          onClick={() => startRename(saved.id, saved.label)}
                          data-testid={`button-rename-saved-place-${idBase}-${saved.id}`}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${saved.label}`}
                          disabled={deletePlace.isPending}
                          onClick={() => deletePlace.mutate({ id: saved.id }, {
                            onSuccess: () => notify.ok('Saved place removed'),
                            onError: (error) => notify.fail(error),
                          })}
                          data-testid={`button-remove-saved-place-${idBase}-${saved.id}`}>
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    )}
                  </div>
                ))}
              </CommandGroup>}
              {recentPlaces.length > 0 && <CommandGroup heading="Recently used">
                {recentPlaces.map((place, index) => (
                  <CommandItem
                    key={`${place.latitude}-${place.longitude}`}
                    value={`recent-${place.name}-${index}`}
                    onSelect={() => choose(place)}
                    data-testid={`button-recent-place-${idBase}-${index}`}
                  >
                    <MapPin className="size-4" />
                    <span className="min-w-0 truncate">{place.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>}
              {library.isLoading && <p className="px-3 py-2 text-xs text-muted-foreground">Loading saved places…</p>}
              {library.error && <p className="px-3 py-2 text-xs text-destructive" role="status">Saved places are unavailable. Try reopening this list.</p>}
              {allowInherit && <>
                <CommandGroup heading="Location">
                  <CommandItem
                    value={`job-default-${inheritedName}`}
                    onSelect={() => choose(undefined)}
                    data-testid={`button-place-inherit-${idBase}`}
                  >
                    <Check className={cn('size-4', value === undefined ? 'opacity-100' : 'opacity-0')} />
                    <span>Use {inheritedName}</span>
                  </CommandItem>
                  <CommandItem
                    value="no-location"
                    onSelect={() => choose(null)}
                    data-testid={`button-place-none-${idBase}`}
                  >
                    <Check className={cn('size-4', value === null ? 'opacity-100' : 'opacity-0')} />
                    <span>No location</span>
                  </CommandItem>
                </CommandGroup>
                <CommandSeparator />
              </>}
              {!allowInherit && <CommandGroup heading="Location">
                <CommandItem
                  value="leave-empty"
                  onSelect={() => choose(null)}
                  data-testid={`button-place-clear-${idBase}`}
                >
                  <Check className={cn('size-4', value === null ? 'opacity-100' : 'opacity-0')} />
                  <span>Leave empty</span>
                </CommandItem>
              </CommandGroup>}
              {query.trim().length < 2 && <p className="px-3 py-3 text-xs text-muted-foreground">Type at least two characters to search.</p>}
              {searchState === 'loading' && <p className="px-3 py-3 text-xs text-muted-foreground">Searching places…</p>}
              {searchState === 'error' && <p className="px-3 py-3 text-xs text-destructive" role="status">Place search is unavailable right now. Try again shortly.</p>}
              {searchState === 'ready' && results.length === 0 && <p className="px-3 py-3 text-xs text-muted-foreground">No places found. Try a nearby city or address.</p>}
              {results.length > 0 && <CommandGroup heading="Search results">
                {results.map((result) => (
                  <CommandItem
                    key={result.id}
                    value={`${result.place.name}-${result.id}`}
                    onSelect={() => choose(result.place)}
                    data-testid={`button-place-result-${idBase}-${result.id}`}
                  >
                    <MapPin className="size-4" />
                    <span className="min-w-0">
                      <span className="block truncate">{result.primary}</span>
                      {result.secondary && <span className="block truncate text-xs text-muted-foreground">{result.secondary}</span>}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selectedPlace && <div className="mt-3">
        <FieldLabel htmlFor={`${idBase}-details`}>Details <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
        <Textarea
          id={`${idBase}-details`}
          value={details}
          maxLength={1000}
          rows={2}
          disabled={disabled}
          onChange={(event) => changeDetails(event.target.value)}
          placeholder="Room, entrance, or a note for yourself"
          data-testid={`input-place-details-${idBase}`}
        />
      </div>}
      {selectedPlace && <div className="mt-2">
        {selectedIsSaved
          ? <p className="text-xs text-muted-foreground">This place is in your saved places list.</p>
          : <Button type="button" variant="outline" size="sm" disabled={savePlaceMutation.isPending}
              onClick={saveCurrentPlace} data-testid={`button-save-place-${idBase}`}>
              <Bookmark className="size-4" /> {savePlaceMutation.isPending ? 'Saving…' : 'Save this place'}
            </Button>}
      </div>}
      <p className="mt-2 text-[11px] text-muted-foreground">
        Place search uses Photon with OpenStreetMap data. Search text is sent to <a className="underline underline-offset-2" href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon</a>.
      </p>
    </section>
  );
}
