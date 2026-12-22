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

The [React app](../artifacts/steady/src/App.tsx) handles routes and Clerk's browser session. When the signed-in user changes, the app clears shared query state and remounts account-private UI. The generated [React client](../lib/api-client-react) sends requests to the same origin. Vite proxies `/api` during development. A reverse proxy routes `/api` to Express and serves the web build at the same origin in production.

[Express](../artifacts/api-server/src/app.ts) installs Clerk middleware and mounts the API at `/api`. [The route guard](../artifacts/api-server/src/routes/index.ts) requires a verified user, checks private request origins, and sets no-store response headers. The API derives the workspace ID from the Clerk user ID. The health endpoint is public. The iCalendar feed validates its own bearer token.

[OpenAPI](../lib/api-spec/openapi.yaml) describes the public request and response shapes. Edit the specification first and run `pnpm --filter @workspace/api-spec run codegen` to regenerate the React client and server-side Zod schemas. Review both generated diffs when changing a contract.

## Records and transactions

| Store | Contents and write guarantees |
| --- | --- |
| [`tracker_workspaces`](../lib/db/src/schema/tracker.ts) | One JSONB document per workspace for jobs, sessions, notes, plans, schedules, goal history, and preferences. The API loads, upgrades, and updates it inside a transaction with a row lock. Competing timer writes serialize across tabs. |
| [`calendar_accounts`](../lib/db/src/schema/calendars.ts) | Per-owner calendar connection, encrypted credentials, event mappings, delivery state, and a private feed token hash. The calendar row lock coordinates delivery independently of timer writes. |

The workspace document keeps related edits atomic and allows the model to evolve through in-place upgrades. Reporting reads the document and computes rollups in application code. This fits one user's workspace at a time and limits SQL-level analysis across accounts. Legacy browser-only history requires an explicit one-time claim. The claim locks both workspaces, verifies the source snapshot and the destination's eligibility, and moves the document in one transaction.

Jobs form a directed acyclic graph. One session may roll up to several parents; it counts once per ancestor even when paths converge. Recorded sessions store ancestor edges and classification so later reorganizations preserve history. Sessions, future plans, timed breaks, untimed completions, and goal targets have separate meanings and contribute to reports according to the relevant goal or time metric.

### Timer transaction

```mermaid
sequenceDiagram
    participant UI as Today
    participant API as Express routes
    participant DB as PostgreSQL workspace
    UI->>API: Start or stop timer
    API->>API: Verify Clerk session and origin, parse request
    API->>DB: Begin transaction and lock the account row
    DB-->>API: Current workspace records
    alt Active timer conflicts or expected session ID is stale
        API->>DB: Roll back transaction
        API-->>UI: 409 with a conflict message
    else Timer change is valid
        API->>API: Apply timer change and materialize due records
        API->>DB: Persist records and commit
        API-->>UI: Success
        UI->>API: Refresh tracker state
        API-->>UI: Current state and reports
    end
```

The second of two simultaneous clock-ins sees the committed active session under the row lock. Clock-out also checks the ID the browser expects, so a stale tab cannot stop a different timer. The mutation returns after persistence, and the client invalidates the tracker query on success. [Timer routes and workspace transaction](../artifacts/api-server/src/routes/tracker.ts), [client mutations](../artifacts/steady/src/lib/steady.ts)

## Time, plans, and worker behavior

Calendar recurrences keep the local schedule anchor across DST and month ends. Minute and hour intervals measure elapsed time. Sessions retain their original timestamps when reports group them into local days or weeks. Historical goals use period definitions and revisions that were in effect for the reported period.

The [schedule worker](../artifacts/api-server/src/lib/scheduled-sessions.ts) runs about every 30 seconds. Due entries can also materialize when an account accesses its workspace. An occurrence advances the schedule cursor with the record write. Catch-up after downtime processes finished occurrences in bounded batches. Reviewable plans become actual sessions through confirmation. Schedules with automatic saving can create a session when the occurrence finishes.

## Calendar delivery

