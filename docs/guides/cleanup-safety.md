# Cleanup safety guide

Developer Storage Analyzer never deletes anything because it was launched or because a scan finished. Cleanup always follows the same steps, in the CLI and in the dashboard:

1. **Select** candidates. Only _low_ risk items are preselected (or _low + medium_ with the "balanced" preference). High-risk items are never preselected; protected items cannot be selected.
2. **Plan.** The selection becomes an immutable plan: each action records the exact path, its device/inode/mtime fingerprint, the method (Trash, permanent delete or a native tool command), the estimated size, consequences and regeneration instructions. Items that cannot be planned are listed with a reason. Plans expire after 15 minutes.
3. **Review and approve.** Approval must reference the plan's hash. High-risk items and permanent deletion each need their own explicit acknowledgement.
4. **Revalidate.** Immediately before each action the target is checked again: still inside approved roots, not protected, not a symbolic link, no symlinked parent, and the same inode and modification time as when planned. Anything that changed is **skipped**, never "cleaned anyway".
5. **Execute.** Default: move to Trash with a same-volume rename. Permanent deletion renames the item to a hidden sibling, re-checks its identity, then removes it without following links. Tool-managed storage (npm, pnpm, Yarn, Homebrew, Go, uv, Xcode simulators, Docker, Ollama) is cleaned only through that tool's own command from a fixed allowlist.
6. **Report.** Each action is reported as succeeded, failed, skipped, cancelled or dry-run. Failures are never retried automatically. The report keeps _estimated_ bytes and _measured_ free-space change separate.

## Trash does not free space yet

Moving to Trash is recoverable, so the space is still used until you empty the Trash yourself. This tool never empties the Trash. On recent macOS versions your terminal may need Full Disk Access to move items into `~/.Trash`; if not granted, the action fails with an explanation and nothing is deleted.

## Why measured recovery differs from the estimate

- Items in the Trash still use space.
- APFS local snapshots (Time Machine) can keep deleted blocks referenced.
- macOS may report "purgeable" space differently from `statfs`.
- Hard-linked files (pnpm) are only freed when every link is removed.
- Docker Desktop stores data in a disk image that does not shrink immediately.
- Other applications write to the disk at the same time.

## Native tools in an isolated home

When the tool runs against an isolated home (`DSA_HOME_DIR`, as in tests, fixture demos and `macos-acceptance.mjs --isolation-test`), every subprocess sees that folder as `HOME`. Native cleanup commands are confined further: npm, pnpm, Yarn, Go and uv get their cache locations redirected into the isolated home, and the tool is first asked where it will act (`npm config get cache`, `go env GOCACHE`, …). If the answer is outside the isolated home, or cannot be verified, the action is **refused** and nothing runs. `brew cleanup`, `xcrun simctl`, Docker and Ollama act on shared state that cannot be redirected, so they are always refused in an isolated home. In normal use (your real home) the tools run as documented.

## Dry run

`--dry-run` (CLI) or **Dry run** (dashboard) performs every check including revalidation and shows what would happen, without changing anything.
