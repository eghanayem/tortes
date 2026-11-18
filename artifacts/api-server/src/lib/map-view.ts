import { GetMapViewResponse } from "@workspace/api-zod";
import type { Records } from "./tracker-records";
import { effectiveLocation, plannedLocation } from "./location-model";
import { occurrence, recurrenceIndex } from "./recurrence";
import { scheduleCutoff } from "./schedule-ending";

type MapItem = ReturnType<typeof GetMapViewResponse.parse>["items"][number];
const PROJECTION_DAYS = 366;
const MAX_PROJECTED_OCCURRENCES = 5000;

export type MapViewFilters = {
  jobId?: string;
  from?: string;
  to?: string;
  kind?: MapItem["kind"];
};

export function mapView(records: Records, now = Date.now(), filters: MapViewFilters = {}): ReturnType<typeof GetMapViewResponse.parse> {
  const items: MapItem[] = [];
  const jobName = (id: string) => records.jobs?.find(job => job.id === id)?.name
    ?? records.activities.find(activity => activity.id === id)?.name ?? "Deleted job";

  for (const session of records.sessions) {
    if (!session.end || !session.location) continue;
    const job = jobName(session.activityId);
    items.push({
      id: session.id,
      kind: "session",
      jobId: session.activityId,
      name: session.task.trim() ? `${job}: ${session.task.trim()}` : job,
      start: session.start,
      end: session.end,
      location: structuredClone(session.location),
      sessionId: session.id,
    });
  }

  const plans = records.plannedSessions ?? [];
  const planKeys = new Set<string>();
  for (const plan of plans) {
    if (plan.kind === "schedule" && plan.scheduleId && plan.occurrenceIndex !== null)
      planKeys.add(`${plan.scheduleId}:${plan.occurrenceIndex}`);
    if (!["planned", "needs_review"].includes(plan.status)) continue;
    const location = plannedLocation(records, plan);
    if (!location) continue;
    items.push({
      id: plan.id,
      kind: "planned",
      jobId: plan.jobId,
      name: `${jobName(plan.jobId)}: ${plan.name}`,
      start: plan.start,
      end: plan.end,
      location,
      planId: plan.id,
      ...(plan.scheduleId ? { scheduleId: plan.scheduleId } : {}),
      ...(plan.occurrenceIndex === null ? {} : { occurrenceIndex: plan.occurrenceIndex }),
    });
  }
  for (const session of records.sessions) {
    if (session.scheduleId && session.scheduleOccurrenceIndex !== undefined)
      planKeys.add(`${session.scheduleId}:${session.scheduleOccurrenceIndex}`);
  }

  const horizon = now + PROJECTION_DAYS * 24 * 60 * 60 * 1000;
  let projected = 0;
  let recurringTruncated = false;
  scheduleLoop:
  for (const schedule of records.schedules ?? []) {
    if (!schedule.enabled) continue;
    const location = effectiveLocation(records, schedule.jobId, schedule.location);
    if (!location) continue;
    const duration = schedule.durationMinutes * 60000;
    const firstRelevant = Math.max(0, recurrenceIndex(schedule.every, now - duration, schedule.timezone));
    let index = Math.max(records.scheduleCursors?.[schedule.id] ?? 0, firstRelevant);
    while (true) {
      const start = occurrence(schedule.every, index, schedule.timezone);
      if (start > horizon || start > scheduleCutoff(schedule)) break;
      const key = `${schedule.id}:${index}`;
      if (!schedule.cancelledOccurrences?.includes(index) && !planKeys.has(key) && start + duration > now) {
        if (projected >= MAX_PROJECTED_OCCURRENCES) {
          recurringTruncated = true;
          break scheduleLoop;
        }
        items.push({
          id: `schedule:${schedule.id}:${index}`,
          kind: "scheduled",
          jobId: schedule.jobId,
          name: `${jobName(schedule.jobId)}: ${schedule.name}`,
          start: new Date(start).toISOString(),
          end: new Date(start + duration).toISOString(),
          location: structuredClone(location),
          scheduleId: schedule.id,
          occurrenceIndex: index,
        });
        projected++;
      }
      index++;
    }
  }
  const from = filters.from ? Date.parse(filters.from) : Number.NEGATIVE_INFINITY;
  const to = filters.to ? Date.parse(filters.to) : Number.POSITIVE_INFINITY;
  const filteredItems = items.filter(item =>
    (!filters.jobId || item.jobId === filters.jobId)
    && (!filters.kind || item.kind === filters.kind)
    && Date.parse(item.start) >= from
    && Date.parse(item.start) < to
  );
  return GetMapViewResponse.parse({
    items: filteredItems,
    recurringHorizonEnd: new Date(horizon).toISOString(),
    recurringTruncated,
  });
}
