# Backlog reconciliation against the shipped 0.1.0-beta.1 (#59)

Audit of the original backlog (#1–#41, milestones M00–M07) against `master` and the published package, made on 2026-12-10 for release `0.1.0-beta.2`.

**Baseline:** `master` at `11d69edf0c2638683212f95aaeebb4df3f7bba5e`. `developer-storage-analyzer@0.1.0-beta.1` is published on npm (`beta`; npm also set `latest`, as it does for a package's first version). It was built from `97cf4e7`, whose application code is identical to the Mac-tested `50ec909`.

**Evidence used:** the code and tests on `master`; [coverage-matrix.md](../coverage-matrix.md); the merged milestone PRs #42–#51 and release PRs #53–#55; the native M2 acceptance at `50ec909` (232/232 unit and integration tests three times, 23/23 E2E twice, 14/14 package checks, isolation test 53 pass / 0 fail / 1 warning), summarised on #34; and the maintainer approvals recorded on #16 and in the [execution ledger](../execution-ledger.md).

**Rule:** this document proposes resolutions. No issue is closed until the maintainer approves the reconciliation at the 0.1.0-beta.2 release gate. Open issues stay open, with their remaining scope written here.

## Summary

| Proposed resolution                                   | Issues                                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Close as completed (implemented, merged and released) | #2–#15, #17–#21, #23–#33, #35–#40 (35 issues)                                                   |
| Close as completed (maintainer decision recorded)     | #16                                                                                             |
| Close as not planned (input never supplied)           | #1, unless the legacy script is supplied                                                        |
| Keep open, scope narrowed                             | #34 (more Macs and macOS versions), #41 (GitHub tag and pre-release still to finish)            |
| Already closed                                        | #22 (duplicate of #21)                                                                          |
| No duplicates found with the new issues               | #52, #56–#67 each add scope that the original backlog did not cover (see "Links to new issues") |

## Issue by issue

### M00 Discovery and product definition

| Issue | Shipped evidence                                                                                                            | Remaining scope                                                                                       | Proposal               |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------- |
| #1    | [audit/legacy-script-audit.md](../audit/legacy-script-audit.md) classifies every rule category the issue names              | A line-by-line audit of the v7.0 script, which was never supplied. Every category it names is covered | Close as not planned\* |
| #2    | [product/vision.md](../product/vision.md)                                                                                   | None                                                                                                  | Close                  |
| #3    | [product/competitive-research.md](../product/competitive-research.md); the npm name was claimed by the 0.1.0-beta.1 publish | None                                                                                                  | Close                  |
| #4    | [security/threat-model.md](../security/threat-model.md), [guides/cleanup-safety.md](../guides/cleanup-safety.md)            | None                                                                                                  | Close                  |
| #5    | [architecture/README.md](../architecture/README.md), ADRs, Zod contracts in `packages/contracts`                            | None                                                                                                  | Close                  |

\* Reopen #1 if the legacy script is supplied later.

### M01 Core scanner and rule registry

| Issue | Shipped evidence                                                                                                                  | Remaining scope | Proposal |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- | --------------- | -------- |
| #6    | pnpm workspace, strict TypeScript, ESLint, Prettier, Vitest, CI; platform boundary in `packages/core/src/platform.ts`             | None            | Close    |
| #7    | Versioned `ScanResult` schema and scanner registry; `tests/unit/core.test.ts`                                                     | None            | Close    |
| #8    | Read-only, symlink-safe traversal; `scan-engine.test.ts`, `filesystem-adversarial.test.ts`                                        | None            | Close    |
| #9    | Logical, allocated and reclaimable sizes; hard links counted once; overlap resolution; progress and cancel; `scan-engine.test.ts` | None            | Close    |
| #10   | 18 scanners with explanations; generated matrix [scanners/README.md](../scanners/README.md) checked by `docs.test.ts`             | None            | Close    |

### M02 Safety and cleanup engine

| Issue | Shipped evidence                                                                                                                                                       | Remaining scope                                                                                   | Proposal |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------- |
| #11   | Immutable hashed plans, 15-minute TTL, per-item approval; `cleanup.test.ts`                                                                                            | None                                                                                              | Close    |
| #12   | `verifyTarget` revalidation, containment and symlink-swap checks; adversarial and regression suites                                                                    | None                                                                                              | Close    |
| #13   | Allowlisted native adapters through `execFile`; `docker container prune` and `ollama rm` disabled for the beta; isolated-home confinement (`native-isolation.test.ts`) | Enabling the two disabled commands would need a new policy review, not this issue                 | Close    |
| #14   | Trash by default, high-risk acknowledgement, personal items Trash-only                                                                                                 | None                                                                                              | Close    |
| #15   | Cancellation, partial failure, receipts, measured vs estimated recovery with the Trash/freed breakdown; `freed-space.test.ts`                                          | None                                                                                              | Close    |
| #16   | [security/executor-review.md](../security/executor-review.md); maintainer approval of the cleanup policies recorded on #16 (2026-12-10)                                | None. New destructive capabilities (for example application uninstall, #67) need their own review | Close    |

### M03 CLI

| Issue | Shipped evidence                                                                                                | Remaining scope | Proposal |
| ----- | --------------------------------------------------------------------------------------------------------------- | --------------- | -------- |
| #17   | `scan`, `clean`, `report`, `doctor`, `dashboard`; [guides/cli.md](../guides/cli.md); `cli.test.ts`              | None            | Close    |
| #18   | Interactive selection with typed confirmation (`packages/cli/src/select.ts`)                                    | None            | Close    |
| #19   | `--json`, `--redact`, exit codes, Ctrl-C cancellation (checked natively: exit 0 with valid history, 5 of 5)     | None            | Close    |
| #20   | Single bundled package; `verify-pack.mjs`; published package installed and smoke-tested by the release workflow | None            | Close    |

### M04 Local dashboard

| Issue | Shipped evidence                                                                                                                               | Remaining scope                                         | Proposal |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------- |
| #21   | [guides/dashboard.md](../guides/dashboard.md); Overview, Scan, Explorer, Files & folders, Projects, Personal files, Cleanup, History, Settings | None                                                    | Close    |
| #23   | Loopback-only server, one-time link, HttpOnly SameSite=Strict cookie, CSRF, Host/Origin checks, CSP, rate limit; `server.test.ts`              | None                                                    | Close    |
| #24   | Overview charts, category table, search, storage map                                                                                           | None                                                    | Close    |
| #25   | Item details, review → plan → dry run → confirm                                                                                                | None                                                    | Close    |
| #26   | Server-sent events for scan and cleanup progress with cancel                                                                                   | The late-reload display bug is tracked and fixed by #52 | Close    |
| #27   | Playwright suite (23 tests) with keyboard, dark theme, phone viewport, privacy, CSRF and rebinding                                             | None                                                    | Close    |

### M05 Advanced discovery

| Issue | Shipped evidence                                                                                                               | Remaining scope                                                                                                     | Proposal |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | -------- |
| #28   | Project detection with per-project breakdown; source never touched                                                             | None                                                                                                                | Close    |
| #29   | nvm, fnm, pyenv, SDKMAN, JDK, rustup and Xcode with usage confidence; defaults and pinned versions protected                   | None                                                                                                                | Close    |
| #30   | AI tools catalogue; credentials and conversations protected; model weights never preselected                                   | None                                                                                                                | Close    |
| #31   | App leftovers with evidence scores, shared allowlist, Containers never opened; a name match alone never makes an item eligible | Installed-application inventory and uninstall review is a new feature, tracked by #67, which builds on this scanner | Close    |
| #32   | Large files and device backups opt-in, on a separate page, never preselected, Trash-only (backups report-only)                 | None                                                                                                                | Close    |

### M06 Testing and security audit

| Issue | Shipped evidence                                                                                                                   | Remaining scope                                                                                                                                     | Proposal            |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| #33   | Unit, integration, adversarial and regression suites; `scripts/benchmark.mjs`                                                      | Scanner performance work is #65                                                                                                                     | Close               |
| #34   | [compatibility.md](../compatibility.md); native acceptance PASS on an Apple M2 (8 GB, macOS 26.6.2), summary on #34                | Intel Macs, other macOS versions and a real Trash run with Full Disk Access are not verified. The 0.1.0-beta.2 harness fix (#57) needs a native run | Keep open, narrowed |
| #35   | [security/dashboard-audit.md](../security/dashboard-audit.md); `server.test.ts`, `privacy.test.ts`, E2E privacy test               | None                                                                                                                                                | Close               |
| #36   | Freed-space reconciliation on fixtures; Trash and freed reported separately; native fixture runs measured 15.2 MB and 9.4 MB freed | None. No real-user cleanup was run, by design                                                                                                       | Close               |
| #37   | Coverage thresholds, `pnpm audit`, [release/checklist.md](checklist.md), [testing.md](../testing.md), release workflow verify job  | Release workflow hardening is #58                                                                                                                   | Close               |

### M07 Public release and documentation

| Issue | Shipped evidence                                                                                                                            | Remaining scope                                                                                                                                             | Proposal                                           |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| #38   | README, FAQ, troubleshooting, architecture, safety and scanner development guides                                                           | README screenshots are #56                                                                                                                                  | Close                                              |
| #39   | MIT license (confirmed 2026-12-10), generated THIRD_PARTY_NOTICES, `files` allowlist, `publishConfig.tag = beta`, verify-pack               | Token-free publishing is #58                                                                                                                                | Close                                              |
| #40   | [release/beta-plan.md](beta-plan.md), issue templates, PR template                                                                          | None                                                                                                                                                        | Close                                              |
| #41   | 0.1.0-beta.1 published through the automated release workflow; registry integrity matches the verified tarball; read-only smoke test passed | The `v0.1.0-beta.1` tag and GitHub pre-release are being finished (PR #69). The launch video is a separate Video Studio project, outside engineering cycles | Keep open until the pre-release exists, then close |

## Links to new issues

| New issue | Relation to the original backlog                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------- |
| #52       | Bug in #26's progress panel, found in M08 acceptance                                                                      |
| #56       | Extends #38 (README) with screenshots                                                                                     |
| #57       | Bug in #34's acceptance harness                                                                                           |
| #58       | Extends #37 and #39 (release workflow, token-free publishing)                                                             |
| #60, #61  | New: scan comparison and history trends (build on #15's history)                                                          |
| #62       | New: duplicate discovery (read-only)                                                                                      |
| #63       | Extends scan root settings from #17 and #21                                                                               |
| #64       | New: scheduled read-only scans                                                                                            |
| #65       | Extends #33's benchmark into performance work                                                                             |
| #66       | New: Linux and Windows discovery (the beta is macOS-only)                                                                 |
| #67       | New: installed applications inventory; depends on #31 (leftovers) and #16 (needs its own policy review for any uninstall) |

## Approval needed

At the 0.1.0-beta.2 release gate, the maintainer approves or changes these proposals. After approval, each closed issue gets a comment linking this document and its evidence row.
