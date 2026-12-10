# ADR-0004: Plan → approve → revalidate → execute

Status: accepted (2026-12-09)

Cleanup is only possible through an immutable plan (deep-frozen, sha256 hash) built from scan candidate ids. Approval must echo the plan id and hash, acknowledge high-risk items and permanent deletion separately, and is accepted once. Each action is revalidated (policy, symlinks, inode/mtime fingerprint) immediately before execution. Default mode moves to Trash with a same-volume `rename`; permanent deletion first renames to a staging sibling and re-verifies the inode. Native tools run through allowlisted adapters. Failures are per action and never retried automatically.
