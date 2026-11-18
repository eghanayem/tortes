import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, trackerWorkspaces } from "@workspace/db";
import {
  GetTrackerStateQueryParams, GetTrackerStateResponse,
  GetCalendarViewQueryParams, GetCalendarViewResponse, GetMapViewQueryParams,
  CreateActivityBody, UpdateActivityBody, UpdateActivityParams,
  CreateGroupBody, UpdateGroupBody, UpdateGroupParams,
  CreateHabitBody, UpdateHabitBody, UpdateHabitParams,
  CreateSessionBody, UpdateSessionBody, UpdateSessionParams, DeleteSessionParams,
  StartTimerBody, StopTimerBody, SwitchTimerBody, CreateActivityResponse, UpdatePreferencesBody,
  UpdateSessionNotesBody, UpdateSessionNotesParams, GetMapViewResponse,
  GetPlacesResponse, RecordRecentPlaceBody, CreateSavedPlaceBody, RenameSavedPlaceBody,
  RenameSavedPlaceParams, DeleteSavedPlaceParams,
} from "@workspace/api-zod";
import {
  type Records, initialRecords, activityById, validateGroup, activeSession,
  validateSessionTimes, assertNoOverlap, checkName, checkColor, requireValue, TrackerError,
} from "../lib/tracker-records";
import { report } from "../lib/tracker-report";
import { dayKey, validDay, validTimezone } from "../lib/tracker-time";
import { initializeDefaultBreakJob, migrateJobs, upgradeJobModel, canTrackJob, canClockInJob, syncJobActivities, sessionJobPath, sessionJobEdges } from "../lib/jobs-model";
import { installJobRoutes } from "./jobs";
import { installFocusRoutes } from "./focus-routines";
import { installScheduleRoutes } from "./schedules";
import { materializeSchedules } from "../lib/scheduled-sessions";
import { installPlannedSessionRoutes } from "./planned-sessions";
import { materializePlannedSessions } from "../lib/planned-sessions";
import { calendarView } from "../lib/calendar-view";
import { initializeWeekPreference, setWeekPreference } from "../lib/week-preferences";
import { initializeSessionGoalPresets, setSessionGoalPresets } from "../lib/session-goals";
import { initializeFocusTracking, recordCompletedWorkBlock } from "../lib/focus-routines";
import { appendAfterNotes, clockInNotes, migrateNotes, migrateRecordNotes, notesProjection, replaceSessionNotes, validateNotes, type Note } from "../lib/session-notes";
import { accountWorkspaceId, ownerOf } from "../lib/account-identity";
import {
  effectiveLocation, normalizePlace, getPlaceLibrary, recordRecentPlace, savePlace, renameSavedPlace, removeSavedPlace,
} from "../lib/location-model";
import { mapView } from "../lib/map-view";

const router: IRouter = Router();
async function withRecords<T>(req: Request, res: Response, fn: (records: Records) => T, timezone = "UTC"): Promise<T> {
  const ownerId = ownerOf(req), id = accountWorkspaceId(ownerId);
  return db.transaction(async tx => {
    await tx.insert(trackerWorkspaces).values({ id, ownerId, records: initialRecords(timezone) }).onConflictDoNothing();
    const [workspace] = await tx.select().from(trackerWorkspaces).where(eq(trackerWorkspaces.id, id)).for("update");
    requireValue(workspace, "Workspace could not be loaded.", 500);
    const records = workspace.records as Records;
    migrateJobs(records);
    upgradeJobModel(records);
    initializeDefaultBreakJob(records);
    initializeFocusTracking(records);
    initializeWeekPreference(records);
    migrateRecordNotes(records);
    syncJobActivities(records);
    initializeSessionGoalPresets(records);
    materializeSchedules(records);
    materializePlannedSessions(records);
    const result = fn(records);
    syncJobActivities(records);
    await tx.update(trackerWorkspaces).set({ records, updatedAt: new Date() }).where(eq(trackerWorkspaces.id, id));
    return result;
  });
}

router.use("/steady", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, private");
  if (["POST", "PATCH", "PUT"].includes(req.method) && !req.is("application/json")) {
    res.status(415).json({ error: "Send JSON for changes to your records." }); return;
  }
  next();
});

