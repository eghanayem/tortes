import { createHash } from "node:crypto";
import type { Request } from "express";
import { getAuth } from "@clerk/express";
import { requireValue, type Records } from "./tracker-records";

export const BROWSER_COOKIE = "steady_workspace";
export const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export const accountWorkspaceId = (owner: string) => `account:${digest(owner)}`;
export function ownerOf(req: Request): string {
  const owner = getAuth(req).userId;
  requireValue(owner, "Sign in to access your private records.", 401);
  return owner;
}
export function browserWorkspaceId(req: Request): string | null {
  const token = req.headers.cookie?.split(";").map(s => s.trim())
    .find(s => s.startsWith(`${BROWSER_COOKIE}=`))?.slice(BROWSER_COOKIE.length + 1);
  return token && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)
    ? digest(token) : null;
}
export function populated(records: Records): boolean {
  return [records.jobs, records.goals, records.sessions, records.checkins, records.goalEntries, records.schedules,
    records.activities, records.groups, records.habits].some(list => !!list?.length)
    || (records.weekStartHistory?.length ?? 0) > 1 || (records.weekStartsOn ?? 0) !== 0;
}
export function assertClaim(target: { records: unknown; historyClaimedAt: Date | null },
  source: { records: unknown; ownerId: string | null } | undefined, expected: string): void {
  requireValue(!target.historyClaimedAt, "This account already used its one-time history claim.", 409);
  requireValue(!populated(target.records as Records), "This account already has records. Browser history was not merged or deleted.", 409);
  requireValue(source && !source.ownerId, "Browser history is no longer available. No account data was changed.", 409);
  requireValue(digest(JSON.stringify(source.records)) === expected,
    "Browser history changed. Review the latest history offer and confirm again.", 409);
}
