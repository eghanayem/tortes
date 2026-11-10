import { randomUUID } from "node:crypto";
import type { Request } from "express";
import {
  CreateJobBody, UpdateJobBody, UpdateJobParams, CreateGoalBody, UpdateGoalBody,
  UpdateGoalParams, SetGoalCheckinBody, CreateGoalEntryBody, UpdateGoalEntryBody, UpdateGoalEntryParams,
  DeleteJobParams, DeleteGoalParams, DeleteGoalEntryParams,
} from "@workspace/api-zod";
import { type Records, checkName, checkColor, requireValue, activeSession, validateSessionTimes } from "../lib/tracker-records";
import {
  jobById, jobPath, eraseJob, validateParent, validateTargets, goalById, saveGoalVersion, validateGoalStart,
  correctGoalStart, eraseGoal, canTrackJob, sessionJobPath, sessionJobEdges, validateQuantityGoal,
} from "../lib/jobs-model";
import { dayKey, validDay } from "../lib/tracker-time";
import { validateRecurrence } from "../lib/recurrence";
import { validateEligibility, goalEligibleOn } from "../lib/date-eligibility";
import { normalizePlace, effectiveLocation } from "../lib/location-model";

export type MutationRegistrar = <T>(
  method: "post" | "patch" | "put" | "delete", path: string, schema: { parse: (input: unknown) => T },
  fn: (records: Records, input: T, req: Request) => void,
) => void;

