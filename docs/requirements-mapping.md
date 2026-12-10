# Requirements mapping

Maps the master product requirements to the existing GitHub milestones and issues. The existing backlog (M00–M07, issues #1–#41) is the primary execution plan; nothing was replaced. Gaps are recorded in the last section and are tracked as additions to the nearest existing milestone.

| Capability area                   | Existing milestone | Issues                              | Notes                                                                             |
| --------------------------------- | ------------------ | ----------------------------------- | --------------------------------------------------------------------------------- |
| Repository foundation             | M01                | #6                                  | pnpm workspace, strict TS, ESLint, Prettier, Vitest, CI                           |
| Shared architecture and contracts | M00, M01           | #5, #7                              | `packages/contracts` (Zod schemas), ADRs in `docs/architecture`                   |
| Storage discovery                 | M01                | #8, #9                              | `packages/core` traversal + size accounting + engine                              |
| Developer scanner implementation  | M01, M05           | #10, #28, #29, #30                  | `packages/scanners` (Node, Python, JVM, Rust, Go, Ruby, Docker, AI, runtimes)     |
| macOS scanner implementation      | M01, M05           | #10, #31, #32                       | Xcode, Homebrew, IDE, Android; app leftovers (#31); large files and backups (#32) |
| Safety and cleanup engine         | M02                | #11–#16                             | `packages/safety`, `packages/cleanup`                                             |
| CLI experience                    | M03                | #17–#20                             | `packages/cli`                                                                    |
| Local dashboard and API           | M04                | #21, #23–#27 (#22 closed duplicate) | `packages/server`, `apps/dashboard`                                               |
| History and settings              | M04 (extended)     | #23, #24                            | Not explicit in the backlog; delivered with the server/dashboard (see gaps)       |
| Security and privacy              | M00, M02, M04, M06 | #4, #16, #23, #35                   | Threat model, guard, loopback server audit                                        |
| Performance and reliability       | M01, M06           | #9, #33                             | Bounded concurrency, cancellation, benchmark script                               |
| Automated verification            | M04, M06           | #27, #33, #34, #36, #37             | Vitest, Playwright, pack test, CI                                                 |
| Documentation                     | M07                | #38, #40                            | README, guides, SECURITY, CONTRIBUTING                                            |
| npm packaging and release prep    | M03, M07           | #20, #39, #41                       | Single bundled package; publishing requires approval (#41)                        |

## Master-prompt requirements not explicit in the backlog

| Requirement                                                                                             | Placed in           | Status                |
| ------------------------------------------------------------------------------------------------------- | ------------------- | --------------------- |
| Local history (scans, plans, executed actions, measured recovery) + export/delete                       | M04 (#23/#24 scope) | Tracked in the ledger |
| Settings (roots, exclusions, scanners, risk preference, concurrency, theme, retention, auto-open, port) | M04                 | Tracked in the ledger |
| Projects explorer with per-project breakdown                                                            | M05 #28             | Implemented (M05 PR)  |
| Treemap / hierarchical visualisation                                                                    | M04 #24             | Tracked               |
| `doctor` and `report` commands, default command launches dashboard                                      | M03 #17             | Tracked               |
| Packaging test from a clean directory outside the workspace                                             | M03 #20, M07 #39    | Tracked               |
| Benchmarks on representative fixtures                                                                   | M06 #33             | Tracked               |

## Conflicts and resolutions

- **Legacy script (#1)**: the "macOS Developer Cleanup Script v7.0" is not in the repository. The audit documents every rule category named in the issue and the rules implemented here; a line-by-line audit is blocked until the script is supplied.
- **CLI `large-files` command (#17)** vs master prompt command list: large-file review is implemented as a scanner category/report rather than a separate deletion command, keeping one cleanup path.
- **Guardrail text "Planning backlog only"** in every issue body predates the implementation mandate. It is honoured as: no real cleanup, no publishing and no automatic execution, while implementation proceeds on milestone branches.
- **Duplicate #22** is already closed in favour of #21.
