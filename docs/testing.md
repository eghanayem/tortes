# Testing Tortes

Use Node.js 24 and pnpm 10. From the root of a clean checkout, run:

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm test
pnpm run typecheck
```

`pnpm test` uses Node's test runner and `tsx` to discover tests in [`tests/`](../tests) and TypeScript tests under the artifacts' `src` directories. [The test preload](../scripts/test-env.mjs) replaces service credentials in the test process with fixtures. The database URL is a placeholder for modules that create a lazy connection pool. The default suite makes no database queries and starts no workers.

## Coverage and where to add tests

| Layer | Coverage | Add a test when |
| --- | --- | --- |
| API domain logic | Job graph and shared rollups, goals, timezones and DST, schedules, planned sessions, places, notes, and work/break routines | A change affects an invariant, a boundary case, or data written by an earlier version. Put the case alongside the affected module. |
| Calendar and account rules | Queue retry behavior with fake transports, stable event mapping and iCalendar output, credential round trips, ownership claims, and private request policy | Changing sync or claim behavior. Assert both the resulting state and which external operation would have occurred. |
| HTTP routes | Real Express requests to an ephemeral loopback port for liveness, anonymous account reads and writes, and malformed private feed tokens | Changing route order, request handling, or a response status, body, or header. |
| Local web setup | Real Vite requests to a loopback upstream to check API proxy forwarding | Changing Vite's API proxy or local routing configuration. |
| Web helpers | Safe return paths and sharing map links | Changing navigation state or browser-facing serialization. |
| Chromium | Compiled CSS for animation, reduced motion, and readable active or loading states | Changing UI animation or motion preferences. |

Use explicit timestamps and IANA timezones in domain fixtures. Include existing records when testing migrations, edits, or repeat processing. Keep personal data and live service credentials out of fixtures.

Run a single file with the same preload:

```sh
pnpm --filter @workspace/scripts exec node --import ./test-env.mjs --import tsx --test ../artifacts/api-server/src/lib/calendar.test.ts
pnpm --filter @workspace/scripts exec node --import ./test-env.mjs --import tsx --test ../artifacts/steady/src/lib/map-link.test.ts
```

## Builds and Chromium

GitHub Actions runs the locked install, ESLint, test suite, type checks, and API and web builds on Linux and Windows for pushes to `main` and pull requests. The web build needs `PORT` and `BASE_PATH` even when nobody is serving it. A build for browser use also needs `VITE_CLERK_PUBLISHABLE_KEY`.

**Bash**

```bash
pnpm --filter @workspace/api-server run build
PORT=22479 BASE_PATH=/ pnpm --filter @workspace/steady run build
```

**PowerShell**

```powershell
pnpm --filter @workspace/api-server run build
$env:PORT = '22479'
$env:BASE_PATH = '/'
pnpm --filter @workspace/steady run build
```

Install Chromium or a compatible Chrome binary on the machine where you run the browser check. Set `CHROMIUM_PATH` to its full executable path if `chromium` isn't on your PATH. After the web build, run the check from the repository root.

```sh
node --test artifacts/steady/scripts/motion-browser.test.mjs
```

## Signed-in smoke test

Use the [local setup](local-development.md) with a dedicated development database and two test identities. The steps below check real browser cookies, Clerk, and PostgreSQL behavior beyond the offline suite.

1. Open `/api/healthz` on the web origin and check for `{"status":"ok"}`. Visit `/today` while signed out and confirm the sign-in flow returns you to Today.
2. Create a job, log a session with a label and notes, and reload Sessions. Confirm its duration and notes persist. Open Today in two tabs. Start one timer and confirm both tabs converge on that timer after refreshing. Stop it and confirm the session appears once.
3. Sign out and sign in as the second user. Confirm their jobs and sessions are separate. Return to the first account and check its records still exist.
4. Create a past plan, review it, and confirm it once. Check that the calendar and session history show one actual session. Turn on a near-term repeat with review and check it enters review after its end.
5. If Google Calendar is configured, connect a dedicated test calendar, publish a session, edit its label, and sync again. Check the existing event updates. For feed changes, use a disposable private feed, check its export, revoke it, and verify the old URL returns 404.

Use a disposable identity, calendar, and feed when testing account deletion. Confirm the expected events are removed and access ends. The offline HTTP tests exercise anonymous responses. Provider consent, signed-in account isolation, and PostgreSQL locking need the live setup or a dedicated integration environment.