// Older open tabs must not receive a success response for an obsolete entity
// model that would disappear when the job projection is refreshed.
router.use(["/steady/activities", "/steady/groups", "/steady/habits"], (req, res, next) => {
  if (req.method !== "GET") {
    res.status(410).json({ error: "Activities and groups have been replaced by Jobs. Refresh the page to continue." });
    return;
  }
  next();
});

router.get("/steady/state", async (req, res): Promise<void> => {
  const query = GetTrackerStateQueryParams.parse(req.query);
  const timezone = query.timezone ?? "UTC";
  requireValue(validTimezone(timezone), "Invalid reporting timezone.");
  requireValue(!query.week || validDay(query.week), "Choose a valid week.");
  const snapshot = await withRecords(req, res, records => {
    records.timezone = timezone;
    return report(records, query.week);
  }, timezone);
  res.json(GetTrackerStateResponse.parse(snapshot));
});

router.get("/steady/calendar/view", async (req, res): Promise<void> => {
  const query = GetCalendarViewQueryParams.parse(req.query);
  requireValue(validTimezone(query.timezone), "Invalid calendar timezone.");
  const view = await withRecords(req, res, records => calendarView(
    records, query.from, query.to, query.timezone,
  ), query.timezone);
  res.json(GetCalendarViewResponse.parse(view));
});

router.get("/steady/map", async (req, res): Promise<void> => {
  const query = GetMapViewQueryParams.parse(req.query);
  const from = query.from ? Date.parse(query.from) : undefined;
  const to = query.to ? Date.parse(query.to) : undefined;
  requireValue(from === undefined || Number.isFinite(from), "Choose a valid start date.");
  requireValue(to === undefined || Number.isFinite(to), "Choose a valid end date.");
  requireValue(from === undefined || to === undefined || from < to, "The start date must be before the end date.");
  const view = await withRecords(req, res, records => mapView(records, Date.now(), query));
  res.json(GetMapViewResponse.parse(view));
});

router.get("/steady/places", async (req, res): Promise<void> => {
  const library = await withRecords(req, res, getPlaceLibrary);
  res.json(GetPlacesResponse.parse(library));
});

// All writes run under the same row lock, and update the materialized daily
// achievement history in the transaction that corrects the original records.
function mutate<T>(method: "post" | "patch" | "put" | "delete", path: string, schema: { parse: (input: unknown) => T },
  fn: (records: Records, input: T, req: Request) => void): void {
  router[method](path, async (req, res): Promise<void> => {
    const input = schema.parse(req.body);
    await withRecords(req, res, records => {
      fn(records, input, req);
      materializeSchedules(records);
      materializePlannedSessions(records);
      syncJobActivities(records);
    });
    res.json(CreateActivityResponse.parse({ ok: true }));
  });
}

installJobRoutes(mutate);
installScheduleRoutes(mutate);
installPlannedSessionRoutes(mutate);
installFocusRoutes(mutate);

mutate("post", "/steady/places/recent", RecordRecentPlaceBody, (records, input) => {
  recordRecentPlace(records, input);
});

mutate("post", "/steady/places", CreateSavedPlaceBody, (records, input) => {
  savePlace(records, randomUUID(), input.label, input.place);
});

mutate("patch", "/steady/places/:id", RenameSavedPlaceBody, (records, input, req) => {
  renameSavedPlace(records, RenameSavedPlaceParams.parse(req.params).id, input.label);
});

mutate("delete", "/steady/places/:id", { parse: () => ({}) }, (records, _input, req) => {
  removeSavedPlace(records, DeleteSavedPlaceParams.parse(req.params).id);
});

mutate("patch", "/steady/preferences", UpdatePreferencesBody, (records, input) => {
  setWeekPreference(records, input.weekStartsOn);
  if (input.sessionGoalPresets !== undefined) setSessionGoalPresets(records, input.sessionGoalPresets);
});

mutate("post", "/steady/activities", CreateActivityBody, (records, input) => {
  validateGroup(records, input.groupId);
  const now = new Date().toISOString(), id = randomUUID();
  records.activities.push({
    ...input, id, name: checkName(input.name), color: checkColor(input.color),
    groupId: input.groupId ?? null, allocationHours: input.allocationHours ?? null, createdAt: now, archivedAt: null,
  });
  records.activePeriods[id] = [{ start: now, end: null }];
});

