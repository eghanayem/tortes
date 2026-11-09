import { Router, type IRouter } from "express";
import { clerkClient } from "@clerk/express";
import { db, calendarAccounts, trackerWorkspaces } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { ClaimBrowserHistoryBody, DeleteAccountBody, DeleteAccountResponse, GetAccountStatusResponse } from "@workspace/api-zod";
import { accountDeletionEventIds } from "../lib/calendar-model";
import { GoogleFailure, googleCall, revokeGoogle } from "../lib/google-calendar";
import { readAccountRecords, withCalendar } from "../lib/calendar-store";
import { initialRecords, requireValue, TrackerError, type Records } from "../lib/tracker-records";
import { accountWorkspaceId, assertClaim, BROWSER_COOKIE, browserWorkspaceId, digest, ownerOf, populated } from "../lib/account-identity";

const router: IRouter = Router();
router.get("/steady/account", async (req, res): Promise<void> => {
  const ownerId = ownerOf(req), id = accountWorkspaceId(ownerId);
  await db.insert(trackerWorkspaces).values({ id, ownerId, records: initialRecords("UTC") }).onConflictDoNothing();
  const [account] = await db.select().from(trackerWorkspaces).where(eq(trackerWorkspaces.id, id));
  const sourceId = browserWorkspaceId(req);
  const [source] = sourceId ? await db.select().from(trackerWorkspaces).where(eq(trackerWorkspaces.id, sourceId)) : [];
  const browser = source && !source.ownerId ? source.records as Records : null;
  res.json(GetAccountStatusResponse.parse({
    claimUsed: !!account.historyClaimedAt, accountPopulated: populated(account.records as Records),
    browserJobs: browser?.jobs?.length ?? browser?.activities.length ?? 0,
    browserSessions: browser?.sessions.length ?? 0,
    sourceVersion: browser && populated(browser) ? digest(JSON.stringify(source.records)) : null,
  }));
});
router.post("/steady/account/claim", async (req, res): Promise<void> => {
  const input = ClaimBrowserHistoryBody.parse(req.body);
  const ownerId = ownerOf(req), id = accountWorkspaceId(ownerId), sourceId = browserWorkspaceId(req);
  requireValue(sourceId, "There is no browser history to claim.", 409);
  await db.transaction(async tx => {
    await tx.insert(trackerWorkspaces).values({ id, ownerId, records: initialRecords("UTC") }).onConflictDoNothing();
    // Deterministic lock ordering also serializes competing claims by accounts
    // that share a browser. Ownership transfer and removal commit together.
    const rows = await tx.select().from(trackerWorkspaces).where(inArray(trackerWorkspaces.id, [id, sourceId]))
      .orderBy(trackerWorkspaces.id).for("update");
    const target = rows.find(row => row.id === id)!;
    const source = rows.find(row => row.id === sourceId);
    assertClaim(target, source, input.expectedSourceVersion);
    await tx.update(trackerWorkspaces).set({
      records: source!.records, historyClaimedAt: new Date(), updatedAt: new Date(),
    }).where(eq(trackerWorkspaces.id, id));
    await tx.delete(trackerWorkspaces).where(eq(trackerWorkspaces.id, sourceId));
  });
  res.clearCookie(BROWSER_COOKIE, { path: "/api/steady", secure: true, httpOnly: true, sameSite: "none", partitioned: true });
  // Older browser cookies may predate CHIPS. Clear that variant too; neither
  // cookie can access the moved source after the atomic ownership transfer.
  res.clearCookie(BROWSER_COOKIE, { path: "/api/steady", secure: true, httpOnly: true, sameSite: "none" });
  res.json({ ok: true });
});
router.delete("/steady/account", async (req, res): Promise<void> => {
  const input = DeleteAccountBody.parse(req.body);
  const ownerId = ownerOf(req);
  const { records } = await readAccountRecords(ownerId);
  let googleAccessRevoked = true;
  let cleanupBlocked = false;

  try {
    await withCalendar(ownerId, async state => {
      state.mode = "manual";
      state.queue = {};
      const removeIds = accountDeletionEventIds(state, records, input.deleteCompletedEvents);
      const calendarId = state.destination?.id;
      if (removeIds.length && (!state.refresh || state.needsReauth || !calendarId)) {
        cleanupBlocked = true;
        return;
      }
      if (removeIds.length && calendarId) {
        for (const id of removeIds) {
          const mapping = state.mappings[id];
          if (!mapping) continue;
          const path = `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(mapping.eventId)}`;
          const response = await googleCall(ownerId, state, path, "DELETE");
          if (!response.ok && response.status !== 404 && response.status !== 410)
            throw new GoogleFailure(response.status, response.status === 401);
          delete state.mappings[id];
        }
      }

      if (state.refresh) {
        try { await revokeGoogle(ownerId, state); }
        catch { googleAccessRevoked = false; }
      }
    });
  } catch (error) {
    if (error instanceof GoogleFailure) {
      res.status(error.authorization ? 409 : 502).json({
        error: `Account not deleted. Automatic calendar publishing was paused, but Tortes could not remove all required future or planned Google Calendar events. ${error.message}`,
      });
      return;
    }
    if (error instanceof TrackerError) {
      res.status(error.status).json({ error: `Account not deleted. ${error.message}` });
      return;
    }
    throw error;
  }
  if (cleanupBlocked) {
    res.status(409).json({
      error: "Account not deleted. Automatic calendar publishing was paused. Reconnect Google Calendar so Tortes can remove future and planned events, then try again.",
    });
    return;
  }

  await db.transaction(async tx => {
    await tx.delete(calendarAccounts).where(eq(calendarAccounts.ownerId, ownerId));
    await tx.delete(trackerWorkspaces).where(eq(trackerWorkspaces.id, accountWorkspaceId(ownerId)));
  });

  try {
    await clerkClient.users.deleteUser(ownerId);
  } catch {
    req.log.error("Tortes data was deleted, but Clerk account deletion failed");
    res.status(502).json({ error: "Your Tortes data was deleted, but your sign-in account could not be deleted. Try this action again." });
    return;
  }
  res.json(DeleteAccountResponse.parse({ ok: true, googleAccessRevoked }));
});
export default router;
