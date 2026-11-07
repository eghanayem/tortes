# Steady

A personal clock-in application organized into jobs and nested sub-jobs, with flexible goals and consistency insights.

## Product principles

- This is an independent application. Do not integrate with Habits First.
- New users start with no jobs, activities, habits, or other preset records. Never add examples as real user data.
- Jobs may have arbitrary-depth sub-jobs. Parent goals use focused time recorded directly on the parent or anywhere in its descendants, counting each session once.
- A job can have multiple selected goals and either ANY or ALL completion logic. The same work counts toward each goal: ALL of a two-hour and a three-hour minimum requires three hours, not five.
- Goals can recur daily, weekly, or monthly. Duration target numbers are independently marked minimum, maximum, or reference; references never impose a constraint or qualify completion. Daily checkbox goals need no timer and contribute no elapsed time.
- Sessions are actual recorded time; targets are planning requirements or references; checkbox achievements are separate records. Never add these together as separate amounts of work.
- Time is information for planning, not a score of personal worth. No penalties for breaks, missed targets, over-budget work, or timer corrections.
- Tracking must work without a habit. Thinking, planning, and being stuck may count; do not infer effort from clicks, keyboard activity, or visible output.
- Breaks do not count; obligations are recorded separately from focused work.
- Prioritize reliable records, usable timers and goal history. Graphs and comparisons must use actual records and clearly state their periods and sample sizes; do not invent achievements or rankings to fill an empty screen.
- Grades, Canvas/PrairieLearn integrations, automatic tracking, real device blocking, and Screen Time access are out of scope.
- Habit completion is a lasting historical achievement. Any future access/unlock feature must have separate state and must never spend or erase habit history.

## Run & operate

- Web workflow: `artifacts/steady: web`
- API workflow: `artifacts/api-server: API Server`
- `pnpm run typecheck` — full workspace type check
- `pnpm --filter @workspace/api-spec run codegen` — regenerate the API client and validators
- `pnpm --filter @workspace/db run push` — development schema changes
- `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/jobs-report.test.ts` — focused goal and hierarchy regression checks
- Production schema changes use the Publish flow, not startup-time migrations.

## Structure

- `artifacts/steady` — React/Vite frontend
- `artifacts/api-server/src/routes/tracker.ts` — validated API routes
- `artifacts/api-server/src/lib/tracker-*.ts` — records, time boundaries, and reporting
- `artifacts/api-server/src/lib/jobs-*.ts` — hierarchy, migration, goal evaluation, and comparisons
- `lib/api-spec/openapi.yaml` — API contract; regenerate after changes
- `lib/db/src/schema/tracker.ts` — persistent PostgreSQL workspace records

## Architecture decisions

- First prototype has no accounts. Each browser has an opaque HttpOnly, Secure, partitioned workspace cookie; the database stores its hash, not the cookie. Clearing browser data loses access to that workspace. Cross-device synchronization requires a future account-linking flow.
- Personal records are a single atomic JSONB workspace document. Row locks serialize all timer changes, preserving the one-active-session invariant across tabs. This favors prototype correctness over analytical SQL convenience.
- Sessions retain their recorded ancestor path and focused/obligation classification. Moving a job changes future rollups, not previous work; reassigning a corrected session intentionally adopts the new job's classification and path. This prevents reorganizing jobs from silently rewriting earlier planning evidence.
- Goal histories are reconstructed from durable sessions, checkbox records, goal revisions and active periods. Checkbox writes are idempotent per goal/date. Correcting or deleting sessions recomputes ancestors and completion times; another session never creates another completion for the same period.
- Editing targets or goal selection revises the current and future period but preserves prior closed-period definitions. Goal cadence, type, start and job are immutable after creation; archive and create a new goal to change these.
- Minimum goals may be met early. Maximum and ranged goals only finalize as met when the period closes, because more work could still exceed the ceiling. Above-limit work remains recorded and gets a gentle switch-focus suggestion, never a penalty.
- Goals retain their own cadence. The overall job status combines current-period goal statuses with ANY/ALL without summing requirements. Daily history is an as-of-day snapshot, not a repeated weekly/monthly achievement.
- Rankings apply ANY/ALL among same-cadence selected goals for fully scheduled closed periods, then pool these reviews across cadences. Current, partial starting/archived, reference-only and unselected periods are unscored. Consistency uses the last 28 days with at least four reviews for rankings; improvement compares the prior 28 days and needs four in each window. The UI discloses this methodology.
- The legacy migration preserves recorded work and backs up the original configuration inside the workspace document; only unchanged, never-used starter templates are hidden. No new templates are seeded. Legacy activity/group/habit mutation routes return an explicit refresh instruction.
- Calendar calculations use the browser's IANA timezone and local midnight/week boundaries, including daylight-saving transitions. Original sessions are preserved across reporting boundaries.
- Completed-week averages exclude the current partial week. Zero-work weeks are included only within tracked active periods; archived gaps are excluded. Targets never become actual work.
