import { randomBytes } from "node:crypto";
import { requireValue, TrackerError } from "./tracker-records";
import { seal, unseal, type CalendarState, type GoogleEvent } from "./calendar-model";
import { z } from "zod/v4";

const tokenSchema = z.object({
  access_token: z.string().min(1), refresh_token: z.string().optional(),
  expires_in: z.number().positive().optional(), scope: z.string().optional(),
});
const calendarsSchema = z.object({
  items: z.array(z.object({
    id: z.string(), accessRole: z.string(), summary: z.string().optional(), summaryOverride: z.string().optional(),
  })).optional(),
  nextPageToken: z.string().optional(),
});

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
];
export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.SESSION_SECRET);
export const nonce = () => randomBytes(32).toString("base64url");
export class GoogleFailure extends Error {
  constructor(public status: number, public authorization = false) {
    super(authorization ? "Google access expired or was revoked. Reconnect your calendar."
      : status === 429 || status >= 500 ? "Google is temporarily unavailable or rate limited. Steady will retry."
      : "Google could not publish an event. Check calendar permissions and try Sync now.");
  }
}
async function tokenRequest(params: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in?: number; scope?: string }> {
  requireValue(googleConfigured(), "Google Calendar authorization is not configured.", 503);
  let response: Response;
  try {
    response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...params,
      }), signal: AbortSignal.timeout(10000),
    });
  } catch { throw new GoogleFailure(503); }
  if (!response.ok) throw new GoogleFailure(response.status, response.status === 400 || response.status === 401);
  const parsed = tokenSchema.safeParse(await response.json());
  if (!parsed.success) throw new GoogleFailure(502);
  return parsed.data;
}
export function authorizationUrl(state: string, redirect: string, challenge: string): string {
  requireValue(googleConfigured(), "Google Calendar authorization is not configured.", 503);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirect, response_type: "code",
    scope: GOOGLE_SCOPES.join(" "), state, access_type: "offline", prompt: "consent",
    code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return url.toString();
}
export async function exchangeCode(owner: string, code: string, verifier: string, redirect: string) {
  const tokens = await tokenRequest({ code, code_verifier: verifier, redirect_uri: redirect, grant_type: "authorization_code" });
  requireValue(GOOGLE_SCOPES.every(scope => tokens.scope?.split(" ").includes(scope)),
    "Calendar permissions were not fully granted. Connect again and allow both requested permissions.");
  requireValue(tokens.refresh_token, "Google did not grant offline access. Reconnect and grant calendar permission.");
  return { refresh: seal(tokens.refresh_token, owner), access: seal(tokens.access_token, owner),
    accessExpires: Date.now() + Math.max(0, (tokens.expires_in ?? 3600) - 60) * 1000 };
}
async function accessToken(owner: string, state: CalendarState): Promise<string> {
  requireValue(state.refresh && !state.needsReauth, "Connect Google Calendar first.", 409);
  if (state.access && (state.accessExpires ?? 0) > Date.now()) return unseal(state.access, owner);
  const tokens = await tokenRequest({ refresh_token: unseal(state.refresh, owner), grant_type: "refresh_token" });
  state.access = seal(tokens.access_token, owner);
  state.accessExpires = Date.now() + Math.max(0, (tokens.expires_in ?? 3600) - 60) * 1000;
  if (tokens.refresh_token) state.refresh = seal(tokens.refresh_token, owner);
  return tokens.access_token;
}
export async function googleCall(owner: string, state: CalendarState, path: string, method = "GET", body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
      method, headers: { authorization: `Bearer ${await accessToken(owner, state)}`, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    if (error instanceof GoogleFailure || error instanceof TrackerError) throw error;
    throw new GoogleFailure(503);
  }
  if (response.status === 401) { state.accessExpires = 0; throw new GoogleFailure(401, true); }
  return response;
}
export async function writableCalendars(owner: string, state: CalendarState): Promise<{ id: string; name: string }[]> {
  const calendars: { id: string; name: string }[] = []; let page: string | undefined;
  do {
    const query = new URLSearchParams({ minAccessRole: "writer", maxResults: "250" });
    if (page) query.set("pageToken", page);
    const response = await googleCall(owner, state, `/users/me/calendarList?${query}`);
    if (!response.ok) throw new GoogleFailure(response.status);
    const parsed = calendarsSchema.safeParse(await response.json());
    if (!parsed.success) throw new GoogleFailure(502);
    const data = parsed.data;
    for (const item of data.items ?? []) if (typeof item.id === "string" && ["owner", "writer"].includes(item.accessRole))
      calendars.push({ id: item.id, name: item.summaryOverride ?? item.summary ?? item.id });
    page = data.nextPageToken;
  } while (page);
  return calendars;
}
export async function revokeGoogle(owner: string, state: CalendarState): Promise<void> {
  if (!state.refresh) return;
  let response: Response;
  try {
    response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST", body: new URLSearchParams({ token: unseal(state.refresh, owner) }), signal: AbortSignal.timeout(10000),
    });
  } catch { throw new GoogleFailure(503); }
  // Invalid token is already revoked. Other failures must not be called success.
  if (!response.ok && response.status !== 400) throw new GoogleFailure(response.status);
}
export type EventTransport = (path: string, method: string, body?: unknown) => Promise<Response>;
export async function publishEvent(call: EventTransport, calendar: string, id: string, body: GoogleEvent, known: boolean): Promise<"saved" | "gone"> {
  const base = `/calendars/${encodeURIComponent(calendar)}/events`;
  if (known) {
    const patch = await call(`${base}/${id}`, "PATCH", body);
    if (patch.status === 404 || patch.status === 410) return "gone";
    if (!patch.ok) throw new GoogleFailure(patch.status);
    return "saved";
  }
  const insert = await call(base, "POST", { id, ...body });
  if (insert.status === 409) {
    const patch = await call(`${base}/${id}`, "PATCH", body);
    if (patch.status === 410) return "gone";
    if (!patch.ok) throw new GoogleFailure(patch.status);
  } else if (!insert.ok) throw new GoogleFailure(insert.status);
  return "saved";
}
