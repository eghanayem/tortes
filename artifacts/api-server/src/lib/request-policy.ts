export function privateRequestAllowed(input: {
  origin?: string; expectedOrigin: string; site?: string; method: string; path: string;
}): boolean {
  if (input.origin && input.origin !== input.expectedOrigin) return false;
  if (input.site !== "cross-site") return true;
  // Google returns by top-level GET. Session-bound OAuth state still has to
  // pass in the callback; this is not a general cross-origin API exception.
  return input.method === "GET" && input.path === "/calendar/google/callback";
}
