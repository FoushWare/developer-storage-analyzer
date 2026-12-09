# Threat model and cleanup safety policy (M00 · #4)

## Assets

User source code, Git history, credentials (SSH/GPG keys, cloud configs, `.env` files), personal documents/photos, databases and Docker volumes, editor state, model weights, and the integrity of the user's filesystem in general. Secondary: the list of local paths and project names (privacy).

## Trust boundaries

1. **Filesystem** (untrusted shape: symlinks, races, odd names, mounts, permission errors).
2. **Native tools** (`docker`, `npm`, `pnpm`, `brew`, `ollama`, …) whose output is parsed.
3. **Browser ↔ loopback server**: any website the user visits can send requests to `127.0.0.1`.
4. **Persisted data** (settings/history) that might be corrupted or tampered with.

## Threats and mitigations

| #   | Threat                                                       | Mitigation                                                                                                                                                                                                                                               | Where                                      |
| --- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| T1  | Deleting outside the approved scope (bug, traversal)         | Lexical policy: absolute, canonical, no `..`, inside home or configured roots, never equal to/ancestor of protected paths, never a project root                                                                                                          | `safety/policy.ts`                         |
| T2  | Symlink attack (swap target or parent for a link)            | Never follow links during scan or cleanup; `lstat` target; realpath of parent must equal lexical parent; trash uses `rename` (moves the link itself, not its target); permanent delete renames to a sibling staging name and re-checks inode before `rm` | `safety/guard.ts`, `cleanup/executor.ts`   |
| T3  | TOCTOU / stale scans                                         | Plans capture `dev`, `ino`, type and `mtime`; revalidated immediately before each action; plans expire (15 min); mismatch → skipped, never "best effort"                                                                                                 | `cleanup`                                  |
| T4  | Deleting active or valuable data                             | Risk tiers; high risk never preselected and needs explicit acknowledgement; volumes, assistant data, LM Studio, Ollama store without CLI are report-only                                                                                                 | scanners + policy                          |
| T5  | Command injection via names/paths                            | `execFile` with argument arrays, no shell; allowlisted adapter ids with fixed argv; the only parameter (Ollama model) validated by regex and must come from `ollama list`                                                                                | `cleanup/native.ts`, lint rule bans `exec` |
| T6  | Privilege escalation                                         | Never invokes `sudo`; refuses to run cleanup as root on macOS                                                                                                                                                                                            | CLI                                        |
| T7  | Malicious website drives the local API (CSRF, DNS rebinding) | Bind 127.0.0.1 only; strict Host and Origin allowlist; one-time launch token exchanged for HttpOnly SameSite=Strict cookie; CSRF header on every request; no CORS; CSP; body size limits                                                                 | `server`                                   |
| T8  | Data leakage                                                 | No network calls, telemetry or CDN; files stored 0600 in a 0700 directory; logs redact home (`~`)                                                                                                                                                        | core, server                               |
| T9  | Replay / duplicate execution                                 | Plans are immutable (frozen + sha256 hash echoed in approval) and executable once                                                                                                                                                                        | `cleanup`                                  |
| T10 | Corrupted persisted data                                     | Zod validation; corrupt files moved aside and defaults used                                                                                                                                                                                              | `core/store.ts`                            |
| T11 | Misleading recovery figures                                  | Estimated vs measured kept separate; Trash and APFS caveats always shown                                                                                                                                                                                 | report + UI                                |

## Safety invariants (tested)

1. No implicit deletion: launching, scanning, `--help`, `report` and the dashboard default view never delete.
2. Every action belongs to an approved, unexpired, unmodified plan.
3. Protected resources can never become eligible.
4. Unknown/unclassified → protected (fail closed).
5. High-risk items are never selected by default and require a distinct acknowledgement.
6. Permanent deletion requires a separate acknowledgement; Trash is the default; Trash is never emptied.
7. No `sudo`, no shell, no symlink following.

## Risk tiers

| Tier      | Meaning                                                                                | Default selection                             | Extra confirmation            |
| --------- | -------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------- |
| Low       | Regenerable cache/artefact with strong evidence                                        | Selected (conservative profile)               | No                            |
| Medium    | Regenerable but costly or with weaker evidence                                         | Not selected (selected in _balanced_ profile) | No                            |
| High      | Valuable or hard to regenerate (archives, models, workspace state, stopped containers) | Never                                         | Yes, explicit acknowledgement |
| Protected | Must not be removed by this tool                                                       | Not selectable                                | Not possible                  |

## Recovery strategy

Trash by default (`~/.Trash` via same-volume `rename`). Cross-volume moves are refused rather than copied. Permanent deletion cannot be undone and is labelled as such. Native tool cleanups (Docker, npm, …) are irreversible and say so.

## Security review checklist (used for #16 / #35)

- [ ] No `exec`/shell usage; only allowlisted adapters.
- [ ] All destructive paths go through `verifyTarget`.
- [ ] Server rejects foreign Host/Origin, missing cookie, missing CSRF header.
- [ ] Tokens never logged; URLs with launch tokens printed only to the terminal of the user who started the server.
- [ ] Adversarial tests pass (symlink swap, traversal, protected paths, expired/modified plans, injection).