mutate("patch", "/steady/activities/:id", UpdateActivityBody, (records, input, req) => {
  const { id } = UpdateActivityParams.parse(req.params);
  const activity = activityById(records, id, true);
  if (input.groupId !== undefined) validateGroup(records, input.groupId);
  if (input.name !== undefined) activity.name = checkName(input.name);
  if (input.color !== undefined) activity.color = checkColor(input.color);
  if (input.groupId !== undefined) activity.groupId = input.groupId;
  if (input.kind !== undefined) activity.kind = input.kind;
  if (input.allocationHours !== undefined) activity.allocationHours = input.allocationHours;
  const now = new Date().toISOString();
  if (input.archived && !activity.archivedAt) {
    requireValue(activeSession(records)?.activityId !== id, "Clock out before archiving this activity.");
    activity.archivedAt = now;
    const periods = records.activePeriods[id] ??= [{ start: activity.createdAt, end: null }];
    if (periods.at(-1)) periods.at(-1)!.end = now;
  } else if (input.archived === false && activity.archivedAt) {
    activity.archivedAt = null;
    (records.activePeriods[id] ??= []).push({ start: now, end: null });
  }
});

mutate("post", "/steady/groups", CreateGroupBody, (records, input) => {
  requireValue(input.upperHours >= input.lowerHours, "Upper planning bound must be at least the lower bound.");
  records.groups.push({ ...input, id: randomUUID(), name: checkName(input.name), color: checkColor(input.color) });
});

mutate("patch", "/steady/groups/:id", UpdateGroupBody, (records, input, req) => {
  const { id } = UpdateGroupParams.parse(req.params);
  const group = records.groups.find(g => g.id === id);
  requireValue(group, "Group not found.", 404);
  requireValue(input.upperHours >= input.lowerHours, "Upper planning bound must be at least the lower bound.");
  Object.assign(group, input, { name: checkName(input.name), color: checkColor(input.color) });
});

mutate("post", "/steady/habits", CreateHabitBody, (records, input) => {
  activityById(records, input.activityId);
  requireValue(validDay(input.startDate), "Choose a valid start date.");
  requireValue(input.startDate >= "2000-01-01", "Habit start must be in 2000 or later.");
  const id = randomUUID();
  records.habits.push({ ...input, id, name: checkName(input.name), archivedAt: null });
  (records.habitPeriods ??= {})[id] = [{ start: input.startDate, end: null }];
});

mutate("patch", "/steady/habits/:id", UpdateHabitBody, (records, input, req) => {
  const { id } = UpdateHabitParams.parse(req.params);
  const habit = records.habits.find(h => h.id === id);
  requireValue(habit, "Habit not found.", 404);
  if (input.name !== undefined) habit.name = checkName(input.name);
  const today = dayKey(Date.now(), records.timezone);
  const periods = (records.habitPeriods ??= {})[id] ??= [{ start: habit.startDate, end: null }];
  if (input.archived === true && !habit.archivedAt) {
    habit.archivedAt = new Date().toISOString();
    if (periods.at(-1)) periods.at(-1)!.end = today;
  }
  if (input.archived === false && habit.archivedAt) {
    habit.archivedAt = null;
    periods.push({ start: today > habit.startDate ? today : habit.startDate, end: null });
  }
});

mutate("post", "/steady/sessions", CreateSessionBody, (records, input) => {
  const activity = canTrackJob(records, input.activityId);
  validateSessionTimes(records, input.start, input.end);
  requireValue(!(input.useJobDefaultLocation && input.location !== undefined),
    "Choose the job default or a specific location, not both.");
  const { expectedNotesRevision: _revision, location: _location, useJobDefaultLocation: _useDefault, ...fields } = input;
  if (input.noteEntries) validateNotes(input.noteEntries);
  const session = {
    ...fields, id: randomUUID(), start: new Date(input.start).toISOString(), end: new Date(input.end).toISOString(),
    kind: activity.kind, groupId: null,
    source: "manual", afterNotes: input.afterNotes ?? "",
    notesRevision: 0,
    location: effectiveLocation(records, activity.id, input.useJobDefaultLocation ? undefined : input.location),
    jobPath: sessionJobPath(records, activity.id),
    jobEdges: sessionJobEdges(records, activity.id),
  } as Records["sessions"][number];
  migrateNotes(session, session.id);
  notesProjection(session);
  records.sessions.push(session);
});

