import { randomUUID } from "node:crypto";
import {
  CreatePlannedSessionBody, UpdatePlannedSessionBody, UpdatePlannedSessionParams,
  DeletePlannedSessionParams, ConfirmPlannedSessionBody, ConfirmPlannedSessionParams,
  SkipPlannedSessionBody, SkipPlannedSessionParams,
} from "@workspace/api-zod";
import type { MutationRegistrar } from "./jobs";
import { canClockInJob } from "../lib/jobs-model";
import {
  activityById, assertNoOverlap, checkName, requireValue, type PlannedSessionRecord,
  type Records,
} from "../lib/tracker-records";
import { assertNoPlannedOverlap, recordPlannedSession, savePlannedSession, validatePlanRange } from "../lib/planned-sessions";
import { validateNotes } from "../lib/session-notes";
import { effectiveLocation, normalizePlace } from "../lib/location-model";

function findPlan(records: Records, id: string): PlannedSessionRecord {
  const plan = records.plannedSessions?.find(item => item.id === id);
  requireValue(plan, "Planned event not found.", 404);
  return plan;
}

function validateNewRange(records: Records, start: string, end: string, excludeId?: string): { start: string; end: string } {
  validatePlanRange(start, end, Date.now(), true);
  const begin = Date.parse(start), finish = Date.parse(end);
  assertNoOverlap(records, begin, finish);
  assertNoPlannedOverlap(records, begin, finish, excludeId);
  return { start: new Date(begin).toISOString(), end: new Date(finish).toISOString() };
}

export function installPlannedSessionRoutes(mutate: MutationRegistrar): void {
  mutate("post", "/steady/planned-sessions", CreatePlannedSessionBody, (records, input) => {
    canClockInJob(records, input.jobId);
    const range = validateNewRange(records, input.start, input.end);
    const noteEntries = input.noteEntries ?? [];
    validateNotes(noteEntries);
    recordPlannedSession(records, {
      id: randomUUID(),
      kind: "event",
      jobId: input.jobId,
      name: checkName(input.name),
      ...range,
      noteEntries: structuredClone(noteEntries),
      location: normalizePlace(input.location),
      askForReview: input.askForReview ?? true,
      publishToCalendar: input.publishToCalendar ?? true,
      status: "planned",
      scheduleId: null,
      occurrenceIndex: null,
      sessionId: null,
      createdAt: new Date().toISOString(),
      lastIssue: null,
    });
  });

  mutate("patch", "/steady/planned-sessions/:id", UpdatePlannedSessionBody, (records, input, req) => {
    const { id } = UpdatePlannedSessionParams.parse(req.params);
    const plan = findPlan(records, id);
    requireValue(["planned", "needs_review"].includes(plan.status),
      "Only a pending planned event can be edited here. Edit saved sessions from Sessions.", 409);
    if (plan.kind === "schedule") {
      requireValue(!(input.useJobDefaultLocation && input.location !== undefined),
        "Choose the job default or a specific location, not both.");
      requireValue(Object.keys(input).every(key => key === "publishToCalendar" || key === "location" || key === "useJobDefaultLocation"),
      "A scheduled occurrence only allows its location and calendar publication settings to be edited here.", 409);
      if (input.publishToCalendar !== undefined) plan.publishToCalendar = input.publishToCalendar;
      if (input.useJobDefaultLocation) {
        delete plan.location;
        plan.useJobDefaultLocation = true;
      } else if (input.location !== undefined) {
        plan.location = normalizePlace(input.location) ?? null;
        delete plan.useJobDefaultLocation;
      }
      return;
    }
    const jobId = input.jobId ?? plan.jobId;
    if (jobId === plan.jobId) activityById(records, jobId, true);
    else canClockInJob(records, jobId);
    const range = validateNewRange(records, input.start ?? plan.start, input.end ?? plan.end, plan.id);
    const noteEntries = input.noteEntries ?? plan.noteEntries;
    validateNotes(noteEntries);
    requireValue(!(input.useJobDefaultLocation && input.location !== undefined),
      "Choose the job default or a specific location, not both.");
    plan.jobId = jobId;
    if (input.name !== undefined) plan.name = checkName(input.name);
    plan.start = range.start;
    plan.end = range.end;
    plan.noteEntries = structuredClone(noteEntries);
    if (input.askForReview !== undefined) plan.askForReview = input.askForReview;
    if (input.publishToCalendar !== undefined) plan.publishToCalendar = input.publishToCalendar;
    if (input.useJobDefaultLocation) {
      delete plan.location;
      plan.useJobDefaultLocation = true;
    } else if (input.location !== undefined) {
      plan.location = normalizePlace(input.location) ?? null;
      delete plan.useJobDefaultLocation;
    }
    if (plan.status === "needs_review" && Date.parse(plan.end) > Date.now()) plan.status = "planned";
    plan.lastIssue = null;
  });

  mutate("delete", "/steady/planned-sessions/:id", { parse: (value: unknown) => value }, (records, _input, req) => {
    const { id } = DeletePlannedSessionParams.parse(req.params);
    const plan = findPlan(records, id);
    requireValue(!plan.sessionId &&
      ["planned", "needs_review", "skipped", "skipped_conflict"].includes(plan.status),
    "Saved sessions are managed from Sessions.", 409);
    records.plannedSessions = records.plannedSessions!.filter(item => item.id !== id);
  });

  mutate("post", "/steady/planned-sessions/:id/confirm", ConfirmPlannedSessionBody, (records, input, req) => {
    const { id } = ConfirmPlannedSessionParams.parse(req.params);
    const plan = findPlan(records, id);
    requireValue(plan.status === "needs_review", "This planned event is no longer waiting for review.", 409);
    if (input.dontAskAgain) {
      requireValue(plan.scheduleId, "Only a repeating schedule can stop future review prompts.");
      const schedule = records.schedules?.find(item => item.id === plan.scheduleId);
      requireValue(schedule, "The repeating schedule no longer exists.", 409);
      schedule.askForReview = false;
    }
    savePlannedSession(records, plan, "confirmed", {
      jobId: input.jobId,
      name: checkName(input.name),
      start: input.start,
      end: input.end,
      noteEntries: input.noteEntries ?? plan.noteEntries,
      location: input.location,
    });
  });

  mutate("post", "/steady/planned-sessions/:id/skip", SkipPlannedSessionBody, (records, input, req) => {
    const { id } = SkipPlannedSessionParams.parse(req.params);
    const plan = findPlan(records, id);
    requireValue(input.expectedStatus === plan.status && plan.status === "needs_review",
      "This planned event is no longer waiting for review.", 409);
    plan.status = "skipped";
  });
}
