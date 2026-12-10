# Release readiness report: v0.1.0-beta.1

Date: 2026-12-10. **Verdict: ready for the maintainer's review and approvals.** All automated gates are green and the native macOS acceptance passed. Nothing is merged, published or tagged.

## Release candidate

- Stack: PRs #42 to #51, none merged. The release commit is the head of #51 (`claude/auto-scan-smart-selection`). Merge order and steps: [checklist.md](checklist.md).
- #50 (remediation) at `8ac4ca7`; #51 (scan on launch, recommended selection, presentation preset) merges it.
- Final native macOS acceptance ran on the Apple M2 at exactly `50ec909` (the last code-bearing commit; later commits change docs only). Tarball from that build: 439,910 bytes, SHA-256 `6dd1daa79d89422d2468776b618a39f2c66626776df552348d10154acea93a1e`.

## What was verified

| Gate                                                                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Format, lint, typecheck                                                      | Pass (CI and local)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Vitest: unit, integration, adversarial, regression, privacy, server security | 230 passed, 2 skipped as root; 232/232 as non-root on the M2, 3 runs in a row                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Playwright dashboard E2E                                                     | 23/23 (CI, cloud, and twice on the M2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Tarball installed outside the workspace (`pnpm test:pack`)                   | 14/14                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| GitHub CI (`verify` on Node 22 and 24, `e2e`)                                | Green                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| macOS acceptance on the Apple M2, 8 GB (`--isolation-test`)                  | PASS: 53 pass, 0 fail, 1 warning (real Trash needs Full Disk Access). Real Homebrew cache unchanged; the product wrote nothing to the real npm cache (the script's own install step did, see known issues)                                                                                                                                                                                                                                                                                                                                 |
| Native fixture checks on the M2                                              | Scan on launch runs once across reloads and tabs; only low-risk Trash items are recommended; deselections persist; one-field settings saves keep the rest; presentation mode masks paths and disk tiles; Reveal in Finder works; cancel keeps a usable result; no cleanup runs on its own. Also at `50ec909`: a late Cancel is refused or noted (0 rule violations in 96 attempts; the note shows in the browser), relative settings paths are refused with `invalid-path`, and Ctrl-C during a scan exits 0 with a valid history (5 of 5) |

The Mac results for each build are in the execution ledger and in `~/DeveloperStorageAnalyzerArtifacts/v0.1.0-beta.1/` on the maintainer's Mac.

## Minor issues found in the final acceptance (all fixed in `0af15cc`)

| Issue                                                                                                                    | Severity                                                             | Reproduction                                                                         | Fix                                                                                                                  | Test                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| A Cancel pressed while a finished scan was saving returned `cancelled: true` but did nothing, with no note on the result | Low (results complete and correct; only the explanation was missing) | Start a small scan and press Cancel just as it ends; on the M2, 6 of 17 late cancels | `cancelScan()` refuses once the scanners are done; the dashboard notes "Cancel arrived after the scan had finished…" | `auto-scan.test.ts`                                   |
| History could be written after the server closed, which made a test teardown fail (`ENOTEMPTY`)                          | Low (tests; on shutdown a running scan could miss its history entry) | `tests/security/server.test.ts`, 1 of 4 runs on the M2                               | `close()` waits for the running scan to save (`App.settle()`)                                                        | `auto-scan.test.ts`; server test passed 10 of 10 runs |
| A relative exclusion such as `**/x/**` was saved resolved against the server's working folder                            | Low (the entry silently excluded the wrong folder)                   | Save `**/x/**` as an exclusion in Settings                                           | Saved scan roots and exclusions must be absolute or start with `~/`; others are refused with `invalid-path`          | `settings-patch.test.ts`                              |

Each regression test fails without its fix.

Also fixed after the remediation: saving one setting reset all the others (Zod 4 defaults). That fix is in #50 at `8ac4ca7`.

## Known issues (not blocking, not fixed in the beta)

Accepted by the maintainer for the beta on 2026-12-10. Follow-up for the next release: #52.

| Issue                                                                                                              | Severity                                                                                | Reproduction                                                                                                              | Proposed fix                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| The live progress panel can stay on "Starting · 0 · 0" with a Cancel button after a reload during a very fast scan | Low (display only; the scan finished and its result is saved; the next reload shows it) | Open the dashboard and reload 30–50 ms later; on the M2, 3 of 40 at `50ec909` and 4 of 40 at `f72dcc8` (not a regression) | Stop reporting a scan as active once it is saving, or have the dashboard re-check `/api/scans/active` while the panel is shown |
| The acceptance script's own `npm install` step adds entries to the real npm cache                                  | Low (test harness only; the product writes nothing there)                               | Run `scripts/macos-acceptance.mjs`; `~/.npm/_cacache` gains npm's records for the local tarball                           | Pass `--cache` with the isolated folder, and compare the whole cache listing rather than the top level                         |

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
