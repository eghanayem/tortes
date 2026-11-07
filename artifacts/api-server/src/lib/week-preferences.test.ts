import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords, checkColor, type Records } from "./tracker-records";
import { addDays, dayKey, midnight, startOfWeek } from "./tracker-time";
import { initializeWeekPreference, setWeekPreference } from "./week-preferences";
import { goalWindow } from "./recurrence";
import { jobsReport } from "./jobs-report";
import { report } from "./tracker-report";
import { allocationReports } from "./job-allocations";

const NOW = Date.parse("2026-11-07T18:00:00Z");
function fixture(): Records {
  const records = initialRecords("America/Chicago");
  records.jobs!.push({
    id: "study", name: "Study", color: "#abcdef", kind: "focused",
    parentId: null, parentIds: [], goalMode: "all", createdAt: "2026-09-01T12:00:00Z", archivedAt: null,
  });
  records.activities.push({
    id: "study", name: "Study", color: "#abcdef", kind: "focused",
    createdAt: "2026-09-01T12:00:00Z", archivedAt: null, groupId: null, allocationHours: null,
  });
  records.activePeriods.study = [{ start: "2026-09-01T12:00:00Z", end: null }];
  records.goals!.push({
    id: "weekly", jobId: "study", name: "Weekly time", kind: "duration", period: "week",
    startsOn: "2026-09-01", selected: true, archivedAt: null, targets: [{ minutes: 60, role: "minimum" }],
  });
  records.sessions.push({
    id: "work", activityId: "study", start: "2026-11-01T15:00:00Z", end: "2026-11-01T16:00:00Z",
    notes: "Keep me", task: "", kind: "focused", groupId: null, jobPath: ["study"],
  });
  return records;
}
function history(records: Records, now = NOW) {
  return jobsReport(records, startOfWeek(dayKey(now, records.timezone), records.weekStartsOn), now)
    .jobReports[0]!.goals[0]!.history;
}

test("new workspaces and all seven week starts default/align correctly", () => {
  assert.equal(initialRecords("UTC").weekStartsOn, 0);
  assert.equal(startOfWeek("2026-11-07"), "2026-11-01");
  for (let day = 0; day < 7; day++) {
    const start = startOfWeek("2026-11-07", day);
    assert.equal(new Date(`${start}T12:00Z`).getUTCDay(), day);
    assert.ok(start <= "2026-11-07" && addDays(start, 7) > "2026-11-07");
    assert.equal(startOfWeek(addDays(start, 7), day), addDays(start, 7));
  }
});

test("legacy migration changes the default to Sunday without changing closed Monday periods", () => {
  const records = fixture();
  delete records.weekStartsOn; delete records.weekStartHistory;
  const old = structuredClone(records);
  old.weekStartsOn = 1;
  const previousClosed = history(old).filter(h => h.closed);
  initializeWeekPreference(records, NOW);
  assert.equal(records.weekStartsOn, 0);
  const after = history(records);
  for (const entry of previousClosed) assert.deepEqual(after.find(h => h.periodStart === entry.periodStart), entry);
  assert.deepEqual(records.weekStartHistory, [
    { effectiveOn: "2000-01-01", day: 1 }, { effectiveOn: "2026-11-07", day: 0 },
  ]);
  const snapshot = structuredClone(records);
  initializeWeekPreference(records, NOW + 86400000);
  assert.deepEqual(records, snapshot);
});

test("changing start days preserves every closed goal period and original session instants", () => {
  const records = fixture();
  const previousClosed = history(records).filter(h => h.closed);
  const sessions = structuredClone(records.sessions);
  setWeekPreference(records, 3, NOW);
  const after = history(records);
  for (const entry of previousClosed) assert.deepEqual(after.find(h => h.periodStart === entry.periodStart), entry);
  assert.deepEqual(records.sessions, sessions);
  const transition = after.find(h => h.periodStart === "2026-11-01")!;
  assert.equal(transition.periodEnd, "2026-11-07");
  assert.equal(transition.closed, true);
  assert.equal(transition.status, "inactive");
  const current = after.at(-1)!;
  assert.equal(current.periodStart, "2026-11-07");
  assert.equal(current.periodEnd, "2026-11-11");
  const later = history(records, Date.parse("2026-11-12T18:00Z"));
  assert.equal(later.find(h => h.periodStart === "2026-11-07")!.status, "inactive");
  assert.equal(later.at(-1)!.periodStart, "2026-11-11");
});

test("same-day preference changes collapse without introducing artificial transition periods", () => {
  const records = fixture();
  setWeekPreference(records, 1, NOW);
  setWeekPreference(records, 2, NOW);
  assert.equal(records.weekStartHistory!.length, 2);
  setWeekPreference(records, 0, NOW);
  assert.deepEqual(records.weekStartHistory, [{ effectiveOn: "2000-01-01", day: 0 }]);
});

test("weekly windows use local midnight through spring and autumn DST", () => {
  const records = fixture(), goal = records.goals![0]!;
  for (const [date, hours] of [["2026-03-08", 167], ["2026-11-01", 169]] as const) {
    const window = goalWindow(goal, midnight(date, records.timezone), records.timezone, records);
    assert.equal(window.from, date);
    assert.equal(window.to, addDays(date, 7));
    assert.equal((window.end - window.start) / 3600000, hours);
  }
});

test("anchored intervals are unchanged by week-start preferences", () => {
  const records = fixture();
  const goal = { ...records.goals![0]!, recurrence: { count: 3, unit: "week" as const, anchor: "2026-09-01T12:00:00Z" } };
  const previous = goalWindow(goal, NOW, records.timezone, records);
  setWeekPreference(records, 5, NOW);
  assert.deepEqual(goalWindow(goal, NOW, records.timezone, records), previous);
});

test("reports, navigation, averages and allocations honor the saved weekday after serialization", (t) => {
  t.mock.method(Date, "now", () => NOW);
  const records = fixture();
  setWeekPreference(records, 2, NOW);
  const restored = JSON.parse(JSON.stringify(records)) as Records;
  const snapshot = report(restored, "2026-11-07");
  assert.equal(snapshot.weekStartsOn, 2);
  assert.equal(snapshot.weekStart, "2026-11-03");
  assert.equal(snapshot.weekEnd, "2026-11-10");
  assert.deepEqual(snapshot.dayTotals.map(d => d.date), Array.from({ length: 7 }, (_, i) => addDays("2026-11-03", i)));
  assert.ok(snapshot.weekHistory.every(w => new Date(`${w.weekStart}T12:00Z`).getUTCDay() === 2));
  const totals = snapshot.activityTotals[0]!;
  assert.equal(totals.weekSeconds, 0);
  assert.equal(totals.completedWeekAverageSeconds * totals.completedWeekCount, 3600);
  assert.equal(snapshot.jobReports[0]!.weekSeconds, 0);
  const plans = allocationReports(restored, "2026-11-11", NOW);
  assert.equal(plans.get("study")!.plannedWeekSeconds, 3600);
});

test("six-digit mixed case hex values are accepted; malformed values are rejected", () => {
  for (const color of ["#abcdef", "#ABCDEF", "#2f6B73", "#000000", "#ffffff"]) assert.equal(checkColor(color), color);
  for (const color of ["#abc", "abcdef", "#1234567", "#zzzzzz", ""]) assert.throws(() => checkColor(color));
});
