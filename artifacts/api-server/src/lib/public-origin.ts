import type { IncomingHttpHeaders } from "node:http";
import { requireValue } from "./tracker-records";

export function parseAppOrigin(value: string): string {
  const url = URL.parse(value);
  if (!url || !["https:", "http:"].includes(url.protocol) || value !== url.origin) {
    throw new Error("APP_ORIGIN must be an HTTP or HTTPS origin with no path or trailing slash.");
  }
  return url.origin;
}

const appOrigin = process.env.APP_ORIGIN === undefined
  ? undefined
  : parseAppOrigin(process.env.APP_ORIGIN);

export function publicOrigin(req: { headers: IncomingHttpHeaders }): string {
  if (appOrigin) return appOrigin;

  // When APP_ORIGIN is unset, a trusted HTTPS proxy supplies the public host.
  const forwarded = req.headers["x-forwarded-host"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const host = raw?.split(",")[0]?.trim() || req.headers.host?.trim();
  requireValue(host && /^[a-z0-9.-]+(?::[0-9]+)?$/i.test(host), "Invalid application host.");
  return `https://${host}`;
}
