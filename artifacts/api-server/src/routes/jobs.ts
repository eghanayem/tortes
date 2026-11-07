import { randomUUID } from "node:crypto";
import type { Request } from "express";
import {
  CreateJobBody, UpdateJobBody, UpdateJobParams, CreateGoalBody, UpdateGoalBody,
  UpdateGoalParams, SetGoalCheckinBody,
} from "@workspace/api-zod";
import { type Records, checkName, checkColor, requireValue, activeSession } from "../lib/tracker-records";
import {
  jobById, jobPath, validateParent, validateTargets, goalById, saveGoalVersion, validateGoalStart,
} from "../lib/jobs-model";
import { dayKey, validDay } from "../lib/tracker-time";

export type MutationRegistrar = <T>(
  method: "post" | "patch" | "put", path: string, schema: { parse: (input: unknown) => T },
  fn: (records: Records, input: T, req: Request) => void,
) => void;

export function installJobRoutes(mutate: MutationRegistrar): void {
  mutate("post", "/steady/jobs", CreateJobBody, (records, input) => {
    validateParent(records, null, input.parentId);
    const id = randomUUID(), now = new Date().toISOString();
    records.jobs!.push({
      ...input, id, name: checkName(input.name), color: checkColor(input.color),
      createdAt: now, archivedAt: null,
    });
    records.activePeriods[id] = [{ start: now, end: null }];
    (records.jobModes ??= {})[id] = [{ effectiveOn: dayKey(now, records.timezone), mode: input.goalMode }];
  });

  mutate("patch", "/steady/jobs/:id", UpdateJobBody, (records, input, req) => {
    const { id } = UpdateJobParams.parse(req.params);
    const job = jobById(records, id, true);
    const now = new Date().toISOString(), today = dayKey(now, records.timezone);
    if (input.parentId !== undefined) {
      validateParent(records, id, input.parentId);
      requireValue(!activeSession(records) ||
        !jobPath(records, activeSession(records)!.activityId).includes(id),
      "Clock out before moving a job that is currently being tracked.");
      job.parentId = input.parentId;
    }
    if (input.name !== undefined) job.name = checkName(input.name);
    if (input.color !== undefined) job.color = checkColor(input.color);
    if (input.kind !== undefined) job.kind = input.kind;
    if (input.goalMode !== undefined && input.goalMode !== job.goalMode) {
      const history = (records.jobModes ??= {})[id] ??= [{
        effectiveOn: dayKey(job.createdAt, records.timezone), mode: job.goalMode,
      }];
      const existing = history.find(v => v.effectiveOn === today);
      if (existing) existing.mode = input.goalMode; else history.push({ effectiveOn: today, mode: input.goalMode });
      job.goalMode = input.goalMode;
    }
    if (input.archived === true && !job.archivedAt) {
      requireValue(!records.jobs!.some(j => j.parentId === id && !j.archivedAt),
        "Archive or move this job's sub-jobs first.");
      requireValue(activeSession(records)?.activityId !== id, "Clock out before archiving this job.");
      job.archivedAt = now;
      const periods = records.activePeriods[id] ??= [{ start: job.createdAt, end: null }];
      if (periods.at(-1)) periods.at(-1)!.end = now;
    }
    if (input.archived === false && job.archivedAt) {
      if (job.parentId) jobById(records, job.parentId);
      job.archivedAt = null;
      (records.activePeriods[id] ??= []).push({ start: now, end: null });
    }
  });

  mutate("post", "/steady/goals", CreateGoalBody, (records, input) => {
    jobById(records, input.jobId);
    validateGoalStart(input.startsOn);
    validateTargets(input.kind, input.targets);
    requireValue(input.kind !== "checkbox" || input.period === "day", "Checkbox habits use a daily schedule.");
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

  mutate("put", "/steady/checkins", SetGoalCheckinBody, (records, input) => {
    const goal = goalById(records, input.goalId);
    requireValue(goal.kind === "checkbox", "Only checkbox goals can be checked off manually.");
    requireValue(validDay(input.date) && input.date >= goal.startsOn, "Choose a scheduled date on or after the goal starts.");
    requireValue(input.date <= dayKey(Date.now(), records.timezone), "Future days cannot be checked off.");
    const periods = records.goalPeriods?.[goal.id] ?? [{ start: goal.startsOn, end: null }];
    requireValue(periods.some(p => input.date >= p.start && (!p.end || input.date <= p.end)),
      "This goal was not scheduled on that date.");
    const checkins = records.checkins ??= [];
    const existing = checkins.find(c => c.goalId === goal.id && c.date === input.date);
    if (existing) {
      // Repeated completion requests retain the original achieved timestamp.
      if (existing.completed !== input.completed) {
        existing.completed = input.completed;
        existing.completedAt = input.completed ? new Date().toISOString() : null;
      }
    } else checkins.push({ ...input, completedAt: input.completed ? new Date().toISOString() : null });
  });
}
