# Tortes

A personal clock-in application organized into jobs and nested sub-jobs, with flexible goals and consistency insights.

## Product principles

- This is an independent application. Do not integrate with Habits First.
- New users start with no jobs, activities, habits, or other preset records. Never add examples as real user data.
- Jobs may have arbitrary-depth sub-jobs and multiple parents simultaneously. A coding class can belong to both Coding and Classes. Each parent counts a session once even when several paths reach it; overall time also counts it once.
- Every selected goal must be met for now; sub-goals and alternative groups have not been specified. The same work counts toward every selected goal: two-hour and three-hour minimums require three hours, not five.
- When parent targets are not explicitly set, derive planning targets from child targets, deduplicating shared target sources. Explicit parent targets override this derivation.
- Goals support calendar day/week/month schedules or anchored intervals of any positive whole number of minutes, hours, days, weeks or calendar months. Duration values remain independent of the repeat interval, e.g. 363 minutes every seven months.
- Jobs default to every eligible date; a job rule applies only to that job's goals (not its children or parents). Goals inherit their job's rule unless they define a full override. Rules include allowed weekdays, excluded dates of each month, and excluded annual month/day pairs. Excluded dates contribute neither duration nor checkbox credit and are not missed periods; check-ins and sessions remain stored. Weekly/monthly targets stay whole across fewer allowed days, and planning distributes them only over eligible portions.
- Correcting a goal's start date recalculates eligibility without shifting its independent recurrence anchor or deleting sessions, check-ins, archive gaps, or historical target revisions. Goals can be permanently deleted only after archiving; deleting removes goal-specific history/check-ins, not the job's sessions or other goals.
- Duration target numbers are independently marked minimum, maximum, or reference; references never impose a constraint or qualify completion. Frequency goals count distinct dates per period, through check-ins or recorded time meeting a configurable daily threshold. Check-ins contribute no elapsed time.
- Archive means the job can receive no new work, not that its history is removed. The Archive area offers confirmed permanent deletion of that job's own records; shared sub-jobs are retained and detached rather than silently deleted.
- Parent jobs can optionally require tracking a sub-job instead of tracking directly. This restriction applies only while active children exist.
- Scheduled automatic logging records a specified duration at a specified recurring time, including intervals such as 27 minutes every 23 hours. It is not device/activity detection. The session label has no behavioral meaning.
- Schedule repetition may end after an inclusive local calendar date, or after an inclusive occurrence-start instant in the schedule timezone. An occurrence that starts by the cutoff may finish afterward. Changing or clearing a cutoff never deletes already recorded sessions.
- Sessions have separate lists of before, during, and after notes. Before clock-in only before notes can be entered; running sessions can save during notes without stopping; clock-out can append after notes; all phases can be edited after completion.
- Job colors support six-digit hexadecimal input as well as swatches and a visual picker. Reporting weeks have a persisted start weekday, defaulting to Sunday.
- Each user connects their own Google Calendar through separate scoped OAuth consent; Google sign-in is not Calendar consent. Publishing is one-way from Tortes, and external calendar edits must never change Tortes' data or displays. Titles use "job: label" (job only for a blank label), descriptions separate all note phases and preserve legacy notes. Users choose automatic or manual publishing. Planned events and scheduled occurrences publish ahead of time when their per-event setting is on, defaulting on; confirming a plan updates the same external event.
- Calendar portability supports completed sessions and opted-in planned events through .ics snapshots and revocable private read-only subscription feeds. Calendar importing and viewing unrelated external events are not included.
- Sessions are actual recorded time; targets are planning requirements or references; checkbox achievements are separate records. Never add these together as separate amounts of work.
- Time is information for planning, not a score of personal worth. No penalties for breaks, missed targets, over-budget work, or timer corrections.
- Tracking must work without a habit. Thinking, planning, and being stuck may count; do not infer effort from clicks, keyboard activity, or visible output.
- Time off the clock is not inferred or counted. The explicit break timer is separate from work; an unassigned break stays outside job totals, while a break attributed to a job is recorded once under that job and counts toward its time and goals.
- Each account gets one default “Break” job with a description and no other seeded jobs. Users may archive or erase it; deleting it must not cause it to be recreated.
- Prioritize reliable records, usable timers and goal history. Graphs and comparisons must use actual records and clearly state their periods and sample sizes; do not invent achievements or rankings to fill an empty screen.
- Grades, Canvas/PrairieLearn integrations, automatic device/activity detection, real device blocking, and Screen Time access are out of scope.
- Habit completion is a lasting historical achievement. Any future access/unlock feature must have separate state and must never spend or erase habit history.

