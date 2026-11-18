import { test } from "node:test";
import assert from "node:assert/strict";
import { initialRecords } from "./tracker-records";
import {
  getPlaceLibrary, recordRecentPlace, removeSavedPlace, renameSavedPlace, savePlace,
} from "./location-model";

const place = (name: string, latitude: number) => ({ name, latitude, longitude: -73.9 });

test("saved place edits and removal do not change completed session locations", () => {
  const records = initialRecords("UTC");
  savePlace(records, "saved-1", "Office", place("Main Street", 40.7));
  records.sessions.push({
    id: "session-1", activityId: "job-1", start: "2026-11-17T09:00:00Z", end: "2026-11-17T10:00:00Z",
    kind: "focused", groupId: null, task: "", notes: "", location: structuredClone(records.savedPlaces![0]!.place),
  });

  renameSavedPlace(records, "saved-1", "Downtown office");
  assert.equal(records.sessions[0]!.location!.name, "Main Street");
  assert.equal(getPlaceLibrary(records).savedPlaces[0]!.label, "Downtown office");

  removeSavedPlace(records, "saved-1");
  assert.deepEqual(getPlaceLibrary(records).savedPlaces, []);
  assert.equal(records.sessions[0]!.location!.name, "Main Street");
});

test("recent places are de-duplicated by coordinates and limited to the latest eight", () => {
  const records = initialRecords("UTC");
  recordRecentPlace(records, place("First", 40));
  recordRecentPlace(records, place("Second", 41));
  recordRecentPlace(records, place("First updated", 40));
  assert.deepEqual(getPlaceLibrary(records).recentPlaces.map(item => item.name), ["First updated", "Second"]);

  for (let index = 42; index < 51; index++) recordRecentPlace(records, place(`Place ${index}`, index));
  const recent = getPlaceLibrary(records).recentPlaces;
  assert.equal(recent.length, 8);
  assert.equal(recent[0]!.name, "Place 50");
  assert.ok(!recent.some(item => item.latitude === 40));
});

test("saved places require unique coordinates and can only be renamed or removed by their ID", () => {
  const records = initialRecords("UTC");
  savePlace(records, "saved-1", "Home", place("Home address", 40));
  assert.throws(() => savePlace(records, "saved-2", "Duplicate", place("Same point", 40)), /already saved/);
  assert.throws(() => renameSavedPlace(records, "missing", "Name"), /not found/);
  assert.throws(() => removeSavedPlace(records, "missing"), /not found/);
  assert.throws(() => renameSavedPlace(records, "saved-1", "  "), /Enter a saved place name/);
});
