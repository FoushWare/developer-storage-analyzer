# Product vision (M00 · #2)

## Problem

Developer Macs fill up with regenerable data: `node_modules`, package-manager stores, Xcode DerivedData, simulator runtimes, Docker layers, Python environments and, increasingly, multi-gigabyte AI model weights. Generic cleaners do not understand these, and ad-hoc `rm -rf` scripts are dangerous: they ignore lockfiles, hard links, shared stores and the difference between a cache and someone's work.

## Vision

A local-first, transparent tool that explains _what_ is using space, _why_ it exists, _whether it can be regenerated_, and _what it would cost to remove it_, and only then helps remove the parts the developer explicitly approves.

## Personas

| Persona                             | Situation                                                | Needs                                                   |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| Disk-pressure developer             | 256/512 GB MacBook, "disk almost full" warning mid-build | Fast answer to "what can I safely remove right now"     |
| Upgrade-readiness developer         | Needs 30 GB free for a macOS/Xcode update                | Accurate reclaimable estimates and measured recovery    |
| Polyglot / monorepo maintainer      | Dozens of JS/Rust/Python projects                        | Per-project breakdown, regeneration commands            |
| AI tinkerer                         | Ollama / Hugging Face models                             | Visibility of model weights without accidental deletion |
| Cautious / security-minded engineer | Distrusts cleaners                                       | Dry-run, evidence, no network, no sudo, auditable plans |

## MVP scope

- Read-only scan is the default action; nothing is deleted because the tool was launched.
- CLI and local dashboard over one engine.
- Scanner families: Node/JS, package caches, Python, JVM, Rust, Go, Ruby, Xcode, Homebrew, IDEs, Android, Docker, AI tools.
- Plan-based cleanup with dry-run, explicit approval, revalidation, Trash by default.
- Local history and settings. No accounts, no cloud, no telemetry.

## Non-goals

- Guaranteeing an amount of free space. Estimates are labelled as estimates; measured recovery is reported separately with caveats (Trash, APFS snapshots, purgeable space).
- System-wide "one-click clean", RAM "optimisation", malware scanning or app uninstalling.
- Requiring `sudo`, Full Disk Access, or touching system directories.
- Inferring a project is abandoned from timestamps alone.
- Linux/Windows support in v1 (architecture allows it; Linux runs as _experimental_, Windows is rejected with a clear message).

## Measurable outcomes

- Scan of a typical developer home completes without blocking the UI and can be cancelled within ~1 s.
- Zero deletions outside an approved plan (enforced by tests).
- Every candidate shows risk, reason, evidence and a regeneration instruction.
- Reported totals never double count (hard links and nested candidates).

## Error, unsupported-platform and permission paths

| Situation                     | Behaviour                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| Windows                       | CLI exits with code 3 and an "unsupported platform" message                              |
| Linux                         | Runs with an "experimental, unverified" banner; macOS-only scanners report `unsupported` |
| Permission denied             | Warning per path; size marked `partial`; scan continues                                  |
| Tool missing (docker, ollama) | Scanner status `unavailable` with reason                                                 |
