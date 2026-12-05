import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { initialRecords, type SessionRecord } from "./tracker-records";
import { assertClaim, digest, accountWorkspaceId } from "./account-identity";
import {
  initialCalendar, eventBody, bodyHash, desiredChanges, desiredEventBodies, eventNeedsRepair,
  enqueue, mappedEventId, accountDeletionEventIds, hash,
  renderIcs, foldLine, seal, unseal, type CalendarState,
} from "./calendar-model";
import { deliverOne, reconcileExternalEvents } from "./calendar-worker";
import { publishEvent, authorizationUrl, GOOGLE_SCOPES, GoogleFailure, type EventTransport } from "./google-calendar";
import { privateRequestAllowed } from "./request-policy";

const notes = [
  { id: "b", phase: "before" as const, text: "Before intention" },
  { id: "d", phase: "during" as const, text: "During discovery" },
  { id: "a", phase: "after" as const, text: "After reflection" },
  { id: "l", phase: "legacy" as const, text: "Legacy provenance" },
];
const session = (): SessionRecord => ({
  id: "session-a", activityId: "job", start: "2026-11-01T10:00:00.000Z", end: "2026-11-01T11:00:00.000Z",
  task: "Problem set", notes: "", noteEntries: structuredClone(notes),
  kind: "focused", groupId: null, source: "manual",
});
function records() {
  const result = initialRecords("America/Chicago");
  result.jobs = [{ id: "job", name: "Math", color: "#123456", kind: "focused",
    createdAt: "2026-01-01T00:00:00Z", archivedAt: null, parentId: null, goalMode: "all" }];
  result.sessions = [session()]; return result;
}
const ready = (): CalendarState => ({ ...initialCalendar(), refresh: "sealed-placeholder", ready: true,
  destination: { id: "my/calendar@example", name: "My own calendar" }, publishFrom: "2026-10-01T00:00:00Z" });
const now = Date.parse("2026-11-01T10:15:00Z");
const response = (status = 200) => new Response(null, { status });
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json" },
});

