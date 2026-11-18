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
- Permanently delete an account and its Tortes data. Future and planned Google Calendar events are removed; users choose whether completed events are removed or kept.
- Account deletion revokes private iCalendar feeds, but calendar apps may retain cached copies. Unclaimed browser-only history remains separate from the account.

## Workspace

- `artifacts/steady` — React and Vite web app.
- `artifacts/api-server` — API server and application logic.
- `lib/api-spec/openapi.yaml` — API contract.
- `lib/api-client-react` and `lib/api-zod` — generated API client and validators.
- `lib/db` — shared database package.

For compatibility with existing data and integrations, the internal artifact slug, package name, and API prefix remain `steady`; the product and user-facing app name is Tortes.

The API contract is the source of truth for generated types and client hooks. Update the OpenAPI specification first, then regenerate the client and validators.

## Development

This is a pnpm workspace. Install dependencies with:

```sh
pnpm install
```

In Replit, use the configured workflows:

- `artifacts/api-server: API Server`
- `artifacts/steady: web`

To run either service from a terminal, start its workspace command in its own terminal:

```sh
pnpm --filter @workspace/api-server run dev
pnpm --filter @workspace/steady run dev
```

Useful checks and maintenance commands:

```sh
pnpm -w run typecheck
pnpm run build
pnpm --filter @workspace/api-spec run codegen
```

Run a focused API regression suite with:

```sh
pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/calendar.test.ts
pnpm --filter @workspace/scripts exec tsx --test ../artifacts/steady/src/lib/map-link.test.ts
```

Push development database schema changes with:

```sh
pnpm --filter @workspace/db run push
```

## Authentication and calendar setup

Configure credentials through Replit Secrets; never commit secret values.

- Clerk authentication uses `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `VITE_CLERK_PUBLISHABLE_KEY`.
- `SESSION_SECRET` encrypts stored calendar credentials. Keep it stable; changing it requires users to reconnect their calendars.
- Direct Google Calendar publishing uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Configure the Google OAuth consent screen, enable the Google Calendar API, and register each environment's callback URL at `/api/steady/calendar/google/callback`.

Signing in with Google and granting Google Calendar access are separate steps. Calendar publishing is one-way from Tortes. Calendar event titles use `job: label`; descriptions keep before, during, after, and legacy notes in separate sections.

Account deletion removes the sign-in identity, account records, calendar credentials, and private feed token. Future/planned Google Calendar events must be removed first; users can also choose to remove completed event copies. If access has expired and those events cannot be removed, account deletion stops until calendar access is restored. Calendar apps control removal of cached `.ics` copies.

## Keeping this guide current

Update this README in the same change whenever product behavior, setup, workflows, integrations, or validation commands change.