export function installJobRoutes(mutate: MutationRegistrar): void {
  mutate("post", "/steady/jobs", CreateJobBody, (records, input) => {
    if (input.eligibility) validateEligibility(input.eligibility);
    const parents = [...new Set(input.parentIds ?? (input.parentId ? [input.parentId] : []))];
    for (const parent of parents) validateParent(records, null, parent);
    const id = randomUUID(), now = new Date().toISOString();
    records.jobs!.push({
      ...input, id, name: checkName(input.name), color: checkColor(input.color),
      description: input.description?.trim() ?? "",
      defaultLocation: normalizePlace(input.defaultLocation),
      parentIds: parents, parentId: parents[0] ?? null, trackDirect: input.trackDirect ?? true,
      clockInEnabled: input.clockInEnabled ?? true, goalMode: "all",
      createdAt: now, archivedAt: null,
    });
    records.activePeriods[id] = [{ start: now, end: null }];
    (records.jobModes ??= {})[id] = [{ effectiveOn: dayKey(now, records.timezone), mode: "all" }];
  });

  mutate("patch", "/steady/jobs/:id", UpdateJobBody, (records, input, req) => {
    const { id } = UpdateJobParams.parse(req.params);
    const job = jobById(records, id, true);
    const now = new Date().toISOString(), today = dayKey(now, records.timezone);
    if (input.parentIds !== undefined || input.parentId !== undefined) {
      const parents = [...new Set(input.parentIds ?? (input.parentId ? [input.parentId] : []))];
      for (const parent of parents) validateParent(records, id, parent);
      requireValue(!activeSession(records) ||
        !jobPath(records, activeSession(records)!.activityId).includes(id),
      "Clock out before moving a job that is currently being tracked.");
      job.parentIds = parents; job.parentId = parents[0] ?? null;
    }
    if (input.trackDirect !== undefined) {
      requireValue(input.trackDirect || activeSession(records)?.activityId !== id,
        "Clock out before disabling direct tracking.");
      job.trackDirect = input.trackDirect;
    }
    if (input.clockInEnabled !== undefined) {
      requireValue(input.clockInEnabled || activeSession(records)?.activityId !== id,
        "Clock out of this job before disabling its clock-in.");
      job.clockInEnabled = input.clockInEnabled;
    }
    if (input.name !== undefined) job.name = checkName(input.name);
    if (input.description !== undefined) job.description = input.description.trim();
    if (input.defaultLocation !== undefined) job.defaultLocation = normalizePlace(input.defaultLocation) ?? null;
    if (input.eligibility !== undefined) {
      validateEligibility(input.eligibility);
      job.eligibility = input.eligibility;
    }
    if (input.color !== undefined) job.color = checkColor(input.color);
    if (input.kind !== undefined) job.kind = input.kind;
    requireValue(input.goalMode === undefined || input.goalMode === "all", "Every selected goal must be met. Deselect goals you do not want to count.");
    if (input.goalMode !== undefined && input.goalMode !== job.goalMode) {
      const history = (records.jobModes ??= {})[id] ??= [{
        effectiveOn: dayKey(job.createdAt, records.timezone), mode: job.goalMode,
      }];
      const existing = history.find(v => v.effectiveOn === today);
      if (existing) existing.mode = input.goalMode; else history.push({ effectiveOn: today, mode: input.goalMode });
      job.goalMode = input.goalMode;
    }
    if (input.archived === true && !job.archivedAt) {
      requireValue(!activeSession(records) || !jobPath(records, activeSession(records)!.activityId).includes(id),
        "Clock out of this job or its sub-jobs before archiving it.");
      requireValue(!(records.breakIntervals ?? []).some(b => !b.end && (b.jobId === id || b.jobPath?.includes(id))),
        "Stop the active break before archiving a job used by it.");
      job.archivedAt = now;
      const periods = records.activePeriods[id] ??= [{ start: job.createdAt, end: null }];
      if (periods.at(-1)) periods.at(-1)!.end = now;
      for (const schedule of records.schedules ?? []) if (schedule.jobId === id) schedule.enabled = false;
    }
    if (input.archived === false && job.archivedAt) {
      job.archivedAt = null;
      (records.activePeriods[id] ??= []).push({ start: now, end: null });
    }
  });
  mutate("delete", "/steady/jobs/:id", { parse: () => ({}) }, (records, _input, req) => {
    eraseJob(records, DeleteJobParams.parse(req.params).id);
  });

  mutate("post", "/steady/goals", CreateGoalBody, (records, input) => {
    jobById(records, input.jobId);
    validateGoalStart(input.startsOn);
    validateTargets(input.kind, input.targets);
    validateQuantityGoal(input.kind, input.quantityTarget, input.quantityUnit);
    if (input.eligibility) validateEligibility(input.eligibility);
    if (input.recurrence) {
      validateRecurrence(input.recurrence, records.timezone);
      requireValue(dayKey(input.recurrence.anchor, records.timezone) >= input.startsOn, "The interval anchor cannot precede the goal start date.");
    }
    requireValue(input.daysRequired === undefined || input.kind === "checkbox", "Days-per-period goals use the checkbox/frequency type.");
    const id = randomUUID();
    const goal = { ...input, id, name: checkName(input.name), archivedAt: null };
    records.goals!.push(goal);
    (records.goalPeriods ??= {})[id] = [{ start: input.startsOn, end: null }];
    (records.goalVersions ??= {})[id] = [{
      effectiveOn: input.startsOn, selected: input.selected, targets: structuredClone(input.targets),
      ...(input.quantityTarget !== undefined ? { quantityTarget: input.quantityTarget } : {}),
      ...(input.quantityUnit !== undefined ? { quantityUnit: input.quantityUnit } : {}),
    }];
  });

  mutate("patch", "/steady/goals/:id", UpdateGoalBody, (records, input, req) => {
    const { id } = UpdateGoalParams.parse(req.params);
    const goal = goalById(records, id);
    if (input.startsOn !== undefined) correctGoalStart(records, goal, input.startsOn);
    if (input.eligibility !== undefined) {
      if (input.eligibility !== null) validateEligibility(input.eligibility);
      goal.eligibility = input.eligibility;
    }
    if (input.name !== undefined) goal.name = checkName(input.name);
    if (input.targets !== undefined) {
      validateTargets(goal.kind, input.targets);
      goal.targets = input.targets;
    }
    if (input.quantityTarget !== undefined || input.quantityUnit !== undefined) {
      const quantityTarget = input.quantityTarget ?? goal.quantityTarget;
      const quantityUnit = input.quantityUnit ?? goal.quantityUnit;
      validateQuantityGoal(goal.kind, quantityTarget, quantityUnit);
      goal.quantityTarget = quantityTarget;
      goal.quantityUnit = quantityUnit?.trim();
    }
    if (input.selected !== undefined) goal.selected = input.selected;
    if (input.selected !== undefined || input.targets !== undefined ||
      input.quantityTarget !== undefined || input.quantityUnit !== undefined) saveGoalVersion(records, goal);
    const today = dayKey(Date.now(), records.timezone);
    const periods = (records.goalPeriods ??= {})[id] ??= [{ start: goal.startsOn, end: null }];
    if (input.archived === true && !goal.archivedAt) {
      goal.archivedAt = new Date().toISOString();
      if (periods.at(-1)) periods.at(-1)!.end = today;
    }
    if (input.archived === false && goal.archivedAt) {
      jobById(records, goal.jobId);
      goal.archivedAt = null;
      periods.push({ start: today > goal.startsOn ? today : goal.startsOn, end: null });
    }
  });

  mutate("delete", "/steady/goals/:id", { parse: () => ({}) }, (records, _input, req) => {
    eraseGoal(records, DeleteGoalParams.parse(req.params).id);
  });

  mutate("put", "/steady/checkins", SetGoalCheckinBody, (records, input) => {
    const goal = goalById(records, input.goalId);
    requireValue(goal.kind === "checkbox", "Only checkbox goals can be checked off manually.");
    requireValue(validDay(input.date), "Choose a valid calendar date.");
    requireValue(input.date <= dayKey(Date.now(), records.timezone), "Future days cannot be checked off.");
    const periods = records.goalPeriods?.[goal.id] ?? [{ start: goal.startsOn, end: null }];
    const checkins = records.checkins ??= [];
    const existing = checkins.find(c => c.goalId === goal.id && c.date === input.date);
    if (!input.completed && !existing) return;
    jobById(records, goal.jobId, !input.completed && !!existing);
    if (input.completed) {
      requireValue(input.date >= goal.startsOn && periods.some(p => input.date >= p.start && (!p.end || input.date <= p.end)),
        "This goal was not scheduled on that date.");
      requireValue(!goal.archivedAt && goalEligibleOn(records, goal, input.date),
        "This date is excluded or the goal is archived. Existing check-ins are kept; you can still clear them.");
    }
    if (existing) {
      // Repeated completion requests retain the original achieved timestamp.
      if (existing.completed !== input.completed) {
        existing.completed = input.completed;
        existing.completedAt = input.completed ? new Date().toISOString() : null;
      }
    } else checkins.push({ ...input, completedAt: input.completed ? new Date().toISOString() : null });
  });

  mutate("post", "/steady/goal-entries", CreateGoalEntryBody, (records, input) => {
    const goal = goalById(records, input.goalId);
    requireValue(goal.kind === "quantity" || goal.kind === "checkbox", "Only checkbox and quantity goals accept completion entries.");
    const amount = input.amount;
    validateEntryAmount(goal.kind, amount);
    const hasStart = input.start !== undefined, hasEnd = input.end !== undefined;
    requireValue(hasStart === hasEnd, "Provide both a start and end time.");
    requireValue(!input.sessionId || !hasStart, "Link an existing session or provide a new time range, not both.");
    const start = hasStart ? normalizeInstant(input.start!) : null;
    const end = hasEnd ? normalizeInstant(input.end!) : null;
    const occurredAt = normalizeInstant(input.occurredAt ?? start ?? new Date().toISOString());
    validateEntryDate(records, goal, occurredAt);

    let sessionId: string | null = input.sessionId ?? null;
    let ownsSession = false;
    if (sessionId) {
      const session = records.sessions.find(s => s.id === sessionId);
      requireValue(session, "The linked session was not found.", 404);
      validateEntrySession(records, goal.jobId, session, Date.parse(occurredAt));
    } else if (start && end) {
      canTrackJob(records, goal.jobId);
      validateSessionTimes(records, start, end);
      requireValue(Date.parse(occurredAt) >= Date.parse(start) && Date.parse(occurredAt) <= Date.parse(end),
        "The completion time must fall inside its tracked time range.");
      const session = makeEntrySession(records, goal.jobId, goal.name, start, end);
      records.sessions.push(session);
      sessionId = session.id;
      ownsSession = true;
    }
    if (goal.kind === "checkbox") {
      const date = dayKey(occurredAt, records.timezone);
      requireValue(!records.checkins?.some(c => c.goalId === goal.id && c.date === date && c.completed) &&
        !(records.goalEntries ?? []).some(e => e.goalId === goal.id && dayKey(e.occurredAt, records.timezone) === date),
      "This checkbox is already complete for that date.");
    }
    (records.goalEntries ??= []).push({
      id: randomUUID(), goalId: goal.id, amount, occurredAt, sessionId, ownsSession,
    });
  });

  mutate("patch", "/steady/goal-entries/:id", UpdateGoalEntryBody, (records, input, req) => {
    const { id } = UpdateGoalEntryParams.parse(req.params);
    const entry = (records.goalEntries ?? []).find(e => e.id === id);
    requireValue(entry, "Completion entry not found.", 404);
    const goal = goalById(records, entry.goalId);
    requireValue(!goal.archivedAt, "Restore this goal before editing its completion.");
    jobById(records, goal.jobId);

    const amount = input.amount ?? entry.amount;
    validateEntryAmount(goal.kind, amount);
    const timeFields = input.start !== undefined || input.end !== undefined;
    if (timeFields) {
      requireValue((input.start === null) === (input.end === null),
        "To remove a time range, clear both its start and end.");
      requireValue((input.start == null) === (input.end == null),
        "Provide both a start and end time.");
    }
    const clearingRange = input.start === null && input.end === null;
    const start = timeFields && !clearingRange
      ? normalizeInstant(input.start ?? records.sessions.find(s => s.id === entry.sessionId)?.start ?? "")
      : null;
    const end = timeFields && !clearingRange
      ? normalizeInstant(input.end ?? records.sessions.find(s => s.id === entry.sessionId)?.end ?? "")
      : null;
    const occurredAt = normalizeInstant(input.occurredAt ?? start ?? entry.occurredAt);
    validateEntryDate(records, goal, occurredAt);
    const currentSession = entry.sessionId
      ? records.sessions.find(s => s.id === entry.sessionId)
      : undefined;
    const unlink = clearingRange || input.sessionId === null;
    let nextSessionId = input.sessionId === undefined ? entry.sessionId : input.sessionId;
    let ownsSession = entry.ownsSession;

    if (clearingRange) {
      if (entry.ownsSession && currentSession) deleteOwnedSession(records, currentSession.id);
      nextSessionId = null;
      ownsSession = false;
    } else if (start && end) {
      if (entry.ownsSession && currentSession && input.sessionId !== null) {
        validateSessionTimes(records, start, end, currentSession.id);
        Object.assign(currentSession, { start, end });
        nextSessionId = currentSession.id;
        ownsSession = true;
      } else {
        requireValue(!nextSessionId || unlink,
          "This completion is linked to another session. Unlink it before adding a separate time range.");
        if (entry.ownsSession && currentSession) deleteOwnedSession(records, currentSession.id);
        canTrackJob(records, goal.jobId);
        validateSessionTimes(records, start, end);
        requireValue(Date.parse(occurredAt) >= Date.parse(start) && Date.parse(occurredAt) <= Date.parse(end),
          "The completion time must fall inside its tracked time range.");
        const session = makeEntrySession(records, goal.jobId, goal.name, start, end);
        records.sessions.push(session);
        nextSessionId = session.id;
        ownsSession = true;
      }
    } else if (input.sessionId !== undefined) {
      if (input.sessionId === null) {
        if (entry.ownsSession && currentSession) deleteOwnedSession(records, currentSession.id);
        nextSessionId = null;
        ownsSession = false;
      } else {
        const session = records.sessions.find(s => s.id === input.sessionId);
        requireValue(session, "The linked session was not found.", 404);
        validateEntrySession(records, goal.jobId, session, Date.parse(occurredAt));
        if (entry.ownsSession && currentSession && currentSession.id !== session.id)
          deleteOwnedSession(records, currentSession.id);
        nextSessionId = session.id;
        ownsSession = false;
      }
    }

    const linked = nextSessionId ? records.sessions.find(s => s.id === nextSessionId) : undefined;
    if (linked) validateEntrySession(records, goal.jobId, linked, Date.parse(occurredAt));
    if (goal.kind === "checkbox") {
      const date = dayKey(occurredAt, records.timezone);
      requireValue(!(records.checkins ?? []).some(c => c.goalId === goal.id && c.date === date && c.completed) &&
        !(records.goalEntries ?? []).some(e => e.id !== id && e.goalId === goal.id &&
          dayKey(e.occurredAt, records.timezone) === date),
      "This checkbox is already complete for that date.");
    }
    Object.assign(entry, { amount, occurredAt, sessionId: nextSessionId, ownsSession });
  });

  mutate("delete", "/steady/goal-entries/:id", { parse: () => ({}) }, (records, _input, req) => {
    const { id } = DeleteGoalEntryParams.parse(req.params);
    const entry = (records.goalEntries ?? []).find(e => e.id === id);
    requireValue(entry, "Completion entry not found.", 404);
    if (entry.ownsSession && entry.sessionId) deleteOwnedSession(records, entry.sessionId);
    records.goalEntries = (records.goalEntries ?? []).filter(e => e.id !== id);
  });
}

