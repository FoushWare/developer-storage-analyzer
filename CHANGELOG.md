# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0-beta.1] - unreleased

First public beta. Published with the npm `beta` dist-tag (not `latest`) once approved.

### Beta safety changes

- Personal-file discovery is strictly opt-in: the large-files **and** device-backups scanners are off by default. Their results appear only on a separate Personal files page (dashboard) or with `clean --include-personal` (CLI), are excluded from developer totals, are never preselected, cannot be selected in bulk and are Trash-only.
- Personal files, device backups, app leftovers, AI model weights and runtimes are never selected automatically, whatever the risk preference.
- Cleanup reports separate "moved to Trash (not freed yet)", "deleted permanently" and "cleaned by tools" from the measured change in free space. This applies to the CLI, the dashboard result, Overview and History.
- `docker container prune` and `ollama rm` are disabled in this beta (report-only, the command is shown) because their effect cannot be verified safely before macOS acceptance testing.

### Fixed

- `report --json --redact` now redacts home paths inside the cleanup history too.

### Added

- `scripts/macos-acceptance.mjs` and the [macOS acceptance procedure](docs/release/macos-acceptance.md), [local run guide](docs/local-run.md) and [coverage matrix](docs/coverage-matrix.md).

## [0.1.0] - not released

Internal release candidate, superseded by 0.1.0-beta.1.

### Added

- Read-only scan engine with logical, allocated and reclaimable sizes (hard links counted once), symlink-safe traversal and partial results on cancel.
- Scanners: Node.js projects and caches, JavaScript build outputs, Python, Gradle & Maven, Rust, Go, Ruby, Xcode & simulators, Homebrew, IDE caches, Android, Docker, AI tools & models, SDKs & runtimes, app leftovers, device backups, and opt-in large files & archives.
- Safety engine with low, medium, high and protected tiers that fails closed.
- Plan-based cleanup: immutable hash-bound plans, 15-minute expiry, separate high-risk and permanent acknowledgements, revalidation before every action, Trash by default, allowlisted native commands without a shell.
- CLI: `scan`, `clean` (with `--dry-run`), `report`, `doctor`, `dashboard`, JSON output and `--redact`.
- Local dashboard on 127.0.0.1 with one-time launch link, CSRF protection, Host/Origin validation and CSP: Overview, Scan, Explorer with treemap, Projects, Cleanup, History and Settings; light and dark themes.
- Evidence-scored discovery for old runtimes and app leftovers; personal data is Trash-only.
- Test suites: unit, integration, adversarial filesystem, server security, privacy, Playwright E2E and package verification.