test("titles and descriptions contain the exact job label and distinct note phases", () => {
  const r = records(), body = eventBody("owner", r, r.sessions[0], now);
  assert.equal(body.summary, "Math: Problem set");
  for (const heading of ["Before", "During", "After", "Legacy notes (previously combined)"]) assert.ok(body.description?.includes(heading));
  for (const n of notes) assert.ok(body.description?.includes(n.text));
  r.sessions[0].task = "  ";
  assert.equal(eventBody("owner", r, r.sessions[0], now).summary, "Math");
  r.sessions[0].noteEntries![0].text = "<script>&";
  assert.ok(eventBody("owner", r, r.sessions[0], now).description?.includes("&lt;script&gt;&amp;"));
});
test("Google descriptions omit empty phases and number multiple notes", () => {
  const r = records();
  r.sessions[0].noteEntries = [
    { id: "b1", phase: "before", text: "First intention" },
    { id: "b2", phase: "before", text: "Second intention" },
    { id: "d1", phase: "during", text: "A discovery" },
  ];
  const body = eventBody("owner", r, r.sessions[0], now);
  assert.match(body.description ?? "", /Before #1\nFirst intention/);
  assert.match(body.description ?? "", /Before #2\nSecond intention/);
  assert.match(body.description ?? "", /During\nA discovery/);
  assert.doesNotMatch(body.description ?? "", /After/);
  assert.match(renderIcs("owner", r, new Date(now)), /DESCRIPTION:Before #1/);
  r.sessions[0].noteEntries = [];
  assert.equal(eventBody("owner", r, r.sessions[0], now).description, undefined);
  assert.doesNotMatch(renderIcs("owner", r, new Date(now)), /^DESCRIPTION:/m);
});
test("calendar location and details publish only when Tortes has them", () => {
  const r = records();
  r.sessions[0].noteEntries = [];
  r.sessions[0].location = {
    name: "Campus library", latitude: 41.8781, longitude: -87.6298, details: "Room 204",
  };
  let body = eventBody("owner", r, r.sessions[0], now);
  assert.equal(body.location, "Campus library");
  assert.equal(body.description, "Location details: Room 204");
  assert.match(renderIcs("owner", r, new Date(now)), /LOCATION:Campus library/);
  assert.ok(renderIcs("owner", r, new Date(now)).includes("DESCRIPTION:Location details: Room 204"));
  r.sessions[0].location.name = "Campus, library";
  assert.ok(renderIcs("owner", r, new Date(now)).includes("LOCATION:Campus\\, library"));

  r.sessions[0].location.details = "  ";
  body = eventBody("owner", r, r.sessions[0], now);
  assert.equal(body.location, "Campus, library");
  assert.equal(body.description, undefined);
});
test("account deletion always removes unfinished events and optionally removes completed history", () => {
  const r = records();
  r.sessions[0].id = "completed";
  r.sessions[0].end = "2026-11-01T09:00:00.000Z";
  r.sessions.push({ ...session(), id: "active", end: null });
  r.plannedSessions = [{
    id: "planned", kind: "event", jobId: "job", name: "Exam preparation",
    start: "2026-11-02T10:00:00.000Z", end: "2026-11-02T11:00:00.000Z",
    noteEntries: [], askForReview: true, publishToCalendar: true, status: "needs_review",
    scheduleId: null, occurrenceIndex: null, sessionId: null,
    createdAt: "2026-11-01T09:00:00.000Z", lastIssue: null,
  }];
  const state = ready();
  state.mappings = Object.fromEntries(["completed", "active", "planned", "orphan"].map(id =>
    [id, { eventId: `event-${id}`, generation: 0, hash: "published" }],
  ));

  assert.deepEqual(accountDeletionEventIds(state, r, false, now), ["active", "planned", "orphan"]);
  assert.deepEqual(accountDeletionEventIds(state, r, true, now), ["completed", "active", "planned", "orphan"]);
});
test("active provisional display ends never modify session times and clock-out publishes actual end", () => {
  const r = records(); r.sessions[0].end = null;
  r.sessions[0].noteEntries = [];
  const before = structuredClone(r.sessions[0]);
  const active = eventBody("owner", r, r.sessions[0], now);
  assert.ok(Date.parse(active.end.dateTime) >= now + 15 * 60000);
  assert.equal(active.description, undefined);
  assert.deepEqual(r.sessions[0], before);
  r.sessions[0].end = "2026-11-01T10:17:39.567Z";
  assert.equal(eventBody("owner", r, r.sessions[0], now).end.dateTime, r.sessions[0].end);
});
test("history is opt-in, while new manual records with old dates remain publishable", () => {
  const r = records(), state = ready();
  state.publishFrom = "2026-11-07T00:00:00Z"; state.excluded = ["session-a"];
  assert.equal(Object.keys(desiredChanges("o", state, r, now)).length, 0);
  r.sessions.push({ ...session(), id: "new-manual" });
  assert.deepEqual(Object.keys(desiredChanges("o", state, r, now)), ["new-manual"]);
  state.publishFrom = "2026-11-01T00:00:00Z";
  assert.equal(Object.keys(desiredChanges("o", state, r, now)).length, 2);
});
test("enabled planned events publish ahead of time and keep one identity when confirmed", () => {
  const r = records(), state = ready();
  r.sessions = [];
  r.plannedSessions = [{
    id: "plan-a", kind: "event", jobId: "job", name: "Upcoming exam prep",
    start: "2026-11-08T10:00:00.000Z", end: "2026-11-08T11:00:00.000Z",
    noteEntries: structuredClone(notes), askForReview: true, publishToCalendar: true,
    status: "planned", scheduleId: null, occurrenceIndex: null, sessionId: null,
    createdAt: "2026-11-01T00:00:00.000Z", lastIssue: null,
  }];
  const planned = desiredChanges("o", state, r, now);
  assert.deepEqual(Object.keys(planned), ["plan-a"]);
  assert.equal(planned["plan-a"]!.body?.summary, "Math: Upcoming exam prep");
  assert.ok(planned["plan-a"]!.body?.description?.includes("Before"));
  assert.equal((renderIcs("o", r, new Date(now)).match(/BEGIN:VEVENT/g) ?? []).length, 1);

  const eventId = "plan-a";
  state.mappings[eventId] = {
    eventId: "calendar-event", generation: 0, hash: planned[eventId]!.hash,
  };
  const actual = { ...session(), id: eventId, activityId: "job", task: "Upcoming exam prep", source: "planned" as const,
    plannedSessionId: eventId, start: r.plannedSessions[0]!.start, end: r.plannedSessions[0]!.end };
  r.sessions = [actual];
  r.plannedSessions[0]!.status = "confirmed";
  r.plannedSessions[0]!.sessionId = eventId;
  const confirmed = desiredChanges("o", state, r, now);
  assert.deepEqual(Object.keys(confirmed), []);
  assert.equal(state.mappings[eventId]!.eventId, "calendar-event");
  assert.ok(planned[eventId]!.body?.description?.includes("Before"));

  r.sessions[0]!.publishToCalendar = false;
  assert.equal(desiredChanges("o", state, r, now)[eventId]!.body, null);
  assert.equal((renderIcs("o", r, new Date(now)).match(/BEGIN:VEVENT/g) ?? []).length, 0);
});
test("future schedule occurrences publish ahead of time and honor occurrence overrides", () => {
  const r = records(), state = ready();
  r.sessions = [];
  r.schedules = [{
    id: "weekly-class", jobId: "job", name: "Weekly class",
    start: "2026-11-08T10:00:00.000Z", durationMinutes: 45,
    every: { count: 1, unit: "week", anchor: "2026-11-08T10:00:00.000Z" },
    timezone: "UTC", notes: "", enabled: true, askForReview: true,
    publishToCalendar: true, publishOverrides: {}, cancelledOccurrences: [],
    nextStart: "2026-11-08T10:00:00.000Z", skipped: 0, lastIssue: null,
  }];
  r.scheduleCursors = { "weekly-class": 0 };
  const first = desiredChanges("o", state, r, now);
  const occurrenceId = createHash("sha256").update("weekly-class:0").digest("hex");
  assert.ok(first[occurrenceId]?.body);
  assert.equal(first[occurrenceId]!.body!.description, undefined);
  assert.ok((renderIcs("o", r, new Date(now)).match(/BEGIN:VEVENT/g) ?? []).length > 1);
  state.mappings[occurrenceId] = {
    eventId: "calendar-occurrence", generation: 0, hash: first[occurrenceId]!.hash,
  };

  r.schedules![0]!.publishOverrides!["0"] = false;
  assert.equal(desiredChanges("o", state, r, now)[occurrenceId]!.body, null);

  r.schedules![0]!.publishOverrides!["0"] = true;
  r.plannedSessions = [{
    id: occurrenceId, kind: "schedule", jobId: "job", name: "Weekly class",
    start: "2026-11-08T10:00:00.000Z", end: "2026-11-08T10:45:00.000Z",
    noteEntries: [], askForReview: true, publishToCalendar: true, status: "planned",
    scheduleId: "weekly-class", occurrenceIndex: 0, sessionId: null,
    createdAt: "2026-11-01T00:00:00.000Z", lastIssue: null,
  }];
  assert.ok(!desiredChanges("o", state, r, now)[occurrenceId]);
});
test("one session produces one mapping even with shared parents, job renames and notes edits queue updates", () => {
  const r = records(), state = ready();
  r.sessions[0].jobPath = ["Classes", "Coding", "Classes"];
  enqueue("o", state, r, now); assert.equal(Object.keys(state.queue).length, 1);
  const first = state.queue["session-a"];
  state.mappings["session-a"] = { eventId: "mapped", generation: 0, hash: first.hash };
  enqueue("o", state, r, now); assert.equal(Object.keys(state.queue).length, 0);
  r.jobs![0].name = "Renamed";
  enqueue("o", state, r, now); assert.equal(Object.keys(state.queue).length, 1);
  assert.equal(state.queue["session-a"].body!.summary, "Renamed: Problem set");
});
test("archive alone retains events, erasing a session queues the mapped deletion", () => {
  const r = records(), state = ready();
  state.mappings["session-a"] = { eventId: "mapped", generation: 0, hash: bodyHash(eventBody("o", r, r.sessions[0], now)) };
  r.jobs![0].archivedAt = "2026-11-01T12:00:00Z";
  assert.deepEqual(desiredChanges("o", state, r, now), {});
  r.sessions = [];
  assert.equal(desiredChanges("o", state, r, now)["session-a"].body, null);
});
test("repeat automatic reconciliation preserves retry backoff for unchanged work", () => {
  const r = records(), state = ready();
  enqueue("o", state, r, now); state.queue["session-a"].attempts = 4; state.queue["session-a"].nextAt = now + 99999;
  enqueue("o", state, r, now + 10);
  assert.equal(state.queue["session-a"].attempts, 4);
  assert.equal(state.queue["session-a"].nextAt, now + 99999);
});
test("Google payload hashes ignore JSONB object-key ordering", () => {
  const r = records(), body = eventBody("o", r, r.sessions[0], now);
  const reordered = Object.fromEntries(Object.entries(body).reverse()) as typeof body;
  assert.equal(bodyHash(body), bodyHash(reordered));
});
test("reconciliation checks only Tortes-owned events and repairs remote edits", async () => {
  const r = records(), state = ready();
  const body = eventBody("o", r, r.sessions[0], now);
  state.mappings["session-a"] = { eventId: "mapped", generation: 0, hash: bodyHash(body), etag: "version-1" };
  const external = {
    id: "mapped", etag: "version-2", status: "confirmed", summary: "Edited in Google", description: body.description,
    start: body.start, end: body.end, visibility: body.visibility, transparency: body.transparency,
    reminders: body.reminders, extendedProperties: body.extendedProperties, location: "Campus",
    anyoneCanAddSelf: false, guestsCanInviteOthers: true, guestsCanModify: false, guestsCanSeeOtherGuests: true,
  };
  let listPath = "";
  const count = await reconcileExternalEvents("o", state, r, async (path, method) => {
    assert.equal(method, "GET");
    listPath = path;
    return jsonResponse({ items: [external, { ...external, id: "unrelated", extendedProperties: { private: { steadyOwner: "other" } } }] });
  }, now);
  const query = new URL(listPath, "https://calendar.test").searchParams;
  assert.equal(query.get("showDeleted"), "true");
  assert.ok(query.get("updatedMin"));
  assert.match(query.get("fields") ?? "", /items\(id,etag,status/);
  assert.equal(query.get("privateExtendedProperty"), null);
  assert.equal(count, 1);
  assert.equal(state.queue["session-a"]?.reason, "external-edit");
  assert.equal(state.queue.unrelated, undefined);
  assert.equal(state.lastReconciledAt, new Date(now).toISOString());

  let replacement: Record<string, unknown> | undefined;
  const delivered = await deliverOne("o", state, async (_path, method, requestBody) => {
    if (method === "GET") return jsonResponse({ ...external, colorId: "5", attendees: [{ email: "someone@example.test" }] });
    assert.equal(method, "PUT");
    replacement = requestBody as Record<string, unknown>;
    return response();
  }, now + 1000);
  assert.equal(delivered, true);
  assert.equal(replacement?.summary, body.summary);
  assert.equal(replacement?.location, "Campus");
  assert.equal("colorId" in (replacement ?? {}), false);
  assert.equal("attendees" in (replacement ?? {}), false);
  assert.equal(state.lastRepairAt, new Date(now + 1000).toISOString());
  assert.equal(state.queue["session-a"], undefined);
});
test("location-only edits are ignored until Tortes has a location value", () => {
  const r = records(), state = ready(), body = eventBody("o", r, r.sessions[0], now);
  const remote = {
    id: "mapped", status: "confirmed", summary: body.summary, description: body.description,
    start: body.start, end: body.end, visibility: body.visibility, transparency: body.transparency,
    reminders: body.reminders, extendedProperties: body.extendedProperties, location: "Calendar-only place",
    anyoneCanAddSelf: false, guestsCanInviteOthers: true, guestsCanModify: false, guestsCanSeeOtherGuests: true,
  };
  assert.equal(eventNeedsRepair(remote, body), false);
  assert.equal(eventNeedsRepair({ ...remote, summary: "Manual title" }, body), true);
});
test("legacy calendar mappings establish an ETag baseline without auto-publishing local manual edits", async () => {
  const r = records(), state = ready();
  const original = eventBody("o", r, r.sessions[0], now);
  state.mappings["session-a"] = { eventId: "mapped", generation: 0, hash: bodyHash(original) };
  r.jobs![0].name = "A local manual change";
  const count = await reconcileExternalEvents("o", state, r, async () => jsonResponse({
    items: [{
      id: "mapped", etag: "existing-version", status: "confirmed", summary: original.summary,
      description: original.description, start: original.start, end: original.end, visibility: original.visibility,
      transparency: original.transparency, reminders: original.reminders,
      extendedProperties: original.extendedProperties,
    }],
  }), now);
  assert.equal(count, 0);
  assert.equal(state.mappings["session-a"].etag, "existing-version");
  assert.equal(state.queue["session-a"], undefined);
});
test("reconciliation restores externally deleted mapped events", async () => {
  const r = records(), state = ready(), body = eventBody("o", r, r.sessions[0], now);
  state.mappings["session-a"] = { eventId: "mapped", generation: 0, hash: bodyHash(body), etag: "version-1" };
  await reconcileExternalEvents("o", state, r, async () => jsonResponse({
    items: [{ id: "mapped", status: "cancelled" }],
  }), now);
  assert.equal(state.queue["session-a"]?.reason, "external-edit");
});
test("manual queued payload is a snapshot until another explicit enqueue", () => {
  const r = records(), state = ready(); enqueue("o", state, r, now);
  r.sessions[0].task = "Later edit";
  assert.equal(state.queue["session-a"].body!.summary, "Math: Problem set");
  enqueue("o", state, r, now); assert.equal(state.queue["session-a"].body!.summary, "Math: Later edit");
});
test("ambiguous insert retries use deterministic IDs and replace the existing event", async () => {
  const r = records(), state = ready(), inserted = new Set<string>(), ids: string[] = [];
  const methods: string[] = [];
  enqueue("o", state, r, now);
  const call: EventTransport = async (_path, method, body) => {
    methods.push(method);
    if (method === "POST") {
      const id = (body as { id: string }).id; ids.push(id);
      if (inserted.has(id)) return response(409);
      inserted.add(id); throw new GoogleFailure(503); // provider saved, response lost
    }
    if (method === "GET") return jsonResponse({ location: "Library" });
    return response();
  };
  await deliverOne("o", state, call, now);
  assert.equal(state.queue["session-a"].attempts, 1);
  await deliverOne("o", state, call, now + 20001);
  assert.equal(Object.keys(state.queue).length, 0); assert.equal(inserted.size, 1); assert.equal(ids[0], ids[1]);
  assert.deepEqual(methods, ["POST", "POST", "GET", "PUT"]);
});
test("successful calendar writes retain Google's ETag for later edit detection", async () => {
  const r = records(), state = ready();
  enqueue("o", state, r, now);
  await deliverOne("o", state, async () => jsonResponse({ id: "mapped", etag: "google-version-1" }), now);
  assert.equal(state.mappings["session-a"]?.etag, "google-version-1");
});
test("published mapped events update in place and external tombstones receive one replacement generation", async () => {
  const r = records(), state = ready(); enqueue("o", state, r, now);
  state.mappings["session-a"] = { eventId: mappedEventId("o", state.destination!.id, "session-a"), generation: 0, hash: "old" };
  const methods: string[] = [];
  await deliverOne("o", state, async (_path, method) => { methods.push(method); return response(method === "GET" ? 410 : 200); }, now);
  assert.deepEqual(methods, ["GET", "POST"]); assert.equal(state.mappings["session-a"].generation, 1);
  enqueue("o", state, r, now); assert.equal(Object.keys(state.queue).length, 0);
});
test("deletion retries treat missing external events as success", async () => {
  const r = records(), state = ready(); r.sessions = [];
  state.mappings["session-a"] = { eventId: "mapped", generation: 0, hash: "old" };
  enqueue("o", state, r, now);
  await deliverOne("o", state, async (_p, method) => { assert.equal(method, "DELETE"); return response(404); }, now);
  assert.equal(Object.keys(state.mappings).length, 0); assert.equal(Object.keys(state.queue).length, 0);
});
test("revoked authorization pauses retries and never changes Tortes records", async () => {
  const r = records(), prior = structuredClone(r), state = ready(); enqueue("o", state, r, now);
  await deliverOne("o", state, async () => { throw new GoogleFailure(401, true); }, now);
  assert.equal(state.needsReauth, true);
  assert.equal(await deliverOne("o", state, async () => { throw new Error("must not call"); }, now + 50000), false);
  assert.deepEqual(r, prior);
});
test("disconnected calendars cannot deliver pending writes", async () => {
  const r = records(), state = ready(); enqueue("o", state, r, now); delete state.refresh;
  assert.equal(await deliverOne("o", state, async () => { throw new Error("must not call"); }, now), false);
});
test("event IDs isolate users, calendars and replacement generations", () => {
  const ids = [mappedEventId("a", "c", "s"), mappedEventId("b", "c", "s"), mappedEventId("a", "d", "s"), mappedEventId("a", "c", "s", 1)];
  assert.equal(new Set(ids).size, 4); for (const id of ids) assert.match(id, /^[0-9a-v]{5,1024}$/);
});
test("ics is UTC, escaped, CRLF terminated, phase-complete and stable across edits", () => {
  const r = records(); r.jobs![0].name = "A,B;C\\D"; r.sessions[0].noteEntries![0].text = "line1\r\nline2";
  const first = renderIcs("owner", r, new Date("2026-11-07T12:00:00Z"));
  assert.ok(first.includes("SUMMARY:A\\,B\\;C\\\\D: Problem set\r\n"));
  assert.ok(first.includes("DTSTART:20261101T100000Z\r\n")); assert.ok(first.includes("line1\\nline2"));
  assert.ok(first.endsWith("END:VCALENDAR\r\n")); assert.equal(first.replace(/\r\n/g, "").includes("\n"), false);
  const uid = first.match(/^UID:.*$/m)![0];
  r.sessions[0].task = "Edited"; assert.ok(renderIcs("owner", r, new Date()).includes(uid));
  assert.notEqual(renderIcs("someone-else", r, new Date()).match(/^UID:.*$/m)![0], uid);
});
test("ics omits live timers, reflects deletion, never duplicates shared-parent work", () => {
  const r = records(); r.sessions[0].jobPath = ["a", "b", "a"];
  assert.equal((renderIcs("o", r, new Date()).match(/BEGIN:VEVENT/g) ?? []).length, 1);
  r.sessions[0].end = null; assert.equal(renderIcs("o", r, new Date()).includes("BEGIN:VEVENT"), false);
  r.sessions = []; assert.equal(renderIcs("o", r, new Date()).includes("BEGIN:VEVENT"), false);
});
test("folding respects75 UTF8 octets including continuation spaces and round trips Unicode", () => {
  const text = `DESCRIPTION:${"你好🙂é".repeat(80)}`, folded = foldLine(text);
  for (const line of folded.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(folded.replace(/\r\n /g, ""), text);
});
test("refresh-token encryption is randomized, authenticated and bound to its owner", () => {
  const first = seal("test-token-not-a-real-credential", "a"), second = seal("test-token-not-a-real-credential", "a");
  assert.notEqual(first, second); assert.equal(unseal(first, "a"), "test-token-not-a-real-credential");
  assert.throws(() => unseal(first, "b"));
  const bytes = Buffer.from(first, "base64url"); bytes[30] ^= 1; assert.throws(() => unseal(bytes.toString("base64url"), "a"));
});
test("OAuth requests separate scoped offline calendar consent with PKCE and state", () => {
  const url = new URL(authorizationUrl("test-state", "https://example.test/callback", "test-challenge"));
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent select_account"); assert.equal(url.searchParams.get("state"), "test-state");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.deepEqual(url.searchParams.get("scope")!.split(" "), GOOGLE_SCOPES);
});
test("claims reject populated/previously-claimed accounts, changed sources and already-owned sources", () => {
  const source = { records: records(), ownerId: null }, version = digest(JSON.stringify(source.records));
  const target = { records: initialRecords("UTC"), historyClaimedAt: null };
  assert.doesNotThrow(() => assertClaim(target, source, version));
  assert.throws(() => assertClaim({ ...target, records: records() }, source, version), /already has records/);
  assert.throws(() => assertClaim({ ...target, historyClaimedAt: new Date() }, source, version), /already used/);
  assert.throws(() => assertClaim(target, source, "stale"), /changed/);
  assert.throws(() => assertClaim(target, { ...source, ownerId: "someone" }, version), /no longer/);
  assert.throws(() => assertClaim(target, undefined, version), /no longer/);
});
test("account keys cannot collide with legacy cookie workspaces and never accept client workspace ids", () => {
  assert.notEqual(accountWorkspaceId("a"), accountWorkspaceId("b"));
  assert.match(accountWorkspaceId("a"), /^account:[0-9a-f]{64}$/);
});
test("credentialed cross-origin reads and writes cannot expose private records", () => {
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    assert.equal(privateRequestAllowed({ expectedOrigin: "https://app.test", origin: "https://evil.test", method, path: "/state" }), false);
    assert.equal(privateRequestAllowed({ expectedOrigin: "https://app.test", site: "cross-site", method, path: "/state" }), false);
    assert.equal(privateRequestAllowed({ expectedOrigin: "https://app.test", origin: "https://app.test", method, path: "/state" }), true);
  }
  assert.equal(privateRequestAllowed({ expectedOrigin: "https://app.test", site: "cross-site", method: "GET", path: "/calendar/google/callback" }), true);
  assert.equal(privateRequestAllowed({ expectedOrigin: "https://app.test", site: "cross-site", method: "POST", path: "/calendar/google/callback" }), false);
});