function validateEntryAmount(kind: string, amount: number): void {
  requireValue(Number.isSafeInteger(amount) && amount >= 1 && amount <= 1_000_000,
    "Enter a whole completion amount from 1 to 1,000,000.");
  requireValue(kind !== "checkbox" || amount === 1, "Checkbox completions have an amount of one.");
}

function normalizeInstant(value: string): string {
  const instant = Date.parse(value);
  requireValue(Number.isFinite(instant) && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value),
    "Enter a valid date and time with its timezone.");
  return new Date(instant).toISOString();
}

function validateEntryDate(records: Records, goal: NonNullable<Records["goals"]>[number], occurredAt: string): void {
  const date = dayKey(occurredAt, records.timezone);
  requireValue(Date.parse(occurredAt) <= Date.now(), "Completion times cannot be in the future.");
  requireValue(!goal.archivedAt && goal.startsOn <= date, "This goal is archived or has not started on that date.");
  jobById(records, goal.jobId);
  const periods = records.goalPeriods?.[goal.id] ?? [{ start: goal.startsOn, end: null }];
  requireValue(periods.some(p => date >= p.start && (!p.end || date <= p.end)),
    "This goal was not active on that date.");
  requireValue(goalEligibleOn(records, goal, date), "This date is excluded from the goal.");
}

