import { randomUUID } from "node:crypto";
import { CreateScheduleBody, UpdateScheduleBody, UpdateScheduleParams, DeleteScheduleParams } from "@workspace/api-zod";
import type { MutationRegistrar } from "./jobs";
import { canTrackJob } from "../lib/jobs-model";
import { requireValue, checkName } from "../lib/tracker-records";
import { occurrence, recurrenceIndex, validateRecurrence } from "../lib/recurrence";

export function installScheduleRoutes(mutate: MutationRegistrar): void {
  mutate("post", "/steady/schedules", CreateScheduleBody, (records, input) => {
    canTrackJob(records, input.jobId);
    validateRecurrence(input.every, input.timezone);
    requireValue(Number.isFinite(Date.parse(input.start)), "Choose a valid schedule start.");
    requireValue(Date.parse(input.start) === Date.parse(input.every.anchor), "The recurrence anchor must equal the schedule start.");
    requireValue(input.durationMinutes > 0 && Number.isFinite(input.durationMinutes), "Enter a positive session duration.");
    requireValue(input.durationMinutes * 60000 <= occurrence(input.every, 1, input.timezone) - Date.parse(input.start),
      "Scheduled duration cannot be longer than its repeat interval.");
    const id = randomUUID();
    (records.schedules ??= []).push({
      ...input, name: checkName(input.name), id, enabled: true, nextStart: input.start, skipped: 0, lastIssue: null,
    });
    (records.scheduleCursors ??= {})[id] = 0;
  });
  mutate("patch", "/steady/schedules/:id", UpdateScheduleBody, (records, input, req) => {
    const id = UpdateScheduleParams.parse(req.params).id;
    const schedule = records.schedules?.find(s => s.id === id);
    requireValue(schedule, "Schedule not found.", 404);
    if (input.name !== undefined) schedule.name = checkName(input.name);
    if (input.notes !== undefined) schedule.notes = input.notes;
    if (input.enabled !== undefined && input.enabled !== schedule.enabled) {
      if (input.enabled) {
        canTrackJob(records, schedule.jobId);
        // Resuming never fills the period for which the schedule was paused.
        const index = Math.max(records.scheduleCursors?.[id] ?? 0,
          recurrenceIndex(schedule.every, Date.now(), schedule.timezone) + 1);
        (records.scheduleCursors ??= {})[id] = index;
        schedule.nextStart = new Date(occurrence(schedule.every, index, schedule.timezone)).toISOString();
      }
      schedule.enabled = input.enabled;
    }
  });
  mutate("delete", "/steady/schedules/:id", { parse: () => ({}) }, (records, _input, req) => {
    const id = DeleteScheduleParams.parse(req.params).id;
    requireValue(records.schedules?.some(s => s.id === id), "Schedule not found.", 404);
    records.schedules = records.schedules!.filter(s => s.id !== id);
    delete records.scheduleCursors?.[id];
    // Generated session provenance remains; removing a schedule is not erasure.
  });
}
