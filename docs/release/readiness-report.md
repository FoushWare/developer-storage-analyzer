# Release readiness report: v0.1.0-beta.1

Date: 2026-12-09. **Verdict: ready for the maintainer's macOS acceptance test.** It is not ready to publish until the blockers below are cleared.

## What was verified (dev container, Linux x64, Node 22.23)

| Gate                                                                                        | Result                                                                                                          |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Format, lint, typecheck                                                                     | Pass                                                                                                            |
| Vitest: unit, integration, adversarial, regression, privacy, server security                | 149 passed, 1 skipped (a root-only permission test that cannot run as root in the container)                    |
| Coverage                                                                                    | Statements 82.2%, branches 69.8%, functions 88.7% (all thresholds met)                                          |
| Playwright dashboard E2E, all stacked PRs integrated                                        | 16/16, including the personal-files flow, privacy, keyboard, dark theme, phone viewport, CSRF and DNS rebinding |
| Tarball installed outside the workspace (`pnpm test:pack`)                                  | 14/14 checks                                                                                                    |
| `scripts/macos-acceptance.mjs --trash-test` on Linux as a non-root user (`--allow-non-mac`) | 0 failed; warnings only for "not macOS" and "not arm64"                                                         |
| `pnpm audit`                                                                                | No known vulnerabilities                                                                                        |
| npm name `developer-storage-analyzer`                                                       | Registry returns 404, so the name is unclaimed (re-check before publishing)                                     |

The integrated review found and fixed three issues before release:

- `report --json --redact` leaked home paths in the cleanup history.
- Interactive CLI ranges and the "a" shortcut could pick personal files in bulk.
- The device-backups scanner was not opt-in.

The integrated review found no critical or high-severity security issues.

## Disabled in the beta (cannot be verified safely yet)

- `docker container prune`: stopped containers can hold data.
- `ollama rm`: deletes AI model weights.

Both are report-only, and the exact command is shown so you can run it yourself.

## Remaining blockers (maintainer)

1. Run [macos-acceptance.md](macos-acceptance.md) on the Apple M2 with 8 GB of RAM, and post the report on #34. Until then, do not claim macOS compatibility.
2. Confirm the MIT license.
3. Record the #16 approval for the enabled cleanup paths.
4. Review and merge PRs #42 → #43 → … → M08, in order.
5. Approve the npm publish (`--tag beta`) and the GitHub pre-release.

Not blocking:

- #1: the legacy v7.0 script was never supplied.
- A demo video, and screenshots from a real Mac.

## Package

- `developer-storage-analyzer-0.1.0-beta.1.tgz`, built from the M08 branch. Its SHA-256 is printed by `shasum -a 256` after `npm pack`. It changes with every build, so record it from your own build.
- The `dsa` and `developer-storage-analyzer` bins have no runtime dependencies and no install scripts. The package needs Node `>=22.12`.

Install and launch commands: [local-run.md](../local-run.md). Publishing steps: [checklist.md](checklist.md).
