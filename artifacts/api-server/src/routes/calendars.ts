import { Router, type IRouter, type Request } from "express";
import { createHash } from "node:crypto";
import { getAuth } from "@clerk/express";
import { db, calendarAccounts } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  GetCalendarStatusResponse, ListWritableCalendarsResponse, UpdateCalendarSettingsBody, SyncCalendarBody,
  GoogleCalendarCallbackQueryParams, CalendarFeedQueryParams,
} from "@workspace/api-zod";
import { ownerOf } from "../lib/account-identity";
import { hash, seal, unseal, enqueue, desiredChanges, renderIcs } from "../lib/calendar-model";
import { readAccountRecords, withCalendar } from "../lib/calendar-store";
import { authorizationUrl, exchangeCode, googleConfigured, nonce, revokeGoogle, writableCalendars } from "../lib/google-calendar";
import { requireValue } from "../lib/tracker-records";
import { validDay } from "../lib/tracker-time";
import { getClerkProxyHost } from "../middlewares/clerkProxyMiddleware";

export function publicOrigin(req: Request): string {
  const host = getClerkProxyHost(req);
  requireValue(host && /^[a-z0-9.-]+(?::[0-9]+)?$/i.test(host), "Invalid application host.");
  // Redirects are stored at authorization start, never reconstructed from the
  // callback query. The production edge supplies the canonical public host.
  return `https://${host}`;
}
const publicRouter: IRouter = Router();
const router: IRouter = Router();
publicRouter.get("/steady/calendar/feed", async (req, res): Promise<void> => {
  res.set({ "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" });
  const parsed = CalendarFeedQueryParams.safeParse(req.query);
  const token = parsed.success ? parsed.data.token : "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) { res.status(404).send("Feed not found"); return; }
  const [account] = await db.select({ ownerId: calendarAccounts.ownerId }).from(calendarAccounts).where(eq(calendarAccounts.feedHash, hash(token)));
  if (!account) { res.status(404).send("Feed not found"); return; }
  const { records, modified } = await readAccountRecords(account.ownerId);
  res.type("text/calendar; charset=utf-8").send(renderIcs(account.ownerId, records, modified));
});
router.get("/steady/calendar", async (req, res): Promise<void> => {
  const owner = ownerOf(req), { records } = await readAccountRecords(owner);
  const status = await withCalendar(owner, (state, feedHash) => ({
    configured: googleConfigured(), connected: !!state.refresh, needsReauth: state.needsReauth,
    mode: state.mode, calendarId: state.ready ? state.destination?.id ?? null : null,
    calendarName: state.ready ? state.destination?.name ?? null : null, publishFrom: state.publishFrom ?? null,
    pending: new Set([...Object.keys(desiredChanges(owner, state, records)), ...Object.keys(state.queue)]).size,
    errors: Object.values(state.queue).filter(q => q.error).length,
    lastSyncedAt: state.lastSyncedAt ?? null, lastRepairAt: state.lastRepairAt ?? null,
    lastError: state.lastError ?? null, feedEnabled: !!feedHash,
  }));
  res.json(GetCalendarStatusResponse.parse(status));
});
router.post("/steady/calendar/google/authorize", async (req, res): Promise<void> => {
  const owner = ownerOf(req), stateToken = nonce(), verifier = nonce();
  const redirect = `${publicOrigin(req)}/api/steady/calendar/google/callback`;
  const url = authorizationUrl(stateToken, redirect, createHash("sha256").update(verifier).digest("base64url"));
  await withCalendar(owner, state => {
    state.oauth = { hash: hash(stateToken), verifier: seal(verifier, owner), expires: Date.now() + 10 * 60000,
      sessionId: getAuth(req).sessionId!, redirect };
  });
  res.json({ url });
});
router.get("/steady/calendar/google/callback", async (req, res): Promise<void> => {
  res.set("Referrer-Policy", "no-referrer");
  try {
    const input = GoogleCalendarCallbackQueryParams.parse(req.query), owner = ownerOf(req);
    await withCalendar(owner, async state => {
      const pending = state.oauth;
      requireValue(pending && pending.expires >= Date.now() && pending.hash === hash(input.state)
        && pending.sessionId === getAuth(req).sessionId, "Calendar authorization expired or did not match this sign-in.", 403);
      // Consume before exchange, even on denial/failure; a callback cannot replay.
      delete state.oauth;
      requireValue(!input.error && input.code, "Calendar authorization was not granted.");
      const grant = await exchangeCode(owner, input.code, unseal(pending.verifier, owner), pending.redirect);
      Object.assign(state, grant);
      state.needsReauth = false; state.ready = false; state.queue = {}; delete state.lastError;
    });
    res.redirect("/settings?calendar=connected");
  } catch {
    // No authorization codes, state nonces, tokens or provider bodies in logs/redirects.
    res.redirect("/settings?calendar=authorization-failed");
  }
});
router.get("/steady/calendar/calendars", async (req, res): Promise<void> => {
  const owner = ownerOf(req);
  res.json(ListWritableCalendarsResponse.parse(await withCalendar(owner, state => writableCalendars(owner, state))));
});
router.patch("/steady/calendar", async (req, res): Promise<void> => {
  const input = UpdateCalendarSettingsBody.parse(req.body), owner = ownerOf(req);
  const { records } = await readAccountRecords(owner);
  await withCalendar(owner, async state => {
    if (input.calendarId !== undefined) {
      requireValue(!state.ready || state.destination?.id === input.calendarId,
        "Disconnect first to change destinations. Existing external copies will remain.");
      const calendars = await writableCalendars(owner, state);
      const selected = calendars.find(c => c.id === input.calendarId);
      requireValue(selected, "Choose a writable calendar authorized by your Google account.");
      if (state.destination?.id !== selected.id) {
        state.mappings = {}; state.queue = {}; state.publishFrom = new Date().toISOString();
        state.excluded = records.sessions.filter(s => s.end).map(s => s.id);
        delete state.lastSyncedAt;
        delete state.lastReconciledAt; delete state.reconcileSince; delete state.reconcileStartedAt;
        delete state.reconcilePageToken; delete state.lastRepairAt;
      }
      state.destination = selected; state.ready = true;
    }
    if (input.mode !== undefined) {
      if (input.mode === "manual" && state.mode !== "manual") state.queue = {};
      state.mode = input.mode;
    }
    if (state.mode === "automatic" && state.ready) enqueue(owner, state, records);
  });
  res.json({ ok: true });
});
router.post("/steady/calendar/sync", async (req, res): Promise<void> => {
  const input = SyncCalendarBody.parse(req.body), owner = ownerOf(req);
  const { records } = await readAccountRecords(owner);
  await withCalendar(owner, state => {
    requireValue(state.refresh && !state.needsReauth && state.ready, "Connect Google and select a writable calendar first.", 409);
    if (input.since !== undefined) {
      requireValue(validDay(input.since) && input.since >= "2000-01-01"
        && input.since <= new Date().toISOString().slice(0, 10), "Choose a historical date from 2000 through today.");
      const since = `${input.since}T00:00:00.000Z`;
      if (!state.publishFrom || since < state.publishFrom) state.publishFrom = since;
    }
    enqueue(owner, state, records);
    // Explicit retry, without waiting out an earlier backoff.
    for (const work of Object.values(state.queue)) { work.nextAt = Date.now(); delete work.error; }
    delete state.lastError;
  });
  res.json({ ok: true });
});
router.post("/steady/calendar/disconnect", async (req, res): Promise<void> => {
  const owner = ownerOf(req);
  await withCalendar(owner, async state => {
    let revokeFailed = false;
    try { await revokeGoogle(owner, state); } catch { revokeFailed = true; }
    delete state.refresh; delete state.access; delete state.accessExpires; delete state.oauth;
    state.needsReauth = false; state.ready = false; state.queue = {};
    state.lastError = revokeFailed ? "Disconnected locally. Google revocation could not be confirmed; remove Tortes from your Google Account permissions." : undefined;
  });
  res.json({ ok: true });
});
router.get("/steady/calendar/export", async (req, res): Promise<void> => {
  const owner = ownerOf(req), { records, modified } = await readAccountRecords(owner);
  res.set("Content-Disposition", 'attachment; filename="tortes-sessions.ics"');
  res.type("text/calendar; charset=utf-8").send(renderIcs(owner, records, modified));
});
router.post("/steady/calendar/feed", async (req, res): Promise<void> => {
  const ownerId = ownerOf(req), token = nonce(), origin = publicOrigin(req);
  await withCalendar(ownerId, () => undefined);
  await db.update(calendarAccounts).set({ feedHash: hash(token) }).where(eq(calendarAccounts.ownerId, ownerId));
  res.json({ url: `${origin}/api/steady/calendar/feed?token=${token}` });
});
router.delete("/steady/calendar/feed", async (req, res): Promise<void> => {
  await db.update(calendarAccounts).set({ feedHash: null }).where(eq(calendarAccounts.ownerId, ownerOf(req)));
  res.json({ ok: true });
});
export { publicRouter as calendarFeedRouter };
export default router;
