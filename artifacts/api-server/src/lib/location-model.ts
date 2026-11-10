import type { Snapshot, Records } from "./tracker-records";
import type { PlannedSessionRecord } from "./tracker-records";
import { requireValue } from "./tracker-records";

export type Place = NonNullable<Snapshot["jobs"][number]["defaultLocation"]>;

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
