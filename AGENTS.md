# Instructions for coding agents

## Read first

- Read `README.md` for the product overview, setup, and validation commands.
- Read `docs/product-invariants.md` before changing product behavior, data handling, authentication, calendar sync, or database logic. Its product invariants and architecture decisions are authoritative for this project.
- Read `docs/architecture.md` for implementation paths and `docs/local-development.md` for deployment setup.

## Product and data rules

- Tortes is a personal time-tracking and planning application. Do not integrate it with Habits First.
- New users start with no sample jobs or fabricated records. Never invent sessions, accomplishments, rankings, or personal data.
- Preserve the distinctions between recorded sessions, goals, checkbox/count completions, planned events, schedules, and off-clock time.
- Preserve account ownership and the separate development/production identity stores. Never merge users by matching email addresses.
- Treat session notes, location history, calendar event IDs, calendar tokens, and exported records as private. Never put account data, database dumps, credentials, or `.env` values in Git.
- Use the authenticated account-deletion flow for user erasure. Do not bypass its Google Calendar cleanup by deleting account rows directly; if required event deletion fails, the account must remain intact.
- Read the calendar and data invariants in `docs/product-invariants.md` before changing synchronization, deletion, recurrence, or history behavior.

## Code and validation

- This repository is a pnpm workspace. Keep the existing package manager and lockfile conventions.
- `lib/api-spec/openapi.yaml` is the API contract source of truth. Update it before regenerating the API client and validators with `pnpm --filter @workspace/api-spec run codegen`.
- Run `pnpm run typecheck` after code changes. For focused work, use the relevant commands in `docs/testing.md`.
- The Vite app requires `PORT` and `BASE_PATH`, including for its build. Use the artifact build commands in `docs/testing.md`.
- Development schema changes use `pnpm --filter @workspace/db run push`. Apply reviewed production schema changes separately before deployment. Keep migrations out of application startup.
- Keep `README.md` current whenever product behavior, setup, workflows, integrations, or validation commands change.

## Git

- Preserve the configured Git author `eghanayem` for commits.
- Do not rewrite commits that are already on GitHub unless the user explicitly asks.
- A private GitHub repository is not a secrets store. Commit source and documentation, not tokens, passwords, private exports, or production data.