Google Calendar uses separate, per-user OAuth consent. Calendar grants, mappings, and a durable queue let the [worker](../artifacts/api-server/src/lib/calendar-worker.ts) retry delivery, repair mapped event fields, and update an existing external event when a plan is confirmed. Tortes owns the record that drives the outbound event. Event mapping follows the record or occurrence identity so shared rollups do not produce duplicate events.

```mermaid
flowchart TD
    records["Account tracker snapshot"] --> queue["Durable per-account queue"]
    sync["Automatic sync or explicit Sync now"] --> queue
    external["Changed mapped Google event"] --> compare["Compare against Tortes record"]
    records --> compare
    compare -->|Repair needed| queue
    queue --> worker["Deliver due work under calendar row lock"]
    worker -->|Saved| mapping["Record event mapping and sync status"]
    worker -->|Temporary failure| retry["Persist retry time and error state"]
    retry --> queue
    worker -->|Authorization failure| paused["Pause until the account reconnects"]
```

The worker reads the tracker snapshot before acquiring the calendar row lock. The calendar lock covers reconciliation and a bounded batch of deliveries, so Google network calls do not hold the timer row lock. Stable provider event IDs and stored mappings let a retry update the same event. [Calendar transaction](../artifacts/api-server/src/lib/calendar-store.ts), [delivery and repair](../artifacts/api-server/src/lib/calendar-worker.ts), [event mapping](../artifacts/api-server/src/lib/calendar-model.ts)

The private iCalendar feed renders the current eligible records. Its token can be rotated or revoked, and exported snapshots remain with their recipients. Account deletion attempts the required mapped Google event cleanup before removing the account and its local records. Treat session notes, location history, calendar credentials, and private feeds as user data.

## Feature implementation map

| Feature | Browser entry point | Server behavior and tests |
| --- | --- | --- |
| Clock in, edit notes, and review history | [Today](../artifacts/steady/src/pages/today.tsx), [Sessions](../artifacts/steady/src/pages/sessions.tsx) | [Tracker routes](../artifacts/api-server/src/routes/tracker.ts) write timed records under the workspace lock. [Notes tests](../artifacts/api-server/src/lib/session-notes.test.ts) cover note phases and stale revisions. |
| Job hierarchy and goals | [Job details](../artifacts/steady/src/pages/job-detail.tsx) | [Jobs report](../artifacts/api-server/src/lib/jobs-report.ts) rolls up recorded time and evaluates eligible periods. [Goal-entry tests](../artifacts/api-server/src/lib/goal-entries.test.ts) cover untimed completions, session links, and streaks. |
| Plans, repeating work, and review | [Calendar](../artifacts/steady/src/pages/calendar.tsx), [Schedules](../artifacts/steady/src/pages/schedules.tsx) | [Plan materialization](../artifacts/api-server/src/lib/planned-sessions.ts) and [schedule processing](../artifacts/api-server/src/lib/scheduled-sessions.ts) handle due occurrences and preserve review state. [Planned-session tests](../artifacts/api-server/src/lib/planned-sessions.test.ts) cover skipped, reviewed, and confirmed occurrences. |
| Places and map sharing | [Map](../artifacts/steady/src/pages/map.tsx), [place picker](../artifacts/steady/src/components/steady/place-editor.tsx) | [Map view](../artifacts/api-server/src/lib/map-view.ts) filters located records and bounds recurring projections. [Map tests](../artifacts/api-server/src/lib/map-view.test.ts) and [share-link tests](../artifacts/steady/src/lib/map-link.test.ts) cover results and copying the current URL. |
| Calendar connections and private feeds | [Calendar settings](../artifacts/steady/src/components/steady/calendar-panel.tsx) | [Calendar routes](../artifacts/api-server/src/routes/calendars.ts) handle consent, feed access, and sync settings. [Calendar tests](../artifacts/api-server/src/lib/calendar.test.ts) cover delivery retries, repairs, and iCalendar output. |

See [product and data invariants](product-invariants.md) for the detailed behavior contract, [local development](local-development.md) for environment and routing, and [testing](testing.md) for validation commands.