mutate("patch", "/steady/sessions/:id", UpdateSessionBody, (records, input, req) => {
  const { id } = UpdateSessionParams.parse(req.params);
  const session = records.sessions.find(s => s.id === id);
  requireValue(session, "Session not found.", 404);
  requireValue(session.end, "Clock out before editing the active session.");
  const activity = activityById(records, input.activityId, true);
  const sameActivity = session.activityId === activity.id;
  if (!sameActivity) canTrackJob(records, input.activityId);
  const linkedBreak = (records.breakIntervals ?? []).find(interval => interval.sessionId === id);
  validateSessionTimes(records, input.start, input.end, id, linkedBreak?.id);
  const nextPath = sameActivity ? session.jobPath ?? sessionJobPath(records, activity.id) : sessionJobPath(records, activity.id);
  for (const entry of (records.goalEntries ?? []).filter(e => e.sessionId === id)) {
    const goalJobId = records.goals?.find(goal => goal.id === entry.goalId)?.jobId;
    if (!goalJobId || !nextPath.includes(goalJobId)) {
      entry.sessionId = null;
      entry.ownsSession = false;
      continue;
    }
    if (Date.parse(input.start) <= Date.parse(entry.occurredAt) && Date.parse(entry.occurredAt) <= Date.parse(input.end)) continue;
    requireValue(entry.ownsSession, "Move or unlink attached goal completions before changing this session range.");
    entry.occurredAt = new Date(input.start).toISOString();
  }
  // Keep the historical focused/obligation and group classification unless
  // the correction explicitly assigns the work to a different activity.
  const { noteEntries, expectedNotesRevision, notes, afterNotes, location, useJobDefaultLocation, ...fields } = input;
  requireValue(!(useJobDefaultLocation && location !== undefined),
    "Choose the job default or a specific location, not both.");
  if (noteEntries !== undefined) {
    replaceSessionNotes(session, noteEntries, expectedNotesRevision);
  } else {
    requireValue(notes === session.notes && (afterNotes === undefined || afterNotes === session.afterNotes),
      "Notes now have separate phases. Refresh the page before changing these notes.", 410);
  }
  Object.assign(session, fields, {
    start: new Date(input.start).toISOString(), end: new Date(input.end).toISOString(),
    kind: sameActivity ? session.kind : activity.kind,
    groupId: sameActivity ? session.groupId : activity.groupId ?? null,
    jobPath: nextPath,
    jobEdges: sameActivity ? session.jobEdges : sessionJobEdges(records, activity.id),
  });
  if (useJobDefaultLocation) session.location = effectiveLocation(records, activity.id, undefined);
  else if (location !== undefined) session.location = normalizePlace(location) ?? null;
  if (linkedBreak) {
    linkedBreak.start = session.start;
    linkedBreak.end = session.end;
    if (!sameActivity) linkedBreak.jobId = activity.id;
  }
});

mutate("patch", "/steady/sessions/:id/notes", UpdateSessionNotesBody, (records, input, req) => {
  const { id } = UpdateSessionNotesParams.parse(req.params);
  const session = records.sessions.find(s => s.id === id);
  requireValue(session, "Session not found.", 404);
  replaceSessionNotes(session, input.noteEntries, input.expectedNotesRevision, input.expectedActiveId);
});

router.delete("/steady/sessions/:id", async (req, res): Promise<void> => {
  const { id } = DeleteSessionParams.parse(req.params);
  await withRecords(req, res, records => {
    const session = records.sessions.find(s => s.id === id);
    requireValue(session, "Session not found.", 404);
    requireValue(session.end, "Clock out before deleting this session.");
    for (const entry of records.goalEntries ?? []) if (entry.sessionId === id) {
      entry.sessionId = null;
      entry.ownsSession = false;
    }
    for (const interval of records.breakIntervals ?? []) if (interval.sessionId === id) {
      interval.sessionId = null;
      interval.jobId = null;
    }
    records.sessions = records.sessions.filter(s => s.id !== id);
  });
  res.json(CreateActivityResponse.parse({ ok: true }));
});

