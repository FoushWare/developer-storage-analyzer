# ADR-0007: Evidence-scored discovery, opt-in scanners and personal data

Status: accepted (2026-12-09)

## Context

M05 adds discovery where "is this unused?" cannot be known for certain: old runtime versions (#29), leftovers of uninstalled apps (#31) and the user's own large files and backups (#32).

## Decisions

1. **Refine phase.** Scanners may define `refine(own, ctx)`, which runs after project discovery with the detected project roots. The runtime scanner uses it to read version pin files (`.nvmrc`, `.node-version`, `.python-version`, `.java-version`, `rust-toolchain[.toml]`, `.tool-versions`).
2. **Small metadata reads.** ADR-0003 is extended: besides `.gitignore`, the tool may read these pin files (≤1 KB), version-manager defaults (`~/.nvm/alias/default`, `~/.pyenv/version`, `~/.rustup/settings.toml`, ≤4 KB) and `Contents/Info.plist` of installed apps (≤256 KB, bundle id only). All are opened with `O_NOFOLLOW` through `readSmallText`. Binary plists go through `plutil -extract CFBundleIdentifier raw` (execFile, no shell). Backup contents, device names and user documents are never read.
3. **Confidence scores.** Heuristic candidates carry `confidence: { score 0–100, label }` and list every scoring reason in `evidence`. Only `high` (≥80) can make an item eligible, and those items are still high risk: never preselected, and they need the high-risk acknowledgement. Everything else is review-only (`method: none`).
4. **Opt-in scanners.** `ScannerDefinition.optIn` scanners run only when listed in `Settings.enabledScanners` or named with `--scanner`. The large-file scanner is opt-in because it lists Downloads, Desktop, Documents and Movies, which macOS protects with privacy prompts.
5. **Personal data.** `Candidate.personalData` marks the user's own files. They are never preselected, and `createPlan` refuses them in permanent mode (Trash only). Device backups are protected and report-only.

## Consequences

The safety policy is unchanged: scanners still only propose; `packages/safety` and the plan builder decide. Scores are explanations, not guarantees, and the UI says so.
