# Tortes — Time, thoughtfully tracked

Tortes helps people plan and understand how they spend their time. Jobs can be organized into nested hierarchies, tracked as timed sessions or habit/count completions, and measured against flexible goals. Planned work stays separate from completed work until it is confirmed. The name is pronounced like “tortoise” and refers to “the tortoise and the hare,” whose message is that slow and steady wins the race.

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

## Development

Use Node.js 24 and pnpm 10. Install the locked dependencies from the repository root.

```sh
pnpm install --frozen-lockfile
```

For local development, follow the [setup guide](docs/local-development.md) to provision PostgreSQL, configure a Clerk development instance, and run the API and frontend. Google Calendar is optional.

In Replit, use the configured workflows.

- `artifacts/api-server: API Server`
- `artifacts/steady: web`
- `artifacts/mockup-sandbox: Component Preview Server` for component previews.

Run the automated tests and type checks from the root. These checks use synthetic fixtures and require no service credentials.

```sh
pnpm test
pnpm run typecheck
```

- [Testing](docs/testing.md) covers focused tests, Chromium, artifact builds, CI, and the signed-in smoke test.
- [Architecture](docs/architecture.md) explains request routing, identity, database transactions, and calendar delivery.

## Authentication and calendar setup

Configure credentials through Replit Secrets in Replit, or through the secret manager of your chosen host. Never commit secret values.

- Clerk authentication uses `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `VITE_CLERK_PUBLISHABLE_KEY`.
- `SESSION_SECRET` encrypts stored calendar credentials. Keep it stable; changing it requires users to reconnect their calendars.
- Direct Google Calendar publishing uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Configure the Google OAuth consent screen, enable the Google Calendar API, and register each environment's callback URL at `/api/steady/calendar/google/callback`.
- Outside Replit, use your own PostgreSQL database and Clerk instance. The [setup guide](docs/local-development.md) lists the required values and shows how to configure the public origin, local proxy, and optional Google callback.

Signing in to Tortes and granting Google Calendar access are separate steps. The calendar connection asks Google to select an account and grant consent. Calendar publishing is one-way from Tortes. Calendar event titles use `job: label`; descriptions keep before, during, after, and legacy notes in separate sections.

Account deletion removes the sign-in identity, account records, calendar credentials, and private feed token. Future, planned, and unfinished Google Calendar events are removed first; users can also choose to remove completed and past event copies. If access has expired and required events cannot be removed, account deletion stops until calendar access is restored. Tortes connects directly only to Google Calendar; other calendar apps control removal of cached feed data and imported `.ics` copies.

## Keeping this guide current

Update this README in the same change whenever product behavior, setup, workflows, integrations, or validation commands change.

## Working with coding agents

- [`AGENTS.md`](AGENTS.md) contains stable repository-wide guidance for tools that recognize the `AGENTS.md` convention.
- [`replit.md`](replit.md) contains this project's detailed Replit and product rules. Replit's documentation says Replit Agent automatically reads the root `replit.md`; do not assume it automatically reads `AGENTS.md`.
- [`HANDOFF.md`](HANDOFF.md) is a dated snapshot of current work and operational status. It changes more often than the stable instructions and may become stale; verify it against the code and the latest user request.
- `AGENTS.md` is supported by tools such as OpenAI Codex, but no single Markdown filename is automatically read by every LLM. When using another tool, explicitly ask it to read `AGENTS.md`, `README.md`, `replit.md`, and `HANDOFF.md`.

References: [Replit project instructions](https://docs.replit.com/features/project-setup/replit-dot-md), [AGENTS.md format](https://agents.md/), and [OpenAI Codex AGENTS.md guidance](https://developers.openai.com/codex/guides/agents-md/).
