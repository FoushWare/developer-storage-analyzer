# Compatibility and permissions (#34)

Only what has actually been run is marked verified. Everything else is a target, not a claim.

## Platform matrix

| Platform                                     | Status                                                             | Evidence                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| macOS 26.6.2, Apple M2, 8 GB                 | **Verified** (fixture home and read-only real-home scan)           | [macOS acceptance](release/macos-acceptance.md) at `50ec909` (PR #51), report in #34           |
| Other macOS versions (14, 15), Apple Silicon | Target, not yet verified                                           | Needs a manual run (checklist below)                                                           |
| macOS, Intel                                 | Target, not yet verified                                           | Same                                                                                           |
| macOS on GitHub Actions (`macos-latest`)     | Available as an opt-in CI job (`workflow_dispatch`, input `macos`) | Not run yet: uses 10× Actions minutes on private repos                                         |
| Linux x64 (Ubuntu, Node 22 and 24)           | Experimental support; verified in CI and the dev container         | CI `verify` and `e2e` jobs; dev container (Node 22.23)                                         |
| Windows 10/11 x64                            | Experimental, **read-only** (scan and report; cleanup refused)     | `windows.test.ts`; opt-in CI job (input `windows`). See [Windows support](platform/windows.md) |

Node.js `>=22.12` is required (`engines`). The package has no runtime dependencies and no install scripts.

## Permissions behaviour

| Situation                                           | Behaviour                                                                                                                                                       | Tested                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| No Full Disk Access                                 | Default scan avoids TCC-protected folders (Desktop, Documents, Downloads, Library/Containers, Mail, Messages…). Device backups produce one explanatory warning. | Fixture tests; real TCC prompts need the hardware check |
| Large-file scanner enabled                          | macOS may show its own permission prompt for Downloads/Desktop/Documents. Denial becomes a `permission-denied` warning; nothing is retried or bypassed.         | Warning path tested on Linux (non-root CI)              |
| Unreadable folders                                  | Size reported as partial with `unreadableEntries` and a warning; scan continues                                                                                 | `filesystem-regression.test.ts` (non-root)              |
| Running as root / with sudo                         | `clean` refuses (exit 5). Nothing ever calls sudo.                                                                                                              | `cli.test.ts`                                           |
| Tools absent (docker, ollama, xcrun, brew, plutil…) | Scanner reports `unavailable` or skips; native cleanup never falls back to deleting files                                                                       | `scanners.test.ts`, `filesystem-adversarial.test.ts`    |
| Docker daemon not running                           | `tool-error` warning, no Docker candidates                                                                                                                      | `scanners.test.ts`                                      |

## Cleanup capabilities in the 0.1 beta

| Capability                                                                                                            | Beta status  | Verified so far                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Move to Trash (same-volume rename into `~/.Trash`)                                                                    | Enabled      | Linux fixtures; on the M2 the real Trash returned EPERM without Full Disk Access (fails safely); `--trash-test` not yet run with access |
| Permanent delete (typed confirmation, never for personal files)                                                       | Enabled      | Fixtures, adversarial symlink and race tests                                                                                            |
| Tool cleanups: npm, pnpm, Yarn, Homebrew, Go, uv, `simctl delete unavailable`, Docker build cache and dangling images | Enabled      | Argument vectors with a fake runner; real tools not run in CI                                                                           |
| `docker container prune` (stopped containers can hold data)                                                           | **Disabled** | Report-only, command shown                                                                                                              |
| `ollama rm <model>` (AI model weights)                                                                                | **Disabled** | Report-only, command shown                                                                                                              |

## Manual macOS verification checklist

The full procedure for the beta, with an automated smoke test, is [release/macos-acceptance.md](release/macos-acceptance.md). The short version:

Run on a real Mac, read-only first. **Do not run a real cleanup without separately approving the exact plan.**

1. `node --version` (≥22.12), `sw_vers`, `uname -m`.
2. `pnpm install && pnpm build && pnpm test && pnpm test:e2e`.
3. `node dist/package/dist/cli.js doctor`.
4. `node dist/package/dist/cli.js scan --redact` and `scan --json --redact > scan.json`. Check that no TCC prompt appeared.
5. Enable the large-file scanner (`scan --scanner large-files`) and note whether a prompt appears; deny it and confirm the warning.
6. `node dist/package/dist/cli.js dashboard` and walk through every page, including Reveal in Finder.
7. `clean --dry-run` only. Record the output.
8. Record results in a comment on #34 with the macOS version and chip.
