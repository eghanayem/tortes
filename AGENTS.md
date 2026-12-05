# Instructions for coding agents

## Read first

- Read `README.md` for the product overview, setup, and validation commands.
- Read `replit.md` before changing product behavior, data handling, authentication, calendar sync, or database logic. Its product invariants and architecture decisions are authoritative for this project.
- Read `HANDOFF.md` for current operational status and unfinished work. It is a dated snapshot, not a source of permanent product rules; verify it against the current code and the latest user request.

## Product and data rules

- Tortes is a personal time-tracking and planning application. Do not integrate it with Habits First.
- New users start with no sample jobs or fabricated records. Never invent sessions, accomplishments, rankings, or personal data.
- Preserve the distinctions between recorded sessions, goals, checkbox/count completions, planned events, schedules, and off-clock time.
- Preserve account ownership and the separate development/production identity stores. Never merge users by matching email addresses.
- Treat session notes, location history, calendar event IDs, calendar tokens, and exported records as private. Never put account data, database dumps, credentials, or `.env` values in Git.
- Use the authenticated account-deletion flow for user erasure. Do not bypass its Google Calendar cleanup by deleting account rows directly; if required event deletion fails, the account must remain intact.
- Read the calendar and data invariants in `replit.md` before changing synchronization, deletion, recurrence, or history behavior.

## Code and validation

- This repository is a pnpm workspace. Keep the existing package manager and lockfile conventions.
- `lib/api-spec/openapi.yaml` is the API contract source of truth. Update it before regenerating the API client and validators with `pnpm --filter @workspace/api-spec run codegen`.
- Run `pnpm run typecheck` after code changes. For focused work, use the relevant test commands in `README.md` and `replit.md`.
- The Vite app requires `PORT` and `BASE_PATH`, including for its build. Use the artifact environment in `README.md`; do not assume a bare root `pnpm run build` works outside Replit.
- Development schema changes use `pnpm --filter @workspace/db run push`. Production schema changes use the supported Publish flow; do not add startup-time production migrations.
- Keep `README.md` current whenever product behavior, setup, workflows, integrations, or validation commands change.

## Replit and other hosts

- Replit Agent automatically reads this project's root `replit.md`, according to Replit's documentation. `AGENTS.md` is an open convention supported by some tools, including Codex, but not every LLM automatically reads it.
- Replit supplies artifact routing, workflow environment, PostgreSQL, and managed authentication separately from the source repository. For non-Replit work, check `README.md` and `HANDOFF.md` for the services and environment that must be supplied or replaced.
- Never assume Preview, a published deployment, a database, or a secret is free or safe to delete. Verify current status and preserve any user data before cleanup.

## Git

- Preserve the configured Git author `eghanayem` for commits. Do not create commits attributed to Replit Agent.
- Do not rewrite commits that are already on GitHub unless the user explicitly asks.
- A private GitHub repository is not a secrets store. Commit source and documentation, not tokens, passwords, private exports, or production data.
