# Steady

A personal clock-in, workload planning, and daily habit-consistency application.

## Product principles

- This is an independent application. Do not integrate with Habits First.
- Sessions are actual recorded time; budgets are flexible planning references; habits are recurring goals. Never add them together as separate amounts of work.
- Time is information for planning, not a score of personal worth. No penalties for breaks, missed targets, over-budget work, or timer corrections.
- Tracking must work without a habit. Thinking, planning, and being stuck may count; do not infer effort from clicks, keyboard activity, or visible output.
- Breaks do not count; obligations are recorded separately from focused work.
- Prioritize reliable records, timer, history, and configurable weekly budgets over charts or gamification.
- Grades, Canvas/PrairieLearn integrations, automatic tracking, real device blocking, and Screen Time access are out of scope.
- Habit completion is a lasting historical achievement. Any future access/unlock feature must have separate state and must never spend or erase habit history.

## Run & operate

- Web workflow: `artifacts/steady: web`
- API workflow: `artifacts/api-server: API Server`
- `pnpm run typecheck` — full workspace type check
- `pnpm --filter @workspace/api-spec run codegen` — regenerate the API client and validators
- `pnpm --filter @workspace/db run push` — development schema changes
- Production schema changes use the Publish flow, not startup-time migrations.

## Structure

- `artifacts/steady` — React/Vite frontend
- `artifacts/api-server/src/routes/tracker.ts` — validated API routes
- `artifacts/api-server/src/lib/tracker-*.ts` — records, time boundaries, and reporting
- `lib/api-spec/openapi.yaml` — API contract; regenerate after changes
- `lib/db/src/schema/tracker.ts` — persistent PostgreSQL workspace records

## Architecture decisions

- First prototype has no accounts. Each browser has an opaque HttpOnly, Secure, partitioned workspace cookie; the database stores its hash, not the cookie. Clearing browser data loses access to that workspace. Cross-device synchronization requires a future account-linking flow.
- Personal records are a single atomic JSONB workspace document. Row locks serialize all timer changes, preserving the one-active-session invariant across tabs. This favors prototype correctness over analytical SQL convenience.
- Sessions retain their recorded group and focused/obligation classification so later activity reorganization does not silently rewrite past work. Reassigning a corrected session to another activity intentionally adopts that activity's classification.
- Daily achievements are materialized and deterministically recomputed from sessions and the habit's fixed duration goal; one record per habit and calendar date. Correcting or deleting sessions may change completion and reached-at time, but a second session never creates a duplicate achievement.
- Calendar calculations use the browser's IANA timezone and local midnight/week boundaries, including daylight-saving transitions. Original sessions are preserved across reporting boundaries.
- Completed-week averages exclude the current partial week. Zero-work weeks are included only within an activity's tracked active periods; archived gaps are excluded. Optional allocations never become actual work.
