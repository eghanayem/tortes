# Tortes handoff

Last updated: 2026-12-05

This file is a point-in-time handoff for another coding agent. Confirm its operational details before acting; newer user instructions and the live project state take precedence.

## Project and repository

- Product: Tortes, a personal time-tracking, planning, and goals app.
- GitHub: private repository [`eghanayem/tortes`](https://github.com/eghanayem/tortes), branch `main`.
- Source is pushed to GitHub. The repository does **not** contain Replit databases, user records, secret values, or external Google Calendar copies.
- Read `README.md` for setup, `AGENTS.md` for stable coding rules, and `replit.md` for detailed product and architecture constraints.

## Current Replit state

- The published app at `https://tortes.replit.app` is active and password-protected.
- The three local Preview workflows currently show as running. The user only wanted them restarted if that is confirmed to be free; Replit documentation does not guarantee that workflow/Preview runtime is free, so do not restart them again without checking the user's cost constraint.
- Development and production use separate databases, account stores, and Google Calendar connections. Do not assume deleting one environment deletes the other.
- Replit secrets are configured, but their values are intentionally not in this repository.
- The published deployment, production database, development database, and project secrets have not been removed. The only cleanup completed is stopping the local Preview workflows.

## User's current cleanup request

- The user wants to move the code off Replit and avoid Replit usage charges after their plan ends.
- They want their Tortes account erased and all Tortes-created Google Calendar events deleted, including completed and past events. They do not need the account to be migrated.
- This account/calendar deletion has **not** been completed. It requires the user to be signed in to Tortes. In the published environment, open Settings, choose **Delete account**, select **Delete all Tortes events**, and type `DELETE`. Keep the deployment and database available until calendar cleanup succeeds. If Google cleanup fails, reconnect Google Calendar and retry; the account should remain active until required event deletion succeeds.
- If the user also created events in Preview, that environment has a separate account and event mappings. Its deletion requires the development app to be running and an authenticated deletion there; do not restart it without resolving the user's cost concern.
- The Preview account-deletion attempt is currently blocked by a Google OAuth 403 even though the user says the correct account is listed as a test user. The API now asks Google to show an account selector. After the user retries, if Google still denies access, verify that Preview uses the same OAuth client project where the test user was added and that the exact Preview callback URI is registered.
- The two logged Preview deletion attempts returned before the event-deletion loop, so those attempts did not remove mapped Google events. Account deletion remains incomplete.
- Tortes connects directly only to Google Calendar. Account deletion can revoke Tortes iCalendar feeds, but downloaded `.ics` files and copies cached by Apple, Outlook, or other calendar apps may need to be removed in those apps.
- Do not delete the whole production database without checking for other users' records. Use the account-deletion flow for the user's account; database removal is a separate Replit cleanup step.

## Remaining Replit cost cleanup

After account and calendar cleanup:

1. Shut down the published app in Publishing to stop deployment charges.
2. Review and remove the production database only after confirming its remaining records are no longer needed; idle production database storage may still be billed.
3. Check App Storage for manually created buckets, even though the application code has no App Storage implementation.
4. Review **Settings → Usage** and set an appropriate usage limit. Replit documents `$0.01` as a usage guardrail, not an absolute `$0` limit; cancellation alone is not a guarantee that every metered resource stops.
5. Remove project secrets only after deciding whether credentials will be reused on another host. Never move their values into GitHub.
6. Delete the Replit project only after code and any needed private data have been preserved and the billable resources have been handled individually.

## Moving development elsewhere

- GitHub provides the source code, not a running app or production data.
- External hosting needs a compatible PostgreSQL database, authentication configuration, environment secrets, and a reverse proxy for `/api`. The current project uses Replit-managed Clerk and Replit database resources, so running it elsewhere requires replacing or configuring those services.
- Google Calendar needs a valid OAuth client and callback URL for the new public origin. `SESSION_SECRET` is needed only if retaining encrypted stored Google credentials; otherwise reconnect calendars after migration.
- Do not commit user records or secret values as part of migration.

## Last verified code checks (2026-12-01)

- `pnpm run typecheck` passed after the dependency updates.
- `pnpm --filter @workspace/api-server run build` passed after the dependency updates.
- The dependency audit reported zero vulnerabilities after updating `cross-spawn` and `http-proxy-middleware`. Re-run it before a later release.
