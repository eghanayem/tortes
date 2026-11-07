import { randomUUID } from "node:crypto";
import type { Request } from "express";
import {
  CreateJobBody, UpdateJobBody, UpdateJobParams, CreateGoalBody, UpdateGoalBody,
  UpdateGoalParams, SetGoalCheckinBody,
  DeleteJobParams, DeleteGoalParams,
} from "@workspace/api-zod";
import { type Records, checkName, checkColor, requireValue, activeSession } from "../lib/tracker-records";
import {
  jobById, jobPath, eraseJob, validateParent, validateTargets, goalById, saveGoalVersion, validateGoalStart,
  correctGoalStart, eraseGoal,
} from "../lib/jobs-model";
import { dayKey, validDay } from "../lib/tracker-time";
import { validateRecurrence } from "../lib/recurrence";
import { validateEligibility, goalEligibleOn } from "../lib/date-eligibility";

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
      parentIds: parents, parentId: parents[0] ?? null, trackDirect: input.trackDirect ?? true, goalMode: "all",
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
    if (input.name !== undefined) job.name = checkName(input.name);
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
    if (input.selected !== undefined) goal.selected = input.selected;
    if (input.selected !== undefined || input.targets !== undefined) saveGoalVersion(records, goal);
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
}
