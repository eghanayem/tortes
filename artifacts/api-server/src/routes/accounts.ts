import { Router, type IRouter } from "express";
import { db, trackerWorkspaces } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { ClaimBrowserHistoryBody, GetAccountStatusResponse } from "@workspace/api-zod";
import { initialRecords, requireValue, type Records } from "../lib/tracker-records";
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
export default router;
