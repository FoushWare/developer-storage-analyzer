# Milestone and issue coverage matrix

Evidence for every backlog issue (#1–#41) as of v0.1.0-beta.1 (2026-12-09). "Done" means implemented and covered by automated checks in CI. The release candidate later passed native acceptance on an Apple M2 (summary on #34), and 0.1.0-beta.1 is published on npm.

> **Reconciled 2026-12-10 (#59):** see [release/backlog-reconciliation.md](release/backlog-reconciliation.md) for the proposed resolution of each issue against `master` and the published package.

Status key: **Done** · **Partial** (work remaining is listed) · **Maintainer** (needs a human decision or action).

## M00 Discovery and product definition (PR #42)

| Issue | Status  | Evidence                                                                                                                                                                                                                   |
| ----- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1    | Partial | [audit/legacy-script-audit.md](audit/legacy-script-audit.md) classifies every rule category named in the issue. The v7.0 script itself was never supplied, so a line-by-line audit is not possible. Not a release blocker. |
| #2    | Done    | [product/vision.md](product/vision.md)                                                                                                                                                                                     |
| #3    | Done    | [product/competitive-research.md](product/competitive-research.md); npm name re-checked 2026-12-09 (registry 404 = unclaimed)                                                                                              |
| #4    | Done    | [security/threat-model.md](security/threat-model.md), [guides/cleanup-safety.md](guides/cleanup-safety.md)                                                                                                                 |
| #5    | Done    | [architecture/README.md](architecture/README.md), ADRs in `docs/architecture/adr`, Zod contracts in `packages/contracts`                                                                                                   |

## M01 Core scanner and rule registry (PR #42)

| Issue | Status | Evidence                                                                                                                                           |
| ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| #6    | Done   | pnpm workspace, strict TypeScript, ESLint, Prettier, Vitest, CI (`.github/workflows/ci.yml`); platform boundary in `packages/core/src/platform.ts` |
| #7    | Done   | Versioned `ScanResult` schema (`SCHEMA_VERSION`), scanner registry; `tests/unit/core.test.ts`                                                      |
| #8    | Done   | Read-only, symlink-safe traversal (`packages/core`); `tests/integration/scan-engine.test.ts`, `tests/security/filesystem-adversarial.test.ts`      |
| #9    | Done   | Logical, allocated and reclaimable sizes, hard links counted once, overlap resolution, progress and cancel; `scan-engine.test.ts`                  |
| #10   | Done   | 18 scanners with explanations; generated matrix [scanners/README.md](scanners/README.md) checked by `tests/unit/docs.test.ts`                      |

## M02 Safety and cleanup engine (PR #43)

| Issue | Status     | Evidence                                                                                                                                                                                                   |
| ----- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #11   | Done       | Immutable hashed plans, 15-minute TTL, per-item approval (`packages/cleanup/src/plan.ts`); `tests/integration/cleanup.test.ts`                                                                             |
| #12   | Done       | `verifyTarget` revalidation, containment and symlink-swap checks; `filesystem-adversarial.test.ts`, `filesystem-regression.test.ts`                                                                        |
| #13   | Done       | Allowlisted native adapters through `execFile`, validated params. **Beta:** `docker container prune` and `ollama rm` are disabled (report-only); `safety-policy.test.ts`, `filesystem-adversarial.test.ts` |
| #14   | Done       | Trash by default (same-volume rename), high-risk acknowledgement, personal items Trash-only                                                                                                                |
| #15   | Done       | Cancellation, partial failure, receipts in history, measured vs estimated recovery with Trash/freed breakdown; `tests/integration/freed-space.test.ts`                                                     |
| #16   | Maintainer | Executor review in [security/executor-review.md](security/executor-review.md). The explicit enablement decision for destructive commands needs the maintainer's recorded approval.                         |

## M03 CLI (PR #44)

| Issue | Status | Evidence                                                                                                                         |
| ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| #17   | Done   | `scan`, `clean`, `report`, `doctor`, `dashboard`; safe defaults; [guides/cli.md](guides/cli.md); `tests/integration/cli.test.ts` |
| #18   | Done   | Interactive selection with typed confirmation (`packages/cli/src/select.ts`); cli test "interactive selection"                   |
| #19   | Done   | `--json`, `--redact` (scan and report), exit codes, Ctrl-C cancellation                                                          |
| #20   | Done   | Single bundled package; `scripts/verify-pack.mjs` installs the tarball outside the workspace (CI `e2e` job)                      |

## M04 Local dashboard (PR #45)

| Issue | Status | Evidence                                                                                                                                          |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| #21   | Done   | [guides/dashboard.md](guides/dashboard.md); pages: Overview, Scan, Explorer, Projects, Personal files, Cleanup, History, Settings (#22 duplicate) |
| #23   | Done   | Loopback-only server, one-time link, HttpOnly SameSite=Strict cookie, CSRF, Host/Origin checks, CSP, rate limit; `tests/security/server.test.ts`  |
| #24   | Done   | Overview charts, category table, search, treemap; E2E "explorer filters…"                                                                         |
| #25   | Done   | Item details dialog, review → plan → dry run → confirm flow; E2E "cleanup review…"                                                                |
| #26   | Done   | Server-sent events for scan and cleanup progress with cancel; E2E "scan can be cancelled"                                                         |
| #27   | Done   | 16 Playwright tests incl. keyboard, dark theme, phone viewport, privacy, CSRF and rebinding                                                       |

## M05 Advanced discovery (PR #46, refined in M08)

| Issue | Status | Evidence                                                                                                                                                                  |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #28   | Done   | Project detection with per-project breakdown, source never touched; Projects page                                                                                         |
| #29   | Done   | nvm, fnm, pyenv, SDKMAN, JDK, rustup, Xcode with usage confidence; defaults and pinned versions protected; `m05-discovery.test.ts`                                        |
| #30   | Done   | AI tools catalogue ([scanners/ai-tools.md](scanners/ai-tools.md)); credentials and conversations protected; model weights never preselected                               |
| #31   | Done   | App leftovers with evidence scores, shared allowlist, Containers never opened                                                                                             |
| #32   | Done   | Large files and device backups are **opt-in**, shown only on the separate Personal files page, never preselected, Trash-only (backups report-only); E2E "personal files…" |

## M06 Testing and security audit (PR #47)

| Issue | Status  | Evidence                                                                                                                                                |
| ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #33   | Done    | 13 Vitest files (unit, integration, adversarial, regression); `scripts/benchmark.mjs` (200 projects: 681 ms median, 85 MB peak RSS on the CI container) |
| #34   | Partial | [compatibility.md](compatibility.md) matrix and `scripts/macos-acceptance.mjs`. **Needs a run on real macOS** (Apple M2, 8 GB) by the maintainer.       |
| #35   | Done    | [security/dashboard-audit.md](security/dashboard-audit.md); `server.test.ts`, `privacy.test.ts` (no network calls), E2E privacy test                    |
| #36   | Done    | Freed-space reconciliation on fixtures; Trash vs freed reported separately in CLI, dashboard and history                                                |
| #37   | Done    | Coverage thresholds, `pnpm audit`, [release/checklist.md](release/checklist.md), [testing.md](testing.md)                                               |

## M07 Public release and documentation (PR #48)

| Issue | Status     | Evidence                                                                                                                                                       |
| ----- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #38   | Done       | README, FAQ, troubleshooting, architecture, safety, scanner development guides                                                                                 |
| #39   | Done       | MIT license (needs confirmation), generated THIRD_PARTY_NOTICES, `files` allowlist, `publishConfig.tag = beta`, verify-pack (14 checks)                        |
| #40   | Done       | [release/beta-plan.md](release/beta-plan.md), issue templates, PR template                                                                                     |
| #41   | Maintainer | Prepared: version 0.1.0-beta.1, CHANGELOG, [release notes](release/v0.1.0-beta.1-notes.md), publish commands. Publishing and the GitHub release need approval. |

## M08 Beta acceptance (this PR)

| Requirement                                                               | Evidence                                                                                                                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Personal discovery strictly opt-in and separate                           | `Totals.personal`, `NEVER_AUTO_SELECT_CATEGORIES`, Personal files page, `--include-personal`; tests in `m05-discovery.test.ts`, `cli.test.ts`, E2E |
| Never auto-select personal, backups, app data, credentials, model weights | `packages/safety/src/policy.ts`; checked again on real data by `macos-acceptance.mjs`                                                              |
| Trash vs actually freed space                                             | `ExecutionReport.breakdown`; CLI report, dashboard result, history; `freed-space.test.ts`                                                          |
| Every dashboard feature wired to real functionality                       | Each `api.ts` call maps to a server route; each Settings field is used by the engine                                                               |
| Visual review                                                             | Playwright screenshots in `docs/screenshots` (light, dark, phone)                                                                                  |
| macOS checklist and smoke script                                          | [release/macos-acceptance.md](release/macos-acceptance.md), `scripts/macos-acceptance.mjs`                                                         |
| Tarball verified outside the workspace                                    | `pnpm test:pack` and the acceptance script install into a temp prefix                                                                              |
| Local run commands before publication                                     | [local-run.md](local-run.md)                                                                                                                       |

## Pre-release remediation (PR on top of #49)

| Finding / requirement                             | Evidence                                                                                                                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1 native cleanup isolation (release blocker)     | `packages/cleanup/src/native.ts`, `PlatformAdapter.isolatedHome`, `withIsolatedHome`; `tests/security/native-isolation.test.ts`; `--isolation-test` |
| F2 treemap colours, contrast, themes, legend      | `apps/dashboard/src/components/StorageTreemap.tsx`, `FAMILIES` in `format.ts`; screenshots                                                          |
| F3 stale selection after cleanup                  | `reconcileScanAfterCleanup` (core), `App.reconcileLastScan`, `applyExecution` (dashboard); `selection-sync.test.ts`, E2E                            |
| F4 path privacy                                   | `redactPath` (contracts), `Settings.privacyMode`, `useDisplayPath`, redacted export; `path-privacy.test.ts`, `server.test.ts`, E2E                  |
| File explorer (directories, hidden files, states) | `packages/app/src/browse.ts`, `packages/safety/src/browse.ts`, `/api/fs/*`, `FileBrowser.tsx`; `explorer.test.ts`, E2E                              |
