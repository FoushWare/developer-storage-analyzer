# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - unreleased

First pre-release candidate. Not yet published to npm.

### Added

- Read-only scan engine with logical, allocated and reclaimable sizes (hard links counted once), symlink-safe traversal and partial results on cancel.
- Scanners: Node.js projects and caches, JavaScript build outputs, Python, Gradle & Maven, Rust, Go, Ruby, Xcode & simulators, Homebrew, IDE caches, Android, Docker, AI tools & models, SDKs & runtimes, app leftovers, device backups, and opt-in large files & archives.
- Safety engine with low, medium, high and protected tiers that fails closed.
- Plan-based cleanup: immutable hash-bound plans, 15-minute expiry, separate high-risk and permanent acknowledgements, revalidation before every action, Trash by default, allowlisted native commands without a shell.
- CLI: `scan`, `clean` (with `--dry-run`), `report`, `doctor`, `dashboard`, JSON output and `--redact`.
- Local dashboard on 127.0.0.1 with one-time launch link, CSRF protection, Host/Origin validation and CSP: Overview, Scan, Explorer with treemap, Projects, Cleanup, History and Settings; light and dark themes.
- Evidence-scored discovery for old runtimes and app leftovers; personal data is Trash-only.
- Test suites: unit, integration, adversarial filesystem, server security, privacy, Playwright E2E and package verification.
