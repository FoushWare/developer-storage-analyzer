# Release readiness report: v0.1.0-beta.1

Date: 2026-12-10. **Verdict: ready for the maintainer's review and approvals.** All automated gates are green and the native macOS acceptance passed. Nothing is merged, published or tagged.

## Release candidate

- Stack: PRs #42 to #51, none merged. The release commit is the head of #51 (`claude/auto-scan-smart-selection`). Merge order and steps: [checklist.md](checklist.md).
- #50 (remediation) at `8ac4ca7`; #51 (scan on launch, recommended selection, presentation preset) merges it.

## What was verified

| Gate                                                                         | Result                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format, lint, typecheck                                                      | Pass (CI and local)                                                                                                                                                                                                                                                                       |
| Vitest: unit, integration, adversarial, regression, privacy, server security | 230 passed, 2 skipped as root (232/232 as non-root)                                                                                                                                                                                                                                       |
| Playwright dashboard E2E                                                     | 23/23, also on a single CPU core as non-root                                                                                                                                                                                                                                              |
| Tarball installed outside the workspace (`pnpm test:pack`)                   | 14/14                                                                                                                                                                                                                                                                                     |
| GitHub CI (`verify` on Node 22 and 24, `e2e`)                                | Green                                                                                                                                                                                                                                                                                     |
| macOS acceptance on the Apple M2, 8 GB (`--isolation-test`)                  | PASS: 53 pass, 0 fail, 1 warning (real Trash needs Full Disk Access). Real npm and Homebrew caches unchanged                                                                                                                                                                              |
| Native fixture checks on the M2                                              | Scan on launch runs once across reloads and tabs; only low-risk Trash items are recommended; deselections persist; one-field settings saves keep the rest; presentation mode masks paths and disk tiles; Reveal in Finder works; cancel keeps a usable result; no cleanup runs on its own |

The Mac results for each build are in the execution ledger and in `~/DeveloperStorageAnalyzerArtifacts/v0.1.0-beta.1/` on the maintainer's Mac.

## Minor issues found in the final acceptance (all fixed in `0af15cc`)

| Issue                                                                                                                    | Severity                                                             | Reproduction                                                                         | Fix                                                                                                                  | Test                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| A Cancel pressed while a finished scan was saving returned `cancelled: true` but did nothing, with no note on the result | Low (results complete and correct; only the explanation was missing) | Start a small scan and press Cancel just as it ends; on the M2, 6 of 17 late cancels | `cancelScan()` refuses once the scanners are done; the dashboard notes "Cancel arrived after the scan had finished…" | `auto-scan.test.ts`                                   |
| History could be written after the server closed, which made a test teardown fail (`ENOTEMPTY`)                          | Low (tests; on shutdown a running scan could miss its history entry) | `tests/security/server.test.ts`, 1 of 4 runs on the M2                               | `close()` waits for the running scan to save (`App.settle()`)                                                        | `auto-scan.test.ts`; server test passed 10 of 10 runs |
| A relative exclusion such as `**/x/**` was saved resolved against the server's working folder                            | Low (the entry silently excluded the wrong folder)                   | Save `**/x/**` as an exclusion in Settings                                           | Saved scan roots and exclusions must be absolute or start with `~/`; others are refused with `invalid-path`          | `settings-patch.test.ts`                              |

Each regression test fails without its fix.

Also fixed after the remediation: saving one setting reset all the others (Zod 4 defaults). That fix is in #50 at `8ac4ca7`.

## Disabled in the beta (cannot be verified safely yet)

- `docker container prune`: stopped containers can hold data.
- `ollama rm`: deletes AI model weights.

Both are report-only, and the exact command is shown so you can run it yourself.

## Remaining decisions (maintainer)

1. Review and merge PRs #42 → #51 in order ([checklist.md](checklist.md)).
2. Confirm the MIT license.
3. Record the #16 approval for the enabled cleanup paths.
4. Approve posting the acceptance summary to #34.
5. Approve the npm publish (`--tag beta`), the tag and the GitHub pre-release.
6. Optional: grant Full Disk Access to verify the real Trash (`--trash-test`), and Screen Recording for native demo footage.

Not blocking:

- #1: the legacy v7.0 script was never supplied.
- Native macOS demo footage: the current footage is browser capture on synthetic fixtures.

## Package

- `developer-storage-analyzer-0.1.0-beta.1.tgz`, built from the M08 branch. Its SHA-256 is printed by `shasum -a 256` after `npm pack`. It changes with every build, so record it from your own build.
- The `dsa` and `developer-storage-analyzer` bins have no runtime dependencies and no install scripts. The package needs Node `>=22.12`.

Install and launch commands: [local-run.md](../local-run.md). Publishing steps: [checklist.md](checklist.md).