function beginSession(
  records: Records, activityId: string, now: string, task = "", notes = "",
  entries?: Note[], targetSeconds?: number, routineId?: string,
  location?: NonNullable<Records["jobs"]>[number]["defaultLocation"] | null,
): void {
  canClockInJob(records, activityId);
  const activity = activityById(records, activityId);
  const routine = routineId ? records.routines?.find(item => item.id === routineId) : undefined;
  requireValue(!routineId || routine, "Work/break routine not found.", 404);
  let routineBlockIndex: number | undefined;
  let appliedTargetSeconds = targetSeconds;
  if (routine?.blocks?.length) {
    const progress = records.routineProgress?.find(item => item.routineId === routine.id);
    routineBlockIndex = progress?.nextBlockIndex ?? 0;
    const block = routine.blocks[routineBlockIndex];
    requireValue(block?.kind === "work" && block.jobId === activityId,
      "Choose the job for this routine’s next work block.", 409);
    requireValue(targetSeconds === undefined || targetSeconds === block.targetSeconds,
      "The selected routine’s work target cannot be overridden at clock-in.");
    appliedTargetSeconds = block.targetSeconds;
  } else if (routine) {
    requireValue(targetSeconds === undefined || targetSeconds === routine.workTargetSeconds,
      "The selected routine’s work target cannot be overridden at clock-in.");
    appliedTargetSeconds = routine.workTargetSeconds;
  }
  records.sessions.push({
    id: randomUUID(), activityId, start: now, end: null, task, notes: "",
    noteEntries: clockInNotes(entries, notes), notesRevision: 0,
    location: effectiveLocation(records, activity.id, location),
    source: "timer", afterNotes: "", sessionType: "work",
    ...(routine ? { routineId: routine.id, routineName: routine.name } : {}),
    ...(routineBlockIndex === undefined ? {} : { routineBlockIndex }),
    ...(appliedTargetSeconds === undefined ? {} : { targetSeconds: appliedTargetSeconds }),
    kind: activity.kind, groupId: activity.groupId ?? null,
    jobPath: sessionJobPath(records, activity.id),
    jobEdges: sessionJobEdges(records, activity.id),
  });
}

mutate("post", "/steady/timer/start", StartTimerBody, (records, input) => {
  requireValue(!activeSession(records), "A session is already running. Switch activities or clock out first.", 409);
  const now = new Date().toISOString();
  assertNoOverlap(records, Date.parse(now), Infinity);
  beginSession(records, input.activityId, now, input.task, input.notes, input.noteEntries, input.targetSeconds, input.routineId, input.location);
});

mutate("post", "/steady/timer/stop", StopTimerBody, (records, input) => {
  const session = activeSession(records);
  requireValue(session && session.id === input.expectedActiveId,
    "The active session changed in another tab. Refresh before clocking out.", 409);
  requireValue(!input.notes || input.notes === session.notes,
    "Notes now have separate phases. Refresh the page before changing these notes.", 410);
  appendAfterNotes(session, input.afterNoteEntries, input.afterNotes);
  const now = new Date().toISOString();
  recordCompletedWorkBlock(records, session, now);
  session.end = now;
});

mutate("post", "/steady/timer/switch", SwitchTimerBody, (records, input) => {
  const session = activeSession(records);
  requireValue(session && session.id === input.expectedActiveId,
    "The active session changed in another tab. Refresh before switching.", 409);
  requireValue(session.activityId !== input.activityId, "Choose a different activity to switch to.");
  canClockInJob(records, input.activityId);
  const now = new Date().toISOString();
  recordCompletedWorkBlock(records, session, now);
  session.end = now;
  beginSession(records, input.activityId, now, input.task, input.notes, input.noteEntries, input.targetSeconds, input.routineId, input.location);
});

router.use((error: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof TrackerError) {
    res.status(error.status).json({ error: error.message }); return;
  }
  if (error instanceof Error && error.name === "ZodError") {
    res.status(400).json({ error: "Check the form fields and try again.", details: error.message }); return;
  }
  req.log.error({ err: error }, "Tracker request failed");
  res.status(500).json({ error: "Your records could not be saved. Please try again." });
});

export default router;
