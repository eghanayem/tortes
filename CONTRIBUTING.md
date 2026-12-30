# How Tortes is maintained

Tortes is a personal project maintained by @eghanayem. I use issues to plan my own work. Please wait for a direct invitation before starting a patch or opening a pull request. I may close unsolicited changes without review.

## Feedback

Search existing issues first. Use the bug report template for reproducible problems or the feature template to describe a need. A suggestion doesn't commit me to implementing it. Use [private reporting instructions](SECURITY.md) for security concerns.

## For invited changes

1. Agree on scope with me, then branch from current `main`. Keep unrelated formatting and dependency updates separate.
2. Follow the [local setup](README.md#run-locally) with a development account and disposable records. Read the [product invariants](docs/product-invariants.md) and follow existing TypeScript conventions. Change the OpenAPI contract before regenerating clients.
3. Add a regression test for fixes where practical. Run `pnpm run lint`, `pnpm test` and `pnpm run typecheck`. See the [testing guide](docs/testing.md) for builds and browser checks. For navigation changes, check keyboard focus and screen-reader output with a timer running.
4. Link the invitation or agreed issue, explain how to verify the change, and list any checks you skipped. Remove credentials, account data, calendar links, locations and session notes from examples and screenshots.

I make the final merge decision after the Windows and Ubuntu checks pass and review conversations are resolved.
