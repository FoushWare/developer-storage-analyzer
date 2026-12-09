# Competitive research and distribution (M00 · #3)

Research date: **2026-12-09**. Sources are listed at the end; claims are limited to what those pages state.

| Tool                                                                         | Type                             | Strengths                                                                             | Gaps relative to this project                                              |
| ---------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| CleanMyMac (MacPaw), incl. CLI                                               | Paid general cleaner             | Polished UX, broad system cleaning, has published a developer cleanup guide and a CLI | General-purpose; developer artefacts not grouped by project; closed source |
| DevCleaner for Xcode                                                         | Free Mac App Store app           | Focused on Xcode DerivedData, archives, device support                                | Xcode only                                                                 |
| npkill                                                                       | npm CLI                          | Finds and deletes `node_modules` interactively                                        | JS only, no risk model, no plan/approval layer                             |
| ClearDisk, MegaCleaner, DevPowerCleanup, Dev Cache Cleaner, Dev Disk Hygiene | Newer developer-focused cleaners | Cover several dev caches                                                              | Mostly closed source / App Store, little explanation of evidence or risk   |
| Raycast "dev cache cleaner" extension                                        | Launcher extension               | Convenient                                                                            | Requires Raycast; limited scope                                            |

**Positioning**: open source, npm-distributed (`npx`), explains evidence and regeneration for each item, plan-based cleanup with revalidation, Trash by default, local dashboard with no cloud component.

## Naming and distribution

- `npm view developer-storage-analyzer` returned **404 Not Found on 2026-12-09**, so the name appears available. Availability must be re-checked immediately before publishing (#41); it is not reserved.
- Distribution: a single npm package with a `bin` entry, bundled internal workspace packages, and prebuilt dashboard assets. No global install, Electron or native modules.
- Node.js: `engines.node >=22.12.0`. Node 20 reached end of life in April 2026; Node 22 is in maintenance LTS and Node 24 is active LTS (nodejs.org release schedule). Commander 15 also requires Node >=22.12.
- License: no license existed in the repository. **MIT is proposed** (permissive, common for npm CLIs, compatible with all runtime dependencies: Commander MIT, Zod MIT, React MIT, Recharts MIT). Recorded in ADR-0006; to be confirmed by the maintainer before release.

## Sources

- https://dev.to/nixeton/cleanmymac-vs-megacleaner-why-generic-cleaners-miss-80-of-developer-bloat-2hgb
- https://github.com/bysiber/cleardisk
- https://bysiber.github.io/cleardisk/blog/mac-disk-cleaner-comparison.html
- https://apps.apple.com/app/id1388020431 (DevCleaner for Xcode)
- https://macpaw.com/how-to/mac-disk-space-developer-cleanup-guide
- https://macpaw.com/news/cleanmymac-cli
- https://www.raycast.com/Undolog/dev-cache-cleaner
- https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule
- https://nodesource.com/blog/nodejs-versions-lts-eol-outdated-release-risks
