import type { Records } from "./tracker-records";
import { requireValue } from "./tracker-records";

export const MAX_SESSION_GOAL_PRESETS_PER_JOB = 20;
export const MAX_SESSION_GOAL_MINUTES = 10_080;

export function initializeSessionGoalPresets(records: Records): void {
  records.sessionGoalPresets ??= {};
}

export function setSessionGoalPresets(records: Records, changes: Record<string, number[]>): void {
  const presets = records.sessionGoalPresets ??= {};
  for (const [jobId, values] of Object.entries(changes)) {
    requireValue(records.jobs?.some((job) => job.id === jobId), "Job not found.", 404);
    requireValue(values.length <= MAX_SESSION_GOAL_PRESETS_PER_JOB,
      `A job can have at most ${MAX_SESSION_GOAL_PRESETS_PER_JOB} saved time goals.`);
    requireValue(values.every((minutes) => Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= MAX_SESSION_GOAL_MINUTES),
      `Saved time goals must be whole minutes from 1 to ${MAX_SESSION_GOAL_MINUTES}.`);
    const unique = [...new Set(values)].sort((a, b) => a - b);
    if (unique.length) presets[jobId] = unique;
    else delete presets[jobId];
  }
}