## Run & operate

- Web workflow: `artifacts/steady: web`
- API workflow: `artifacts/api-server: API Server`
- `pnpm run typecheck` — full workspace type check
- `pnpm --filter @workspace/api-spec run codegen` — regenerate the API client and validators
- `pnpm --filter @workspace/db run push` — development schema changes
- `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/jobs-report.test.ts` — focused goal and hierarchy regression checks
- `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/flexible-jobs.test.ts` — shared hierarchy, intervals, erasure and scheduled-session regression checks
- `pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/calendar.test.ts` — ownership-claim rules, publishing, retries, encryption and iCalendar regressions
- Production schema changes use the Publish flow, not startup-time migrations.

## Structure

- `artifacts/steady` — React/Vite frontend
- `artifacts/api-server/src/routes/tracker.ts` — validated API routes
- `artifacts/api-server/src/lib/tracker-*.ts` — records, time boundaries, and reporting
- `artifacts/api-server/src/lib/jobs-*.ts` — hierarchy, migration, goal evaluation, and comparisons
- `lib/api-spec/openapi.yaml` — API contract; regenerate after changes
- `lib/db/src/schema/tracker.ts` — persistent PostgreSQL workspace records

## Architecture decisions

- Replit-managed Clerk owns account sessions. All tracker/account/calendar APIs except the bearer-token feed require a verified Clerk user; account workspace keys are server-derived, never accepted from clients. Signed-out visitors see the public landing page; signed-in visitors land at /today. Web requests use Clerk cookies, not explicit bearer tokens. User changes clear query caches and unmount private drafts.
- Clerk Development and Production use separate user stores. Accounts work across devices within the same environment; never silently associate development/production histories by matching email addresses.
- Earlier browser-only records remain under their hashed opaque cookie until an explicit claim. Claims lock source and destination in deterministic order, require an unchanged source snapshot and an empty, never-claimed account, copy the entire document and delete the anonymous source in one transaction, then clear the old cookie. No silent history merges. A populated-account conflict leaves both histories untouched.
- Personal records are a single atomic JSONB workspace document. Row locks serialize all timer changes, preserving the one-active-session invariant across tabs. This favors prototype correctness over analytical SQL convenience.
- Previously combined notes retain an explicit legacy phase because their before/during provenance cannot be recovered reliably. Existing after notes retain their phase. Canonical structured entries have stable IDs; note-only changes never change recorded time or ancestor snapshots. Revision checks prevent silently overwriting notes saved from another tab.
- Schedule note templates allow before notes and retained legacy notes only: a plan cannot invent observations during or after an occurrence. Each generated session receives an independent copy, so editing future instructions never rewrites past session notes.
- Sessions retain their recorded ancestor graph (including edges, not just a flattened set) and focused/obligation classification. Moving a job changes future rollups, not previous work; reassigning a corrected session intentionally adopts the new job's classification and graph. This prevents reorganizing jobs from silently rewriting earlier planning evidence.
- Parent memberships form a directed acyclic graph, not a single-parent tree. Permanent deletion erases that job's own sessions and removes its historical edges. Retained descendants keep their own data, but ancestors reachable only through the deleted job lose that time; ancestors still reachable through another historical branch retain it.
- Archived parents keep existing recorded rollups but are omitted from newly recorded ancestor paths. Children need not be archived; active work must be clocked out before archiving an ancestor.
- Goal histories are reconstructed from durable sessions, checkbox records, goal revisions and active periods. Checkbox writes are idempotent per goal/date. Correcting or deleting sessions recomputes ancestors and completion times; another session never creates another completion for the same period.
- Editing targets or goal selection revises the current and future period but preserves prior closed-period definitions. Goal cadence, type, start and job are immutable after creation; archive and create a new goal to change these.
- Minimum goals may be met early. Maximum and ranged goals only finalize as met when the period closes, because more work could still exceed the ceiling. Above-limit work remains recorded and gets a gentle switch-focus suggestion, never a penalty.
- Goals retain their own cadence. Current overall status requires every selected goal without summing duration requirements. Daily history is an as-of-day snapshot, not a repeated weekly/monthly achievement. Old closed reviews retain their historical completion rule.
- Rankings combine selected goals among matching native periods, then pool reviews across cadences. Current, partial starting/archived, reference-only and unselected periods are unscored. Consistency uses the last 28 days with at least four reviews for rankings; improvement compares the prior 28 days and needs four in each window. Custom-interval histories and rankings use at most the latest 5,000 native periods per goal, disclosed in the UI and methodology.
- Planning percentages compare the displayed week's prorated targets and recorded time, not achievement equivalence between cadences. Direct parent work is a separate allocation row. Shared sub-job rows may overlap; never imply their shares must add up to 100%.
- Calendar-day/week/month recurrences preserve the anchored local clock and clamp month ends against the original anchor; minute/hour recurrences measure elapsed time. Seven months never means 28 weeks.
- Scheduled entries are generated only after their end time, under the workspace row lock, with an atomic occurrence cursor. Overlapping occurrences are visibly skipped, not doubled. Cursors prevent corrected/deleted generated entries from being recreated. Pause/resume skips paused time; deleting a schedule keeps its generated history; archiving its job pauses it.
- The server processes enabled schedules every 30 seconds and catches up on access or after downtime, at most 10,000 occurrences per schedule per pass. A sleeping/unavailable server cannot write at the exact scheduled moment, but finished occurrences catch up when it runs again.
- The legacy migration preserves recorded work and backs up the original configuration inside the workspace document; only unchanged, never-used starter templates are hidden. No new templates are seeded. Legacy activity/group/habit mutation routes return an explicit refresh instruction.
- Calendar calculations use the browser's IANA timezone and local midnight/week boundaries, including daylight-saving transitions. Original sessions are preserved across reporting boundaries.
- Week-start revisions preserve closed calendar-week goal boundaries. A change takes effect on its local date; shortened transition windows remain visible but are unscored once closed. Legacy Monday-based closed goals are preserved when adopting the Sunday default. Custom anchored intervals never follow this preference.
- Completed-week averages exclude the current partial week. Zero-work weeks are included only within tracked active periods; archived gaps are excluded. Targets never become actual work.

