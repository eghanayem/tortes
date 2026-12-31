# Tortes — Time, thoughtfully tracked

[![Checks](https://github.com/eghanayem/tortes/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/eghanayem/tortes/actions/workflows/checks.yml)

Tortes helps people plan and understand how they spend their time. Jobs can be organized into nested hierarchies, tracked as timed sessions or habit/count completions, and measured against flexible goals. Planned work stays separate from completed work until it is confirmed. The name is pronounced like “tortoise” and refers to “the tortoise and the hare,” whose message is that slow and steady wins the race.

[Run locally](#run-locally) · [Demo walkthrough](#demo-walkthrough) · [Tests and results](#tests-and-quality-checks) · [Architecture and implementation](docs/architecture.md)

Tortes is a personal project. Bug reports and suggestions are welcome. Outside code changes are by invitation only. See [contribution guidelines](CONTRIBUTING.md) and [security reporting](SECURITY.md).

## What the app does

- Create jobs and nested sub-jobs, describe their purpose, and organize shared time across parents.
- Track timed sessions, checkbox habits, and counted completions.
- Routines can sequence timed work and separate break blocks; Today shows break controls only while a break is running.
- Start from Today with a job and optional label; session goals, places, and before notes stay in expandable details.
- Set flexible goals and review progress over time.
- Respect the device's reduced-motion preference by removing decorative movement while keeping active and loading states clear.
- Search for an optional location by name or address using Photon and OpenStreetMap. Search text is sent to Photon; coordinates stay behind the scenes for map pins.
- Set an optional job location, override it for planned or scheduled work, and add location details only with a named place.
- Plan one-off events or repeating schedules. Past planned events can be reviewed, corrected, saved as actual sessions, deferred, or deleted.
- View sessions and plans in the in-app calendar and map. The map groups items at matching coordinates and shows completed sessions, pending plans, and repeating occurrences up to 366 days ahead (capped at 5,000 projected occurrences). Select a place from the map or its keyboard-accessible place list. Switch between OpenStreetMap street tiles and Esri satellite imagery without changing the map view. Map links preserve the current center, zoom, filters, and selected place; missing or filtered-out places safely open without a selection. Signed-out recipients return to their shared map after signing in.
- On phones, Today, Sessions, Jobs, and Calendar are in primary navigation; remaining sections are under More, with the active timer and profile menu still available.
- Open the profile menu to manage your profile photo, personal details, email address, and password, or jump to Tortes app settings. The sidebar navigation scrolls independently when space is tight.
- Connect a user's own Google Calendar or use an iCalendar (`.ics`) snapshot or private subscription feed. Calendar events include saved locations and non-empty location details. External edits never change Tortes records; Tortes restores edits to its managed event fields and preserves calendar-only locations only when Tortes has no location. Empty note phases are omitted and multiple notes in a phase are numbered.
- Planned events can be published before they happen, with a separate calendar-publication setting for each event or scheduled occurrence.
- Permanently delete an account and its Tortes data. Future, planned, and unfinished Google Calendar events are removed; users choose whether completed and past event copies are removed too.
- Account deletion revokes private iCalendar feeds, but calendar apps may retain cached copies or imported `.ics` snapshots. Unclaimed browser-only history remains separate from the account.

## Workspace

- `artifacts/steady` — React and Vite web app.
- `artifacts/api-server` — API server and application logic.
- `lib/api-spec/openapi.yaml` — API contract.
- `lib/api-client-react` and `lib/api-zod` — generated API client and validators.
- `lib/db` — shared database package.

For compatibility with existing data and integrations, the internal artifact slug, package name, and API prefix remain `steady`; the product and user-facing app name is Tortes.

The API contract is the source of truth for generated types and client hooks. Update the OpenAPI specification first, then regenerate the client and validators.

## Run locally

Use Git, Node.js 24, pnpm 10, PostgreSQL 16, and a Clerk development instance. The lockfile supports native build dependencies on Windows x64 and glibc-based Linux x64. On other platforms, use an x64 Linux container or VM.

### 1. Install dependencies and start PostgreSQL

Run these commands in PowerShell or Bash. If you already have a checkout, start from its root.

```sh
git clone https://github.com/eghanayem/tortes.git
cd tortes
pnpm install --frozen-lockfile
```

Start Docker for the example below, or use your own PostgreSQL 16 service with an empty development database.

```sh
docker run -d --name tortes-postgres -e POSTGRES_USER=tortes -e POSTGRES_PASSWORD=tortes_local_only -e POSTGRES_DB=tortes -p 127.0.0.1:5432:5432 -v tortes-postgres-data:/var/lib/postgresql/data postgres:16
docker exec tortes-postgres pg_isready -U tortes -d tortes
```

Wait for `accepting connections`. On later runs, use `docker start tortes-postgres`. The named volume keeps your local records across restarts.

### 2. Get Clerk development keys and start the API

In the [Clerk Dashboard](https://dashboard.clerk.com/), create a **Consumer** application and enable email sign-in. Open **API Keys** for the **Development** instance and copy the publishable key beginning `pk_test_` and the matching secret key beginning `sk_test_`. If Clerk shows a framework-specific snippet, use the key values after the equals sign. Keep the secret in the API terminal. [Clerk development keys](https://clerk.com/docs/guides/development/clerk-environment-variables)

Replace both key placeholders and set a different `DATABASE_URL` if you supplied your own database. Run the schema command on your development database at first setup and after schema changes.

**PowerShell**

```powershell
$env:DATABASE_URL = 'postgresql://tortes:tortes_local_only@127.0.0.1:5432/tortes'
$env:CLERK_PUBLISHABLE_KEY = 'pk_test_REPLACE_ME'
$env:CLERK_SECRET_KEY = 'sk_test_REPLACE_ME'
$env:APP_ORIGIN = 'http://localhost:22479'
$env:HOST = '127.0.0.1'
$env:PORT = '8080'
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run dev
```

**Bash**

```bash
export DATABASE_URL='postgresql://tortes:tortes_local_only@127.0.0.1:5432/tortes'
export CLERK_PUBLISHABLE_KEY='pk_test_REPLACE_ME'
export CLERK_SECRET_KEY='sk_test_REPLACE_ME'
export APP_ORIGIN=http://localhost:22479 HOST=127.0.0.1 PORT=8080
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run dev
```

### 3. Start the web app and verify sign-in

In a second terminal, set the same Clerk publishable key and leave the API running. Vite forwards `/api` calls from the browser origin to port 8080.

**PowerShell**

```powershell
$env:VITE_CLERK_PUBLISHABLE_KEY = 'pk_test_REPLACE_ME'
$env:PORT = '22479'
$env:BASE_PATH = '/'
$env:API_PROXY_TARGET = 'http://127.0.0.1:8080'
pnpm --filter @workspace/steady run dev --host localhost
```

**Bash**

```bash
export VITE_CLERK_PUBLISHABLE_KEY='pk_test_REPLACE_ME'
export PORT=22479 BASE_PATH=/ API_PROXY_TARGET=http://127.0.0.1:8080
pnpm --filter @workspace/steady run dev --host localhost
```

Open [the health endpoint](http://localhost:22479/api/healthz) and check for `{"status":"ok"}`. Open [Tortes](http://localhost:22479), create a test account, add a job, and clock in and out. Reload **Sessions** to confirm the entry persists. See [local development](docs/local-development.md) for troubleshooting and hosting.

### Local typography

Tortes uses a light workspace with ink text, blue accents, and tabular timers. A fresh checkout uses system fonts. To preview the reference typography with a local copy of the Grok marketing site, run the following from the repository root and restart Vite. Replace the example path with the folder that contains `site`.

```powershell
node artifacts/steady/scripts/reference-fonts.mjs "C:\Design\Grok"
```

The importer copies only X VF and Geist Mono to an ignored directory. Vite loads them during development. Production builds use the system stack. See [UI design notes](docs/ui-design.md) for the source mapping and review checklist.

## Demo walkthrough

Use a disposable development account with both services running. These steps create only the records you enter.

1. In **Jobs**, create `Algorithms practice`. In **Today**, choose that job, enter `Graph traversal` as the label, and clock in. The timer appears in navigation.
2. Add a during note, clock out, and open **Sessions**. The row shows the job, label, and elapsed duration. Reload to confirm it persists.
3. In **Calendar**, add a one-time plan for the job. The plan appears alongside recorded sessions with a distinct status. Confirm a past plan in the review queue to turn it into a session.
4. For the Map demo, add a place to the session or plan, open **Map**, and select the place from the list. Filter by activity type and check how the place details change.

Check the local HTTP routes with these commands. In Windows PowerShell, use `curl.exe` in place of `curl`.

```console
$ curl -sS http://localhost:22479/api/healthz
{"status":"ok"}
$ curl -sS http://localhost:22479/api/steady/state
{"error":"Sign in to access your private records."}
```

The health request returns HTTP 200. The signed-out request for account data returns HTTP 401. The [architecture guide](docs/architecture.md#feature-implementation-map) links to the source and tests behind this walkthrough.

## Tests and quality checks

Run these commands from the repository root. They use local test fixtures and require no Clerk, PostgreSQL, or Google Calendar credentials.

```sh
pnpm run lint
pnpm test
pnpm run typecheck
```

| Test file | What it verifies |
| --- | --- |
| [Local development proxy](tests/local-dev-proxy.test.mjs) | Vite forwards the API path and browser host to a local upstream. |
| [API HTTP routes](artifacts/api-server/src/app.test.ts) | HTTP health, signed-out account routes, and private feed token validation. |
| [Calendar sync](artifacts/api-server/src/lib/calendar.test.ts) | Delivery retries, repair of external edits, and iCalendar output. |
| [Goal entries](artifacts/api-server/src/lib/goal-entries.test.ts) | Goal entry boundaries, session links, and streaks. |
| [Map links](artifacts/steady/src/lib/map-link.test.ts) | Copying the current Map URL and reporting clipboard failures. |
| [Browser motion](artifacts/steady/scripts/motion-browser.test.mjs) | Compiled UI motion under normal and reduced-motion preferences. Run separately with Chromium. |

[ESLint](eslint.config.mjs) checks handwritten JavaScript and TypeScript. Shared TypeScript settings are in [tsconfig.base.json](tsconfig.base.json), with workspace references in [tsconfig.json](tsconfig.json). The [Checks workflow](.github/workflows/checks.yml) runs lint, tests, type checks, and builds on Linux and Windows. See [testing](docs/testing.md) for focused commands and the signed-in smoke test.

The latest results are in [GitHub Actions](https://github.com/eghanayem/tortes/actions/workflows/checks.yml?query=branch%3Amain). For a passing run of the 150-test suite, see the test steps in the [Linux and Windows job logs](https://github.com/eghanayem/tortes/actions/runs/50958745901).

## Authentication and calendar setup

Google Calendar publishing is optional. Configure credentials in the API terminal for local development or in your host's secret manager. Never commit secret values.

- Clerk authentication uses `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `VITE_CLERK_PUBLISHABLE_KEY`.
- `SESSION_SECRET` encrypts stored calendar credentials. Keep it stable; changing it requires users to reconnect their calendars.
- Direct Google Calendar publishing uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Configure the OAuth consent screen, enable the Google Calendar API, and create a **Web application** OAuth client. Register `http://localhost:22479/api/steady/calendar/google/callback` locally and the equivalent HTTPS URL for each hosted environment. Restart the API and connect from Settings.

Signing in to Tortes and granting Google Calendar access are separate steps. The calendar connection asks Google to select an account and grant consent. Calendar publishing is one-way from Tortes. Calendar event titles use `job: label`; descriptions keep before, during, after, and legacy notes in separate sections.

Account deletion removes the sign-in identity, account records, calendar credentials, and private feed token. Future, planned, and unfinished Google Calendar events are removed first; users can also choose to remove completed and past event copies. If access has expired and required events cannot be removed, account deletion stops until calendar access is restored. Tortes connects directly only to Google Calendar; other calendar apps control removal of cached feed data and imported `.ics` copies.

## Keeping this guide current

Update this README in the same change whenever product behavior, setup, workflows, integrations, or validation commands change.

## Working with coding agents

- [`AGENTS.md`](AGENTS.md) contains stable repository-wide guidance for tools that recognize the `AGENTS.md` convention.
- [Product and data invariants](docs/product-invariants.md) document the rules behind tracking, goals, map views, and calendar sync.
