# Tortes architecture

Tortes records time, plans future work, and evaluates goals against the user's own history. The repository retains `steady` as its internal web slug and API prefix for compatibility.

```mermaid
flowchart LR
    browser["React UI · Wouter · TanStack Query"]
    clerk["Clerk identity and sessions"]
    edge["Same-origin edge or Vite proxy"]
    api["Express API · /api/steady"]
    tracker["tracker_workspaces"]
    state["calendar_accounts"]
    google["Google Calendar"]
    browser <-->|Sign-in| clerk
    browser -->|Session cookie| edge --> api
    api -->|Verify session| clerk
    api <-->|Records and schedule cursor| tracker
    api <-->|Grants, mappings, delivery queue| state
    api <-->|Scoped Calendar OAuth and event updates| google
```

## Request path and ownership

The [React app](../artifacts/steady/src/App.tsx) handles routes and Clerk's browser session. When the signed-in user changes, the app clears shared query state and remounts account-private UI. The generated [React client](../lib/api-client-react) sends requests to the same origin. Replit supplies the edge routing. A local Vite proxy or hosting reverse proxy provides the equivalent outside Replit.

[Express](../artifacts/api-server/src/app.ts) installs Clerk middleware and mounts the API at `/api`. [The route guard](../artifacts/api-server/src/routes/index.ts) requires a verified user, checks private request origins, and sets no-store response headers. The API derives the workspace ID from the Clerk user ID. The health endpoint is public. The iCalendar feed validates its own bearer token.

[OpenAPI](../lib/api-spec/openapi.yaml) describes the public request and response shapes. Edit the specification first and run `pnpm --filter @workspace/api-spec run codegen` to regenerate the React client and server-side Zod schemas. Review both generated diffs when changing a contract.

## Records and transactions

| Store | Contents and write guarantees |
| --- | --- |
| [`tracker_workspaces`](../lib/db/src/schema/tracker.ts) | One JSONB document per workspace for jobs, sessions, notes, plans, schedules, goal history, and preferences. The API loads, upgrades, and updates it inside a transaction with a row lock. Competing timer writes serialize across tabs. |
| [`calendar_accounts`](../lib/db/src/schema/calendars.ts) | Per-owner calendar connection, encrypted credentials, event mappings, delivery state, and a private feed token hash. The calendar row lock coordinates delivery independently of timer writes. |

The workspace document keeps related edits atomic and allows the model to evolve through in-place upgrades. Reporting reads the document and computes rollups in application code. This fits one user's workspace at a time and limits SQL-level analysis across accounts. Legacy browser-only history requires an explicit one-time claim. The claim locks both workspaces, verifies the source snapshot and the destination's eligibility, and moves the document in one transaction.

Jobs form a directed acyclic graph. One session may roll up to several parents; it counts once per ancestor even when paths converge. Recorded sessions store ancestor edges and classification so later reorganizations preserve history. Sessions, future plans, timed breaks, untimed completions, and goal targets have separate meanings and contribute to reports according to the relevant goal or time metric.

## Time, plans, and worker behavior

Calendar recurrences keep the local schedule anchor across DST and month ends. Minute and hour intervals measure elapsed time. Sessions retain their original timestamps when reports group them into local days or weeks. Historical goals use period definitions and revisions that were in effect for the reported period.

The [schedule worker](../artifacts/api-server/src/lib/scheduled-sessions.ts) runs about every 30 seconds. Due entries can also materialize when an account accesses its workspace. An occurrence advances the schedule cursor with the record write. Catch-up after downtime processes finished occurrences in bounded batches. Reviewable plans become actual sessions through confirmation. Schedules with automatic saving can create a session when the occurrence finishes.

## Calendar delivery

Google Calendar uses separate, per-user OAuth consent. Calendar grants, mappings, and a durable queue let the [worker](../artifacts/api-server/src/lib/calendar-worker.ts) retry delivery, repair mapped event fields, and update an existing external event when a plan is confirmed. Tortes owns the record that drives the outbound event. Event mapping follows the record or occurrence identity so shared rollups do not produce duplicate events.

The private iCalendar feed renders the current eligible records. Its token can be rotated or revoked, and exported snapshots remain with their recipients. Account deletion attempts the required mapped Google event cleanup before removing the account and its local records. Treat session notes, location history, calendar credentials, and private feeds as user data.

See [product and data invariants](../replit.md) for the detailed behavior contract, [local development](local-development.md) for environment and routing, and [testing](testing.md) for validation commands.
