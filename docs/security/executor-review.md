# Executor security review (M02 · #16)

Self-review by the implementing agent on 2026-12-09. **This is not an independent review.** Issue #16 requires a manual approval to be recorded before destructive commands are considered enabled for release.

| Check                                              | Result           | Evidence                                                                                                                         |
| -------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| All filesystem deletions go through `verifyTarget` | Pass             | `packages/cleanup/src/executor.ts` — the only `fs.rm` is in `permanentDelete`, called after `verifyTarget` and an inode re-check |
| Symlink target swap                                | Pass             | `tests/security/filesystem-adversarial.test.ts` "target replaced by a symlink"                                                   |
| Symlinked parent                                   | Pass             | "parent directory replaced by a symlink"                                                                                         |
| Inode replacement                                  | Pass             | "same-name replacement directory"                                                                                                |
| Links inside deleted trees not followed            | Pass             | "symlinks inside a deleted tree"                                                                                                 |
| Tampered plan (with and without re-hash)           | Pass             | "tampered plan" tests: protected, home, project root, `.git`, `.env`, `/etc`, `..` traversal                                     |
| Replay of an executed plan                         | Pass             | `tests/integration/cleanup.test.ts` "refuses to execute the same plan twice"                                                     |
| Expired plan / wrong hash                          | Pass             | "rejects expired plans and wrong hashes"                                                                                         |
| Stale target (mtime changed)                       | Pass             | "skips targets modified after approval"                                                                                          |
| Command injection                                  | Pass             | "only allowlisted adapters run" (prototype keys, `;`, `$()`, leading `-`, extra args)                                            |
| No Docker volume removal                           | Pass             | "no adapter removes Docker volumes"                                                                                              |
| No sudo / shell                                    | Pass             | No `sudo` in code; ESLint bans `exec`/`execSync`; runner uses `execFile` with `shell: false`                                     |
| Concurrent execution of the same plan              | Pass (by design) | Plan id is reserved in `executedPlans` before the first action                                                                   |
| Partial failures not reported as success           | Pass             | Status is `partial`/`failed` when any action fails or is skipped                                                                 |
| No automatic retries                               | Pass             | "reports native failures per action without retrying"                                                                            |
| Read-only default                                  | Pass             | Scanning cannot delete; executor requires a plan + approval                                                                      |

Open items: real-macOS verification of Trash permissions (TCC) is pending hardware access (#34/#36).
