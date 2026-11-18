import type { Snapshot, Records } from "./tracker-records";
import type { PlannedSessionRecord } from "./tracker-records";
import { requireValue } from "./tracker-records";

export type Place = NonNullable<Snapshot["jobs"][number]["defaultLocation"]>;
export type SavedPlace = { id: string; label: string; place: Place };
export type PlaceLibrary = { savedPlaces: SavedPlace[]; recentPlaces: Place[] };

const MAX_RECENT_PLACES = 8;

export function normalizePlace(value: Place | null | undefined): Place | null | undefined {
  if (value == null) return value;
  const name = value.name.trim();
  requireValue(name.length > 0, "Enter a place name.");
  requireValue(Number.isFinite(value.latitude) && value.latitude >= -90 && value.latitude <= 90,
    "Enter a latitude between -90 and 90.");
  requireValue(Number.isFinite(value.longitude) && value.longitude >= -180 && value.longitude <= 180,
    "Enter a longitude between -180 and 180.");
  const details = value.details?.trim();
  return { name, latitude: value.latitude, longitude: value.longitude, ...(details ? { details } : {}) };
}

export function effectiveLocation(
  records: Records,
  jobId: string,
  override: Place | null | undefined,
): Place | null {
  const location = override === undefined
    ? records.jobs?.find(job => job.id === jobId)?.defaultLocation
    : override;
  return location ? structuredClone(location) : null;
}

export function plannedLocation(records: Records, plan: PlannedSessionRecord): Place | null {
  const scheduleLocation = plan.scheduleId
    ? records.schedules?.find(schedule => schedule.id === plan.scheduleId)?.location
    : undefined;
  const override = plan.location !== undefined ? plan.location
    : plan.useJobDefaultLocation ? undefined : scheduleLocation;
  return effectiveLocation(records, plan.jobId, override);
}

export function getPlaceLibrary(records: Records): PlaceLibrary {
  return {
    savedPlaces: structuredClone(records.savedPlaces ?? []),
    recentPlaces: structuredClone(records.recentPlaces ?? []),
  };
}

export function recordRecentPlace(records: Records, value: Place): void {
  const place = normalizePlace(value)!;
  const recent = records.recentPlaces ?? [];
  records.recentPlaces = [
    place,
    ...recent.filter(item => item.latitude !== place.latitude || item.longitude !== place.longitude),
  ].slice(0, MAX_RECENT_PLACES);
}

export function savePlace(records: Records, id: string, label: string, value: Place): void {
  const normalizedLabel = label.trim();
  requireValue(normalizedLabel.length > 0 && normalizedLabel.length <= 100, "Enter a saved place name up to 100 characters.");
  const place = normalizePlace(value)!;
  const saved = records.savedPlaces ??= [];
  requireValue(!saved.some(item => item.place.latitude === place.latitude && item.place.longitude === place.longitude),
    "This place is already saved.");
  saved.push({ id, label: normalizedLabel, place });
}

export function renameSavedPlace(records: Records, id: string, label: string): void {
  const saved = records.savedPlaces ?? [];
  const place = saved.find(item => item.id === id);
  requireValue(place, "Saved place not found.", 404);
  const normalizedLabel = label.trim();
  requireValue(normalizedLabel.length > 0 && normalizedLabel.length <= 100, "Enter a saved place name up to 100 characters.");
  place.label = normalizedLabel;
}

export function removeSavedPlace(records: Records, id: string): void {
  const saved = records.savedPlaces ?? [];
  requireValue(saved.some(item => item.id === id), "Saved place not found.", 404);
  records.savedPlaces = saved.filter(item => item.id !== id);
}
