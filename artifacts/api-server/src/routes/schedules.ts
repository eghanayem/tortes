import { randomUUID } from "node:crypto";
import {
  CreateScheduleBody, UpdateScheduleBody, UpdateScheduleParams, DeleteScheduleParams,
  UpdateScheduleOccurrenceBody, UpdateScheduleOccurrenceParams,
} from "@workspace/api-zod";
import type { MutationRegistrar } from "./jobs";
import { canClockInJob } from "../lib/jobs-model";
import { requireValue, checkName } from "../lib/tracker-records";
import { occurrence, recurrenceIndex, validateRecurrence } from "../lib/recurrence";
import { migrateNotes, setScheduleNotes } from "../lib/session-notes";
import { scheduleCutoff, validateScheduleEnding } from "../lib/schedule-ending";
import { normalizePlace } from "../lib/location-model";

export function installScheduleRoutes(mutate: MutationRegistrar): void {
  mutate("post", "/steady/schedules", CreateScheduleBody, (records, input) => {
    canClockInJob(records, input.jobId);
    validateRecurrence(input.every, input.timezone);
    requireValue(Number.isFinite(Date.parse(input.start)), "Choose a valid schedule start.");
    requireValue(Date.parse(input.start) === Date.parse(input.every.anchor), "The recurrence anchor must equal the schedule start.");
    validateScheduleEnding(input);
    requireValue(input.durationMinutes > 0 && Number.isFinite(input.durationMinutes), "Enter a positive session duration.");
    requireValue(input.durationMinutes * 60000 <= occurrence(input.every, 1, input.timezone) - Date.parse(input.start),
      "Scheduled duration cannot be longer than its repeat interval.");
    const id = randomUUID();
    const schedule = {
      ...input, location: normalizePlace(input.location), name: checkName(input.name), id, enabled: true, askForReview: input.askForReview ?? true,
      publishToCalendar: input.publishToCalendar ?? true, publishOverrides: {}, cancelledOccurrences: [],
      exhausted: false, nextStart: input.start, skipped: 0, lastIssue: null,
    };
    migrateNotes(schedule, id);
    setScheduleNotes(schedule, schedule.noteEntries!);
    (records.schedules ??= []).push(schedule);
    (records.scheduleCursors ??= {})[id] = 0;
  });
  mutate("patch", "/steady/schedules/:id", UpdateScheduleBody, (records, input, req) => {
    const id = UpdateScheduleParams.parse(req.params).id;
    const schedule = records.schedules?.find(s => s.id === id);
    requireValue(schedule, "Schedule not found.", 404);
    requireValue(!(input.useJobDefaultLocation && input.location !== undefined),
      "Choose the job default or a specific location, not both.");
    const ending = { ...schedule,
      endsOn: input.endsOn !== undefined ? input.endsOn : schedule.endsOn,
      endsAt: input.endsAt !== undefined ? input.endsAt : schedule.endsAt };
    validateScheduleEnding(ending);
    schedule.endsOn = ending.endsOn; schedule.endsAt = ending.endsAt;
    schedule.exhausted = Date.parse(schedule.nextStart) > scheduleCutoff(schedule);
    if (input.name !== undefined) schedule.name = checkName(input.name);
    if (input.askForReview !== undefined) schedule.askForReview = input.askForReview;
    if (input.publishToCalendar !== undefined) schedule.publishToCalendar = input.publishToCalendar;
    if (input.useJobDefaultLocation) delete schedule.location;
    else if (input.location !== undefined) schedule.location = normalizePlace(input.location) ?? null;
    if (input.noteEntries !== undefined) setScheduleNotes(schedule, input.noteEntries);
    else if (input.notes !== undefined) {
      requireValue(input.notes === schedule.notes, "Refresh the page to edit phase-separated schedule notes.", 410);
    }
    if (input.enabled !== undefined && input.enabled !== schedule.enabled) {
      if (input.enabled) {
        canClockInJob(records, schedule.jobId);
        // Resuming never fills the period for which the schedule was paused.
        const index = Math.max(records.scheduleCursors?.[id] ?? 0,
          recurrenceIndex(schedule.every, Date.now(), schedule.timezone) + 1);
        (records.scheduleCursors ??= {})[id] = index;
        schedule.nextStart = new Date(occurrence(schedule.every, index, schedule.timezone)).toISOString();
        schedule.exhausted = Date.parse(schedule.nextStart) > scheduleCutoff(schedule);
      }
      schedule.enabled = input.enabled;
    }
  });
  mutate("patch", "/steady/schedules/:id/occurrences/:index", UpdateScheduleOccurrenceBody, (records, input, req) => {
    const { id, index } = UpdateScheduleOccurrenceParams.parse(req.params);
    const schedule = records.schedules?.find(item => item.id === id);
    requireValue(schedule, "Schedule not found.", 404);
    const start = occurrence(schedule.every, index, schedule.timezone);
    requireValue(start <= scheduleCutoff(schedule), "This occurrence is outside the schedule range.", 409);
    requireValue(start >= Date.now(), "Past occurrences are managed from Sessions.", 409);
    requireValue(!records.plannedSessions?.some(plan =>
      plan.scheduleId === id && plan.occurrenceIndex === index),
    "This occurrence is already in the review queue; update or delete that planned event instead.", 409);

    schedule.publishOverrides ??= {};
    schedule.cancelledOccurrences ??= [];
    schedule.publishOverrides[String(index)] = input.publishToCalendar && !input.cancelled;
    if (input.cancelled && !schedule.cancelledOccurrences.includes(index)) {
      schedule.cancelledOccurrences.push(index);
      schedule.cancelledOccurrences.sort((a, b) => a - b);
    } else if (!input.cancelled) {
      schedule.cancelledOccurrences = schedule.cancelledOccurrences.filter(item => item !== index);
    }
  });
  mutate("delete", "/steady/schedules/:id", { parse: () => ({}) }, (records, _input, req) => {
    const id = DeleteScheduleParams.parse(req.params).id;
    const schedule = records.schedules?.find(s => s.id === id);
    requireValue(schedule, "Schedule not found.", 404);
    // Keep a deleted schedule's place on its pending occurrences; completed
    // sessions already own their independent location snapshots.
    if (schedule.location !== undefined) for (const plan of records.plannedSessions ?? []) {
      if (plan.scheduleId === id && plan.location === undefined && !plan.useJobDefaultLocation)
        plan.location = structuredClone(schedule.location);
    }
    records.schedules = records.schedules!.filter(s => s.id !== id);
    delete records.scheduleCursors?.[id];
    // Generated session provenance remains; removing a schedule is not erasure.
  });
}