function validateEntrySession(
  records: Records, goalJobId: string, session: NonNullable<Records["sessions"]>[number], occurredAt: number,
): void {
  const path = session.jobPath ?? sessionJobPath(records, session.activityId);
  requireValue(path.includes(goalJobId), "Log this amount against a goal included in the session’s job hierarchy.");
  const start = Date.parse(session.start);
  const end = session.end ? Date.parse(session.end) : Date.now();
  requireValue(occurredAt >= start && occurredAt <= end, "The completion time must fall inside its linked session.");
}

function makeEntrySession(records: Records, jobId: string, label: string, start: string, end: string) {
  const job = canTrackJob(records, jobId);
  return {
    id: randomUUID(), activityId: jobId, start, end, task: label, notes: "", afterNotes: "",
    noteEntries: [], notesRevision: 0, kind: job.kind, groupId: null, source: "manual" as const,
    location: effectiveLocation(records, jobId, undefined),
    jobPath: sessionJobPath(records, jobId), jobEdges: sessionJobEdges(records, jobId),
  };
}

function deleteOwnedSession(records: Records, sessionId: string): void {
  records.sessions = records.sessions.filter(session => session.id !== sessionId);
  for (const entry of records.goalEntries ?? []) if (entry.sessionId === sessionId) {
    entry.sessionId = null;
    entry.ownsSession = false;
  }
}