## Calendar operations and privacy

- The Google Cloud Web application OAuth client uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register the exact public origin followed by `/api/steady/calendar/google/callback` for every supported environment. The current development redirect was supplied during setup; the published origin must be registered separately before production consent works. Enable Calendar API, configure consent and test users, and complete any Google-required public-app verification. Testing-mode grants may expire after seven days.
- Authorization uses state bound to the current Clerk session, a ten-minute expiry, one-time consumption, PKCE S256 and offline consent. Only event access and calendar-list read access are requested. Never substitute the builder's Google connector for these individual grants.
- Refresh/access tokens and PKCE verifiers are AES-256-GCM encrypted with owner-associated data and a purpose-specific key derived from `SESSION_SECRET`. Keep this secret stable: replacing it requires reconnecting Google grants. No credentials, authorization codes, OAuth URLs or feed tokens belong in logs.
- Calendar grants, feed hashes, event mappings and a durable queue live in a separate private database table, never in tracker responses. Its row lock coordinates multiple workers without holding a timer/history lock across network calls. Each event maps to one stable session or planned-occurrence identity, not to each ancestor; confirming a plan reuses that identity. Ordered scalar payload hashes are deliberate: PostgreSQL JSONB reorders object keys.
- Automatic reconciliation runs about every ten seconds while the server runs, including scheduled/manual records, names, labels, notes, time corrections and deleted-session tombstones. Retries back off; deterministic event IDs handle ambiguous successful inserts without duplicates. Known external deletions use persisted replacement generations. There are no external-event reads or inbound mutations of Tortes.
- Active Google events use a provisional display end, initially at least thirty minutes after the recorded start and extended in fifteen-minute steps. Clock-out replaces it with the actual end; these display times never enter Tortes' recorded sessions, reports or goals.
- Publishing defaults to manual. Sync now captures the current outbound changes, and failed requested deliveries retry without publishing later edits automatically. Switching automatic to manual cancels unsent automatic work. Initial destination selection excludes existing completed history; explicit UTC-date backfill can include it. Newly created manual records can publish even when their recorded dates are earlier.
- Disconnect stops local writes and attempts Google token revocation but keeps existing external copies. A failed remote revocation is explicitly reported, with a request to remove Tortes in Google Account permissions. Reconnecting the same destination reuses mappings; choosing another destination after disconnect starts new mappings and leaves old copies alone.
- Exports and subscription feeds include completed sessions and opted-in planned events or schedule occurrences, with UTC times, CRLF, UTF-8-aware 75-octet folding, escaped text and stable account/event UIDs. Downloads are snapshots; subscription refresh timing belongs to the provider. Corrected, cancelled, and deleted records appear on its next refresh.
- Feed links are bearer credentials: anyone possessing one can read all included session notes. The server stores only a hash and shows a new token only once. Replacing/revoking a link invalidates it; already-downloaded copies cannot be recalled. Feed credentials use a query parameter so canonical request logging strips them. Responses are private/no-store, and feeds are independent of Google consent/disconnection.
- Quantity and checkbox completions are independent of clock-in. Untimed entries never create sessions or calendar events; entries linked to an existing session annotate that one event, and an explicit time range creates one authoritative session.
- Disabling clock-in on a job stops timers and scheduled time entries for that job; it does not disable checkbox/quantity logging or explicit manual time records.
- Streaks use closed, eligible goal periods. Open periods are not misses; inactive and excluded periods are neutral. Count entries use exact recurrence boundaries and are recomputed after edits or deletion.
- Reusing a recent session starts a new session at the current server time. Only its job, label and before-note text are prefills (with new note IDs); it never copies duration, quantities, during notes or after notes.
- Pomodoro advice and work/break routines are optional. Routines can set work, short-break, and long-break targets; reaching a target alerts but never clocks out, stops a break, or starts the next timer automatically. Breaks are only recorded when the user starts the separate break timer. Optional session time targets are saved on sessions, and custom quick-pick durations are saved per job. Browser notifications require permission; alerts run only while Tortes is open.
- The only direct calendar connection is Google Calendar. Other compatible apps can use an .ics snapshot or iCalendar subscription feed; do not imply direct Apple, Microsoft or other provider connections. Use calendar-neutral labels in the app because users may connect to an iCalendar-compatible client.
- Account deletion permanently removes the Clerk identity, account-owned tracker workspace and calendar connection/feed. Before deletion, remove all mapped future, planned, and unfinished Google events; ask whether to also remove completed events. If required event cleanup fails, keep the account and pause automatic publishing until the user retries. Revoke the private iCalendar feed; explain that external apps may retain cached copies. Leave unclaimed browser-only history untouched because it is not account-owned.

## Documentation maintenance

- Keep the root `README.md` current in the same change whenever product behavior, setup, workflows, integrations, or validation commands change.
