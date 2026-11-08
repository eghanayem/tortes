import assert from "node:assert/strict";
import test from "node:test";
import { StartTimerBody, SwitchTimerBody } from "@workspace/api-zod";
import type { Snapshot } from "./tracker-records";
import { initialRecords } from "./tracker-records";
import { initializeSessionGoalPresets, setSessionGoalPresets } from "./session-goals";

function recordsWithJob() {
  const records = initialRecords("UTC");
  records.jobs = [{ id: "job-1" } as Snapshot["jobs"][number]];
  return records;
}

test("session goal presets initialize for older workspaces and sort unique values per job", () => {
  const records = recordsWithJob();
  delete records.sessionGoalPresets;

  initializeSessionGoalPresets(records);
  setSessionGoalPresets(records, { "job-1": [37, 25, 37, 180] });

  assert.deepEqual(records.sessionGoalPresets, { "job-1": [25, 37, 180] });
});

test("an empty preset list removes only that job's quick picks", () => {
  const records = recordsWithJob();
  records.sessionGoalPresets = { "job-1": [25], "job-2": [40] };

  setSessionGoalPresets(records, { "job-1": [] });

  assert.deepEqual(records.sessionGoalPresets, { "job-2": [40] });
});

test("session goal presets reject unknown jobs and invalid ranges", () => {
  const records = recordsWithJob();

  assert.throws(() => setSessionGoalPresets(records, { missing: [25] }), /Job not found/);
  assert.throws(() => setSessionGoalPresets(records, { "job-1": [0] }), /whole minutes/);
  assert.throws(() => setSessionGoalPresets(records, { "job-1": [10_081] }), /whole minutes/);
  assert.throws(() => setSessionGoalPresets(records, { "job-1": Array.from({ length: 21 }, (_, i) => i + 1) }), /at most 20/);
});

test("clock-in and switch contracts accept valid minute-based targets and reject invalid ones", () => {
  assert.equal(StartTimerBody.parse({ activityId: "job-1", targetSeconds: 37 * 60 }).targetSeconds, 37 * 60);
  assert.equal(SwitchTimerBody.parse({ activityId: "job-1", expectedActiveId: "session-1", targetSeconds: 3 * 60 }).targetSeconds, 3 * 60);
  assert.throws(() => StartTimerBody.parse({ activityId: "job-1", targetSeconds: 0 }));
  assert.throws(() => SwitchTimerBody.parse({ activityId: "job-1", expectedActiveId: "session-1", targetSeconds: 604_801 }));
});
