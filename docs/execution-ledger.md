# Execution ledger

Persistent, resumable record of implementation progress. Update this file in every milestone PR. GitHub issue comments mirror the evidence.

## Repository baseline

| Item                       | Value                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| Remote                     | https://github.com/FoushWare/developer-storage-analyzer (private)                         |
| Default branch             | `master`                                                                                  |
| Initial state (2026-12-09) | Empty repository: no commits, no branches; 8 milestones, 41 issues (#22 closed duplicate) |
| Bootstrap commit           | `4414e8b` on `master` (README + .gitignore, pushed with maintainer approval)              |

## Branch strategy

Stacked milestone branches, each with a PR targeting the previous milestone branch (first targets `master`). Nothing is merged without the maintainer.

| Milestone | Branch                             | PR  | Status    |
| --------- | ---------------------------------- | --- | --------- |
| M00 + M01 | `claude/project-thread-lj3omk`     | #42 | In review |
| M02       | `claude/m02-safety-cleanup`        | #43 | In review |
| M03       | `claude/m03-cli`                   | #44 | In review |
| M04       | `claude/m04-dashboard`             | #45 | In review |
| M05       | `claude/m05-advanced-discovery`    | #46 | In review |
| M06       | `claude/m06-testing-security`      | #47 | In review |
| M07       | `claude/m07-release-docs`          | #48 | In review |
| M08       | `claude/m08-acceptance`            | #49 | In review |
| M08 fixes | `claude/project-thread-qb6tmt`     | #50 | In review |
| Auto scan | `claude/auto-scan-smart-selection` | #51 | In review |

## Current state

- **Current milestone:** M08 beta acceptance, the release candidate for **v0.1.0-beta.1**. All implementation is done; it is waiting on the maintainer's acceptance test and approvals.
- **Coverage:** see [coverage-matrix.md](coverage-matrix.md). Every issue is either done, partial or waiting on the maintainer:
  - #1 is partial: the legacy script was never supplied.
  - #34 is partial: it needs a run on real macOS.
  - #16 and #41 need maintainer decisions.
- **M08 delivered:**
  - personal files are strictly opt-in and kept separate;
  - personal files, backups, app data, model weights and runtimes are never auto-selected;
  - Trash is reported separately from freed space;
  - `docker container prune` and `ollama rm` are disabled for the beta;
  - fixed `report --json --redact` history redaction;
  - added the Personal files page, the macOS acceptance script and procedure, the local run guide and the coverage matrix;
  - bumped the version to 0.1.0-beta.1 with `publishConfig.tag=beta`.
- **Pre-release remediation (PR #50, on top of #49):** fixed the four acceptance findings: F1 native cleanup isolation (release blocker), F2 storage map colours and contrast, F3 stale selection after cleanup, F4 path privacy mode. Added the read-only Files & folders explorer and `macos-acceptance.mjs --isolation-test`. Evidence: 188/188 unit and integration tests (non-root), 18/18 E2E, 14/14 package checks. The macOS M2 acceptance must be rerun on this build.
- **Auto scan and recommended selection (PR #51, on top of #50):** the dashboard starts one read-only scan of the default developer locations when it opens; only low-risk, Trash-able, reproducible items with measured, unshared sizes are preselected for review; `dsa dashboard --presentation` gives a dark, privacy-masked demo mode. A pre-existing bug (saving one setting reset all the others) is fixed in #50 (`8ac4ca7`) and merged into #51 (`f72dcc8`, a merge, no rebase).
- **Final native M2 acceptance (2026-12-10) of PR #51 at `f72dcc8`: PASS.** 229/229 unit and integration tests (non-root), 23/23 E2E twice, 14/14 package checks, `--isolation-test` 53 pass / 0 fail / 1 warn (Trash needs Full Disk Access). Tarball sha256 `350f4289…`. Fixture checks: one scan across reloads and tabs, 8 of 21 recommended (all low risk, Trash-only, none under Application Support), deselections kept across rescans, settings kept on a one-field save, presentation mode masks paths and disk tiles, Reveal in Finder works, cancel keeps a usable result, no cleanup ran. Real npm and Homebrew caches unchanged. Earlier M2 runs: #50 at `c1d600c` PASS, #51 at `7af1e6b` PASS. Three minor issues from that run (late cancel during save, history written after shutdown, relative settings paths) are fixed in `0af15cc`; see [release/readiness-report.md](release/readiness-report.md).
- **Final native M2 acceptance (2026-12-10) of PR #51 at `50ec909`: PASS.** 232/232 unit and integration tests in 3 runs (the server teardown failure did not recur), 23/23 E2E twice, 14/14 package checks, `--isolation-test` 53 pass / 0 fail / 1 warn (Trash needs Full Disk Access). Tarball 439,910 bytes, sha256 `6dd1daa7…3a1e`. Fixture checks a–h pass again; late cancel 0 rule violations in 4 × 24 attempts with the note shown in the browser; relative settings paths refused with `invalid-path`; Ctrl-C during a scan exits 0 with valid history 5 of 5. Real Homebrew cache unchanged; real npm cache touched only by npm's own records from the acceptance script's install step (harness issue, not the product). Two non-blocking known issues recorded in the readiness report (progress panel after a reload during a very fast scan, pre-existing; acceptance script npm cache).
- **Final release review (2026-12-10):** maintainer accepted the progress-panel issue as a known beta limitation (follow-up #52). Release docs brought up to date without code changes: CHANGELOG (scan-on-launch entries folded into 0.1.0-beta.1, known issues), README status and limitations, compatibility (M2 / macOS 26.6.2 verified; Intel, other versions and real Trash with Full Disk Access not verified), performance (real Mac scan from `dec88a6`), release notes, checklist (package-matches-tested-source check, post-merge verification, smoke test, rollback). A rebuilt tarball differs from the Mac-tested one only in README.md and CHANGELOG.md.
- **Maintainer decisions (2026-12-10):** MIT license confirmed as written; #16 cleanup policies approved as documented (permanent deletion stays opt-in per cleanup with its typed confirmation); #34 summary approved for posting; merging #42 → #51 in order with merge commits approved. npm publish, tag and GitHub release still need separate approval.
- **Stack merged (2026-12-10):** PRs #42 → #51 merged in order with merge commits; `master` at `f816f41` (tree identical to the #51 head). Master CI green; clean-clone verify, E2E and pack pass.
- **Automated release (2026-12-10):** the maintainer authorised an automated release pipeline and the publication of 0.1.0-beta.1 through it. Added `.github/workflows/release.yml` (verify → publish → GitHub tag/pre-release → read-only smoke test; OIDC with a one-time bootstrap token for the first publish) and `docs/release/automated-release.md`; removed the superseded `release-dry-run.yml`. Infrastructure only: the package contents are unchanged.
- **Verification:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm build && pnpm test:pack && pnpm test:e2e`, all green in the dev container and in CI.
- **Blockers needing the maintainer:**
  - confirm the license;
  - record the #16 approval;
  - review and merge PRs #42 to #51 in order;
  - decide on Full Disk Access (real Trash test) and Screen Recording (native footage);
  - approve the npm publish and the GitHub release.
- **Next action:** maintainer reviews the stack and decides on the approvals above.

## Release cycle 1: 0.1.0-beta.2 (label `release:0.1.0-beta.2`)

Stability and release infrastructure. Cycles run in order; cycle 2 (`release:0.2.0-beta.1`) starts only after this cycle passes its release gate.

- **Baseline:** `master` `11d69edf0c2638683212f95aaeebb4df3f7bba5e` (2026-12-10), then `191c90a` (PR #69, tag-step fix only). 0.1.0-beta.1 is on npm (`beta`, and `latest` because it was the first version), and the `v0.1.0-beta.1` tag and pre-release exist. A stray `0.0.0-stage` placeholder version exists, created outside the workflow; it is on no dist-tag.
- **Batches:** (1) #52 and #57, independent; (2) #59, docs only; (3) #58, after the beta.1 release work in PR #69; (4) #56, reusing PR #68; (5) the release-candidate PR (version bump, changelog, notes).

| Issue | PR  | Branch                                   | State                                             |
| ----- | --- | ---------------------------------------- | ------------------------------------------------- |
| #52   | #70 | `claude/beta2-52-progress-panel`         | Open; regression tests fail on master, pass on PR |
| #57   | #71 | `claude/beta2-57-harness-npm-cache`      | Open; sentinel check fails on master, passes      |
| #59   | #72 | `claude/beta2-59-backlog-reconciliation` | Open; closures proposed, need approval            |
| #56   | #68 | `claude/project-thread-2gt7s3`           | Open (README showcase)                            |
| #58   | #73 | `claude/beta2-58-release-hardening`      | Open; merge after #68                             |
| RC    | RC  | `claude/beta2-release-candidate`         | Version 0.1.0-beta.2, changelog, notes            |

- **Merge order:** #70 → #71 → #72 → #68 → #73 → the release-candidate PR, all with merge commits. The release-candidate branch already merges them in that order (no conflicts), so `master` after the last merge has the same tree as the release-candidate head.
- **Maintainer actions:** configure npm trusted publishing (see `docs/release/automated-release.md`), then delete the `NPM_TOKEN` secret and revoke the token. Until then a publish needs `npm_auth=bootstrap-token`.
- **Next action:** native M2 acceptance of the release-candidate tarball, then the release approval gate.

## Release cycle 2: 0.2.0-beta.1 (label `release:0.2.0-beta.1`)

- **Baseline:** `master` `d3fe62b` after 0.1.0-beta.2 was published (2026-12-11, tag `v0.1.0-beta.2` at `aa67d37`).
- **Order (dependency-aware):** #60 → #61 (needs #60's snapshots) → #63 → #67 read-only inventory → #67 Trash removal (policy approved by the maintainer 2026-12-11) → #62. Parallel threads: #77 Reveal, #79–#85 scanner coverage, #76 Arabic/English (merged last so it covers every new string).

| Issue   | PR  | Branch                         | Notes                                    |
| ------- | --- | ------------------------------ | ---------------------------------------- |
| #60     | #78 | `claude/c2-60-scan-comparison` | Snapshots in history; compare API and UI |
| #61     | #88 | `claude/c2-61-trends`          | Stacked on #78                           |
| #63     | #90 | `claude/c2-63-scan-roots`      | Server-side consent (409)                |
| #67     | #92 | `claude/c2-67-applications`    | Read-only inventory, memory only         |
| #67     | #93 | `claude/c2-67-app-removal`     | Stacked on #92; Trash only, re-verified  |
| #62     | #94 | `claude/c2-62-duplicates`      | Report only                              |
| #77     | #87 | `claude/project-thread-gcq78p` | Other thread                             |
| #79–#85 | #89 | `claude/project-thread-98cfp5` | Other thread                             |
| #76     | #91 | `claude/project-thread-kb0sgx` | Other thread; rebased on the RC          |
| RC      | RC  | `claude/c2-release-candidate`  | Merges all of the above, version, notes  |

- **Merge plan:** the release-candidate PR merges every branch above with conflicts resolved; merging it into `master` lands all of them (each PR shows as merged).
- **Maintainer approval (2026-12-11):** merge all when every check is green, publish 0.2.0-beta.1 with the `beta` tag, and refresh the README screenshots in dark theme, English and Arabic.

## Release cycle 3: 0.3.0-beta.1 (label `release:0.3.0-beta.1`)

- **Baseline:** `master` `0529c36` after 0.2.0-beta.1 was published (2026-12-12, tag `v0.2.0-beta.1`).
- **Scope:** #96 (Spotlight-off explanation), #86 (opt-in browser caches), #66 (Windows stage 1, read-only), Arabic scanner texts. One branch with one commit per issue; the PR is the release candidate.

| Issue | Commit on `claude/project-thread-ew08ia`             | Notes                                     |
| ----- | ---------------------------------------------------- | ----------------------------------------- |
| #96   | `fix(apps): explain Unknown last-used…`              | `mdutil -s /` status only; `usageLimited` |
| #86   | `feat(scanners): opt-in browser cache…`              | Cache folders only; never preselected     |
| #66   | `feat(platform): Windows stage 1…`                   | Report only; guard and executor refuse    |
| i18n  | `feat(i18n): scanner names…`                         | Dashboard only; CLI stays English         |
| RC    | version 0.3.0-beta.1, changelog, notes, README shots |                                           |

- **Gates:** merge needs the maintainer's release approval; publishing needs a separate approval. Native M2 acceptance before the gate.
- **Published 2026-12-12:** PR #97 merged (`44db0b0`), release run 48997230403, `beta` = 0.3.0-beta.1, `latest` unchanged, tag `v0.3.0-beta.1` and GitHub pre-release.

## Stable launch: 0.3.0 (`latest`)

- **Baseline:** `master` `44db0b0` (0.3.0-beta.1). Launch readiness only: no new features.
- **Scope:** version 0.3.0 with `publishConfig.tag = latest`; tag-free install commands in README, guides, checklist and release notes; beta-only wording removed from docs and a few messages (behaviour unchanged); release gate refuses a `latest` publish that carries `publishConfig.tag = beta`.
- **Publish:** with the maintainer's pre-approval (publish only if every check passes), through `release.yml` with `dist_tag=latest` and `npm_auth=oidc`.

- **Published 2026-12-12:** 0.3.0 under `latest` (release run 49013925401, bootstrap token after the OIDC exchange failed; follow-ups #99 and #100).

## Storage UX redesign: 0.4.0-beta.1 (milestone "Storage UX Redesign & Media Management", label `release:0.4.0-beta.1`)

- **Baseline:** `master` `857b8f2` (0.3.0). Branch `claude/project-thread-3mf3q0`, draft PR. Design, acceptance criteria and measurements: [product/storage-ux-redesign.md](product/storage-ux-redesign.md).
- **Scope:** #107 audit and baselines, #101 storage overview and map, #102 persistent selection, #103 cleanup review dialog, #104 Media & Personal scan mode and Media & files page, #105 safe local previews, #106 duplicates and filters. Browser dashboard in the existing npm package only.

| Issue     | Commit                                                    | Notes                                                       |
| --------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| #107      | `chore(perf): footprint measurement script…`              | Baseline numbers and screenshots before any UI change       |
| #104 #105 | `feat(media): Media & Personal scan mode…`                | Scanner, scan modes, media locations, preview/open by id    |
| #101–#105 | `feat(dashboard): storage map, persistent selection bar…` | Overview, sunburst, selection bar, review dialog, Media     |
| #103 #106 | `test(e2e): review dialog, media page, storage map…`      | E2E rewritten for the dialog; duplicate search in Downloads |
| #107      | `docs: storage UX redesign…`                              | Docs, measurements, screenshots                             |

- **Mac acceptance 2026-12-14:** commit `18e514a` on the maintainer's M2 (8 GB, macOS 26.6.2): unit 364/364, E2E 39/39, pack 16/16, acceptance read-only 67 / isolation 73 / Trash sandbox 74 passed with 0 failures. Tarball SHA-256 `cd3d46f7…ab47`, identical to Linux. First-screen JS+CSS 970,113 → 466,206 B (−51.9%). Recommendation APPROVED. Evidence on #101–#107 and PR #108.
- **Release prep (merge approved 2026-12-14):** version 0.4.0-beta.1, `publishConfig.tag = beta`, CHANGELOG section, [release notes](release/v0.4.0-beta.1-notes.md). No code change after the Mac-tested commit.
- **Gates:** publish, tag and milestone close still need the maintainer's separate approval. `latest` stays 0.3.0.

## Loading fix and scan UX: 0.4.0-beta.2 (label `release:0.4.0-beta.2`)

- **Baseline:** `master` `a347749` (0.4.0-beta.1, published). Branch `claude/project-thread-c6w8qn`.
- **Root cause of #109** (reproduced on the published tarball): one never-ending EventSource per tab + the browser's 6-connections-per-host limit; with 6 tabs, lazy page chunks (new in 0.4.0) waited forever. Tests missed it because every E2E and Mac run used one tab per browser context.
- **Scope:** #109 shared live-update connection (Web Locks + BroadcastChannel, hidden tabs release it), background page warm-up, page boundary with Retry/Reload; #110 scan summary, Rescan menu, opt-in `autoScanIncludeMedia`; #111 Media "not scanned yet"; #112 per-scan progress state; #113 skeletons and error states.
- **New tests:** `tests/e2e/multi-tab.spec.ts` (8 tabs, one stream, every page in every tab; fails on 0.4.0-beta.1), `tests/e2e/scan-ux.spec.ts`, `tests/unit/live-scan.test.ts`, `tests/unit/scan-coverage.test.ts`, media opt-in in `tests/integration/auto-scan.test.ts`.
- **Linux (head 6a090de):** format, lint, typecheck OK; unit/integration 374 + 3 skipped; E2E 52/52; scan-ux + multi-tab ×3 36/36; test:pack 15/15; release package check 40 files; tarball sha256 `f1ffeca9f0121df3ced75f5cccad790b81193792d52afa022919d0e95401df28`. CI green.
- **Apple M2, macOS 26.6.2, Node 22.21.1:** first run on e32aa16 passed everything (377/377, pack 16/16, acceptance default / `--isolation-test` / `--trash-test` 0 failed, 8 real tabs: 1 live connection, every page in tab 8 in 23–72 ms) except Retry: Chromium refuses a module address that failed once, so Retry kept failing. Fixed in 6a090de (Retry imports the page under `?retry=N`; the E2E keeps the old address failing and fails on the old code). Re-run on 6a090de: 377/377, E2E 52/52, scan-ux + multi-tab ×3 39/39, pack 16/16, tarball sha256 identical to Linux, Retry passes with the old address blocked, 8 tabs share 1 connection. Evidence on the Mac: `~/DeveloperStorageAnalyzerArtifacts/v0.4.0-beta.2/rc-20261214T143606Z/` and `rc2-20261214T145226Z/`.
- **Footprint (Linux, beta.1 → beta.2):** first-screen JS 466,206 → 493,543 B (+5.9 %); lazy 550,641 → 552,767 B; first page 123 → 102 ms; idle RSS 65.6 → 65.7 MB. Mac: first page median 84 ms, server ready 110 ms.
- **Gates:** merge, publish and tag need the maintainer's separate approvals. `latest` stays 0.3.0.

## Dashboard experience redesign: 0.4.0-beta.3 (milestone 10 "Dashboard Experience Redesign (0.4.0-beta.3)", label `release:0.4.0-beta.3`)

- **Baseline:** `master` `513904b` (0.4.0-beta.2, published; registry tarball sha256 `38404c52…6de54b`). Branch `claude/project-thread-lyc0sv`, draft PR. Issues #115–#121.
- **Scope:** dashboard only. Design system, app shell and all ten pages ([plan, criteria, measurements](product/dashboard-redesign.md)). No change to scanners, safety, cleanup, server API or CLI. New dev dependency `@axe-core/playwright` only.
- **New tests:** `tests/e2e/wcag-accessibility.spec.ts` (axe, WCAG 2.1 A/AA, every page in EN/AR × dark/light; no serious or critical findings). E2E journeys updated for the new controls; new assertion that a category whose scanners are all off is never shown as selected.
- **Linux:** format, lint, typecheck OK; unit/integration 374 + 3 skipped; E2E 57/57 (incl. 8-tab multi-tab); test:pack 15/15 on the packed tarball; release package check 41 files.
- **Footprint (Linux, beta.2 → redesign):** first-screen JS+CSS 494,146 → 542,483 B (+9.8 %, gzip +12.1 KB); tarball +18.6 KB; idle RSS 66.3 → 66.4 MB; first page 116 → 122 ms; 10,000-file Media page unchanged (29 ms first card, 20 cards in DOM, 23.1 MB heap).
- **Evidence:** before/after screenshots of every page (EN/AR × dark/light) and journey videos in `/mnt/project-files/reports/dashboard-redesign-0.4.0-beta.3/` (project files) and on the PR.
- **Gates:** merge, npm publish, tag and milestone close need the maintainer's explicit approval. `latest` stays 0.3.0. Mac (M2) acceptance only with approval.
- **Mac UX review round (2026-12-14):** at the maintainer's request: Overview without the scan report (one status line in the page header, report moved to the Scan page), full storage scan by default (`launchScanMode`, scope printed by `dsa dashboard`; developer-only/media-only in the Rescan menu), media on the Overview (KPI, breakdown by type linking to filtered Media & files, largest personal files), and a global header (language, theme, privacy, Settings). New tests: `tests/unit/scan-status.test.ts`, launch-plan text, full-scan default, developer-only setting, beta.2 settings compatibility and no double counting in `tests/integration/auto-scan.test.ts`; E2E updated (57/57).

- **Stable release 0.4.0 (2026-12-14):** the maintainer accepted the redesigned UX on the Mac and approved releasing it as stable **0.4.0** under `latest` (no further beta). Version `0.4.0`, `publishConfig.tag` `latest`, changelog and [release notes](release/v0.4.0-notes.md) finalized. README rebuilt around 18 new screenshots of the final build (EN/AR, dark/light, synthetic fixture, `SHOTS_PHASE=readme` in `scripts/ux-shots`, simulated Spotlight for the demo apps); all older README images removed. The release workflow now marks a stable GitHub release as Latest explicitly. After this release the project is in **maintenance mode**: bug fixes, security, performance, compatibility and user feedback only.

## Comprehensive storage discovery (milestone 11, label `storage-discovery`)

- Branch `claude/project-thread-ixen8m`, draft PR #131. Issues #123–#130, #65. Not merged, not released.
- Root cause and real-Mac reconciliation: `docs/release/storage-discovery-report.md`; design `docs/architecture/storage-accounting.md`.
- Version 0.5.0-beta.1 candidate (not published). Mac (9b18064, warm cache): deep 18.4–18.8 s, 196–210 MB, 96.44 GB; full disk 32.1 s, 236 MB, 165.88 GB of 231.9 GB used (0.4.0: 11.70 GB).
- 2026-12-15 simplicity pass (maintainer review): disk card with compact coverage, three KPIs, "Where is your storage going?" map, details on the Scan page, shorter EN/AR copy. Linux: unit 425 + 5 skipped, E2E 63/63, pack 15/15, release check 36 files. Before/after shots in project files (`reports/storage-discovery/simplify`).
- 2026-12-15 21:55Z: maintainer approved the 0.5.0 stable release (latest). Version 0.5.0, README rebuilt with 20 new screenshots (EN/AR, dark/light, synthetic), release notes `docs/release/v0.5.0-notes.md`.

## v0.5.1 Scan Journey & Visual Explorer (milestone 12)

- Branch `claude/project-thread-vquidu`, draft PR #140, issues #133–#138. Not merged, not released.
- 0.5.1-beta.1: state-driven Scan page, visual Explorer, Trash visibility, XA journey (Mac r1 green at 1d6aa1e).
- 0.5.1-beta.2 (combined candidate, maintainer ask 2026-12-20): restart notice from PR #139 merged in (restart optional), one Potential savings rule (`savingsSummary` in `@dsa/contracts/selection`, used by the engine totals and the dashboard) with a breakdown behind the card, Overview map bar fix, Scan page guidance test fix (same as PR #132), README shots retaken. Linux: unit 444+5, E2E 69/69, pack 15/15, release check 41 files.
- 2026-12-20 actionable storage metrics (maintainer requirements): clickable cleanup figures, Potential savings by category with selectable items, largest opportunities on the Overview (`opportunityGroups`, `cleanupMetrics` in `apps/dashboard/src/storageModel.ts`). Linux: unit 452+5, E2E 72/72, pack 15/15, release check 44 files.
- 2026-12-20 final polish (maintainer): 0 B opportunities hidden, figure hints wrap (1440–768 px), Arabic plural forms for counted nouns, `scanIssues` in contracts shared by CLI and dashboard (unreadable / skipped / failed / warnings / notes), Arabic generic item names (`apps/dashboard/src/i18n/itemNames.ts`). Linux: unit 456+5, E2E 73/73.

## Decisions log

| Date       | Decision                                                                              | Reason                                                                    |
| ---------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 2026-12-09 | Bootstrap commit to `master`                                                          | Empty repo cannot host PRs; maintainer approved                           |
| 2026-12-09 | TypeScript 6.0.3 instead of 7.0.2                                                     | typescript-eslint does not support TS 7                                   |
| 2026-12-09 | Node `>=22.12`                                                                        | Node 20 EOL; Commander 15 requirement                                     |
| 2026-12-09 | Add `packages/app` composition root                                                   | Avoid duplicated orchestration between CLI and server                     |
| 2026-12-09 | MIT license proposed                                                                  | No license existed; maintainer to confirm                                 |
| 2026-12-09 | Evidence scores, opt-in scanners, personal data (ADR-0007)                            | Heuristic discovery must stay review-only unless evidence is strong       |
| 2026-12-09 | npm name `developer-storage-analyzer` unclaimed (registry 404)                        | Re-check right before publishing                                          |
| 2026-12-09 | THIRD_PARTY_NOTICES generated at build from bundled modules                           | MIT/ISC/BSD notices must ship with bundled code                           |
| 2026-12-09 | Disable `docker container prune` and `ollama rm` in the beta                          | Data-bearing; cannot be verified safely before macOS acceptance           |
| 2026-12-09 | Device backups scanner made opt-in; personal totals separate                          | Personal discovery strictly opt-in and separate (maintainer ask)          |
| 2026-12-09 | Publish beta under the npm `beta` dist-tag                                            | A prerelease must not become `latest`                                     |
| 2026-12-09 | Remediation as PR #50 stacked on #49, version unchanged                               | RC not published; keeps the milestone stack and review order intact       |
| 2026-12-09 | Native cleanup in an isolated home: confine and verify, or refuse                     | A fixture run must never touch the real caches (finding F1)               |
| 2026-12-09 | Explorer browsing is read-only; TCC and credential folders are listed, not opened     | No permission prompts, no new cleanup eligibility                         |
| 2026-12-10 | Scan on launch: one per process, default developer locations, no personal scanners    | Scanner-first UX without widening scope or duplicate scans                |
| 2026-12-10 | Recommendations: low risk + Trash-able + measured, unshared sizes only                | Preselection must never include data that may be unique or permanent      |
| 2026-12-10 | `--presentation` preset instead of a dark default for everyone                        | Dark-first demos without overriding real users' theme preferences         |
| 2026-12-10 | Settings fix backported to #50, merged into #51 (no rebase)                           | The bug must not stay in the release stack; keep history intact           |
| 2026-12-10 | README screenshots ship in the package and load from jsDelivr (version-pinned)        | Private repo: GitHub raw URLs 404 on npm; no visibility change            |
| 2026-12-10 | beta.2: release labels instead of milestones; one PR per issue; RC branch merges them | Focused reviews; the RC tree is the exact tree master will have           |
| 2026-12-10 | Release workflow defaults to OIDC; bootstrap token only on explicit request           | Token-free publishing (#58) without blocking a publish before OIDC setup  |
| 2026-12-11 | App removal: Trash only, ticked by the user, typed confirmation, re-verified (#67)    | Maintainer-approved policy; recoverable and fail-closed                   |
| 2026-12-11 | App inventory and duplicate results stay in memory, never exported                    | They list personal software and files                                     |
| 2026-12-12 | Windows stage 1 is read-only: cleanup refused in policy, guard and executor (#66)     | Recycle Bin and NTFS identity checks are unverified on real Windows       |
| 2026-12-12 | Browser caches opt-in and never preselected; running browser raises risk (#86)        | Deleting a live cache can break tabs; browsing data stays the user's pick |
| 2026-12-14 | Dashboard launch scan is a full storage scan by default (media included)              | Maintainer's UX decision; read-only, never auto-selected, Trash-only      |
| 2026-12-14 | Release the redesign as stable 0.4.0 (`latest`), then maintenance mode                | Maintainer accepted the UX on the Mac; no more features planned           |

### Maintenance — project scan coverage

On `fix/project-scan-coverage`, Overview links measured developer and media categories to Explorer and opens folder configuration. Inventory can suggest projects outside the configured roots from node_modules, .venv, .gradle and .next folders. Adding a folder requires an explicit choice. Cleanup eligibility and recommendations are unchanged.

Local verification passed with 463 unit tests, 5 actionable metrics browser tests using Chrome, type checking, lint, build and 16 packaging checks.

### Maintenance — cleanup feedback and project savings

Branch `fix/cleanup-feedback-projects`. The cleanup dialog follows execution events for the approved plan. Finder and the macOS restart confirmation are explicit actions after a successful change. Isolated test homes cannot request system actions. The project subtotal uses the same eligible outermost items as Potential savings. Users can inspect additional project roots, run a Smart Scan with those roots and sort projects by oldest modification.

Local validation uses synthetic project and cleanup fixtures and a fake system runner. Native restart and Trash actions were not executed.

For 0.5.2, local lint, formatting, type checks, build, 464 tests and 16 package checks passed. Six focused Chrome journeys passed before the manifest bump. The release gate runs the complete browser suite.

### 0.5.3 · #142

Follow-up to #143 (ee19eda). Local build, 469 tests and 11 targeted Chrome journeys passed with synthetic fixtures. Screenshots in docs/images/maintenance-142 cover cleanup progress, completion, savings groups and the Trash card in both languages and themes. Finder handoff was simulated. No real Trash or restart action was performed.

### 0.5.4 · #145 · fix/guided-cleanup-145 → master

Guided cleanup uses the existing same-volume Trash measurement, candidate policy and Finder handoff. The 6-second orbit changes copy halfway through, then rests for 12 seconds. User interaction suspends it. The details disclosure never invokes Finder by itself. Recheck on focus and after 3, 10 and 30 seconds following a requested handoff. Reduced motion and saved dismissal retain manual review.

Local synthetic evidence includes the 469-test suite, 16 package checks, scan UX, candidate review and Trash browser scenarios. See docs/images/guided-145 for fixture views. No real Finder action, emptying or restart. The PR and issue record the final CI and release runs.

### #147 · review/overview-147 → master · review only

Replaces the animated guide. Inventory counts allocated file categories, separately from deduplicated eligible developer estimates. Existing global selection and Finder confirmation remain. The 90-day bucket is a modification hint only. The inventory cannot reliably split individual SDKs, package managers or Docker resources. No new scanners or cleanup privileges.

Local evidence includes format, lint, types, 471 tests, 16 package checks and 33 focused browser cases with axe. The final fixture run also checks complete coverage without actions. See docs/images/overview-147 for the CLI dashboard before and after. Run pnpm build followed by pnpm exec playwright test overview147 --headed for an isolated review. No release or merge authorized.

Follow-up review on PR #148 (2026-12-30): distinguish targeted/partial/in-progress scan coverage from a broad completed scope in Developer potential savings. A partial empty result is not a measured zero; a broad empty result refers only to scanned locations. The developer selection estimate and count are scoped to eligible developer opportunities; the global review action explicitly counts other selected items and opens the existing confirmation journey without executing it. No scanner, cleanup policy, package version or release changes.

Linux fixture validation: 473 unit/integration/security tests, typecheck, lint, production build, 16 package checks and the focused Overview browser journey (1440px English and 390px Arabic, global mixed selection, targeted empty state and mobile review navigation) passed. Screenshots `after1440.png`, `after390.png`, `details1440.png` and `details390.png` were regenerated from the actual bundled dashboard, using disposable fixture files and Chromium 158 because the Playwright download was unavailable in this environment. The narrow details capture uses a taller viewport to show the entire panel above the fixed global selection bar. No real Finder, Trash or permanent deletion performed.

The additional browser regression run passed 23 cases (actionable metrics, scanning, Trash and accessibility setup); the dark-theme axe audit revealed insufficient contrast in the existing shared navigation selection badge, so the badge now uses the existing accessible primary fill token (white text contrast 5.67:1 in dark, 4.76:1 in light). Rebuilt and reran the focused Overview journey successfully, recapturing the actual desktop/mobile screenshots after this fix.

### 0.5.5 · #147 / #148

Maintainer approved publication after review. Coverage and shared selection refinements affect presentation only. The mobile fixture previously returned on a hash change before the cleanup view mounted. It now verifies the Arabic cleanup heading and restored selection. The bundled fixture journey passed three consecutive runs in Chrome without screenshot timing or longer timeouts. Release evidence belongs on #148 and #147.

### Overview V2 · feature/overview-cleanup-v2 → master

Base 377af90 (#148, 0.5.5). Review only. No scanner, safety policy or release changes.

1. Audited inventory accounting, project scope and recommendation eligibility. Inventory records usage across scanned roots. Cleanup requires a verified target, and automatic selection has additional exclusions. Exact causes on an individual disk require that scan's report.
2. Added four summary cards, proportional disk segments including unattributed usage, coverage and six expandable categories. Charts and detailed breakdowns remain below.
3. Added global review with individual checkboxes, protected inventory, filterable groups, paged results and on-demand directory listings. Confirmation stays separate.
4. Shared selection and per-scan dialog state survive Explorer round trips. A new scan invalidates cached listings. Search covers indexed rows only.
5. Local synthetic validation passed formatting, lint, type checking, 474 tests, production build, 16 package checks and 86 Playwright tests using installed Chrome, including multi-tab and accessibility. [Screenshots](images/overview-v2/) show English dark and Arabic light at desktop size plus Arabic mobile. Compared with the mockups, the app retains its toolbar, shows unmeasured space explicitly and uses stacked rows on narrow screens. No personal scan or real Finder cleanup tested.

Next action is PR review and CI. No version bump or publication.

### PR #149 correction · feature/overview-cleanup-v2

- Confirmed the preview used an isolated home and app data with host disk capacity. CLI and dashboard now identify isolated homes. A separate read-only full scan confirmed the difference between scoped project traversal and broader inventory. No personal paths or reports included.
- Inventory now retains checkout measurements from project markers. Review shows project and personal usage separately from the non-overlapping automatic and manual cleanup estimates. Added group selection limited to low-risk nonpersonal Trash candidates.
- Dedicated checkout preview and session-bound, single-use typed confirmation. Metadata revalidation, conservative Git boundary checks, Trash only and rescan. Generic cleanup eligibility is unchanged. Working tree, ignored files and remote sync remain unverified. No live Git command or network probe.
- Synthetic validation covered multi-GB overlap, incomplete measurements, stale and cross-session approvals, linked worktrees and fixture Trash. Local formatting, lint, types, 477 tests, production build and 16 package checks passed. Four focused browser scenarios passed after adding the mixed checkbox assertion. See [desktop and mobile captures](images/overview-v2/). CI on the PR is the final check for this revision.
- Await review before any merge, version change or trusted release.

### 0.6.0 · PR #149 release safety revision

The maintainer's [release checklist](https://github.com/FoushWare/developer-storage-analyzer/pull/149#issuecomment-8255027976) supersedes the checkout confirmation prototype above. No checkout move endpoint or approval remains. Local project inspection is metadata-only. It cannot verify backups, ignored content, remote synchronization or working tree cleanliness. Ordinary plans recheck inventory-only project boundaries and reject stale scans. Tests cover linked worktrees, private files, nested projects, measured disk changes, manual overlap and mixed selection.

Current backlog evidence for #24, #25 and #27 is in [the browser scenarios](../../tests/e2e/cleanup-v2.spec.ts) and [captures](images/overview-v2/). See [inventory](../../tests/integration/deep-scan.test.ts), [approval and measurement](../../tests/integration/cleanup.test.ts) and [accounting](../../tests/unit/cleanup-metrics.test.ts) for #9, #14, #15 and #28. This does not complete #34 or #36, verify every platform, resolve the historic workflow issues #99 and #100, or close unrelated backlog entries. See [release notes](release/v0.6.0-notes.md) for platform limits.
