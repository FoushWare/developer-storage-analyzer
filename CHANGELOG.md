# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.6.0] - 2026-12-31

- Explore storage across six categories and review candidates from the bottom bar even with an empty selection.
- Show alternate homes, incomplete coverage, separate manual review sizes and measured recovery.
- Find local project markers beyond configured artifact roots. Inspect metadata read-only. Whole-project removal is disabled because local evidence cannot verify a backup.

## [0.5.5] - 2026-12-30

- Replace the guided sequence with independent Overview actions. Compare inventoried developer storage and eligible developer savings side by side.
- Clarify incomplete scans and show how many items outside developer categories are included in global review.

## [0.5.4] - 2026-12-30

- Guide Trash and candidate review independently with pausable hints, Finder preview and remeasurement on return.

## [0.5.3] - 2026-12-30

- Separate current free space, measured Trash, and estimated free space after manually emptying Trash. Review in Finder and refresh measurements on demand.
- Group project output, developer tools, other opportunities and personal files for review. Exclude Trash targets from cleanup and count nested project candidates once.

## [0.5.2] - 2026-12-30

- Show cleanup progress and a shorter result notice with optional macOS Trash and restart dialog actions.
- Show project savings, scan additional project folders on request and sort by oldest modification.

## [0.5.1] - 2026-12-30

Scan Journey, Visual Explorer and Actionable Storage Metrics (milestone 12, #133–#138), targeting the npm `latest` dist-tag. This is the final planned feature release: the project now enters maintenance mode. It combines the 0.5.1-beta.1 and 0.5.1-beta.2 review candidates (never published; 0.5.1-beta.1 is listed below) and the restart notice from PR #139. No change to safety rules, risk levels, cleanup methods or permissions. Upgrading from 0.5.0 keeps settings, history and the data folder. Release notes: `docs/release/v0.5.1-notes.md`.

### Added (actionable storage metrics)

- Inspect developer and media categories directly from Overview and choose scan folders. Project suggestions use the last inventory and require explicit selection.

- **Every cleanup figure opens what it is made of.** Overview: Analyzed opens the Explorer and Potential savings its opportunities; a row under the figures shows Recommended (recommended items only), Selected (the Cleanup page), Recovered (History; measured, with what went to the Trash shown apart) and Trash. The Scan results figures open the same places.
- **Potential savings by category**: each category with its icon and colour, a proportional bar, reclaimable size, number of items, how many are recommended, the cleanup method and the risk mix. A category opens its items with selection, Details and Reveal, Select the recommended items, and Show in the list. Large personal files and unused apps are linked apart, never counted in the estimate.
- **Largest cleanup opportunities** on the Overview, from the same rule, each opening its category in the Explorer.

### Changed

- **One Potential savings figure.** The Overview KPI, the Scan results, the Explorer and the CLI totals now use one rule: the reclaimable space of every cleanup opportunity (eligible, not a personal file), each counted once. Recommended cleanup is always part of it. "Estimated reclaimable" is now called Potential savings everywhere, in English and Arabic.
- **Potential savings opens its breakdown.** Clicking the card on the Overview or the Scan results opens the Explorer on the cleanup opportunities with a breakdown: Recommended (low-risk items that go to the Trash and can be rebuilt) and Your choice, grouped by reason (higher risk, cleaned by a tool or deleted, shares files with other folders, left to you).
- **Restarting is optional.** The cleanup notice is titled "Cleanup finished" and says that restarting only refreshes what other apps show, does not free more space and does not empty the Trash.
- README screenshots retaken with the final design (Scan modes, Scan results, Explorer treemap, Potential savings breakdown, Arabic Explorer).

### Changed (final polish)

- **Scan issues told apart, the same in the CLI and the dashboard.** Locations that could not be read (permission denied, each counted once even when a scanner and the inventory both report it), locations skipped on purpose, failed scanners and scanner warnings are listed separately and never added into one "warnings" number. The CLI says "partial" and "Not complete: …" with the dashboard's terms, and "potential savings (estimate)".
- **Arabic numbers agree with their nouns** (for example "266 ملفًا شخصيًا كبيرًا"): every counted phrase has the Arabic plural forms chosen by the locale's plural rules (one, two, few, many, other).
- **Arabic item names**: generic words in scanner item names are translated ("سجلات المحاكي", "ذاكرة Corepack المؤقتة"); technology names, commands, paths and file names stay unchanged.

### Fixed

- Cleanup opportunities no longer list items or categories that save nothing (0 B reclaimable, for example files shared with other folders); they stay in the storage inventory and the candidate list.
- The Overview figures row no longer cuts off long hints (for example the Trash without Extended Storage Access) from 1440 px down to 768 px, in English and Arabic.
- Potential savings and Recommended cleanup could disagree: the Scan page hint counted personal files, the recommended figure used a different rule, and the same total had two names.
- Overview storage map bars were empty (the bar was forced to a block element and lost its fill).
- The "Not analyzed" part of the disk bar lost its stripes and looked like developer storage (found on the Mac).
- The Scan page guidance end-to-end test failed intermittently on master: a mocked response was disposed while the browser context closed.
- Release gate: the lazy list chunk was renamed to `VirtualWindow` so it matches the package chunk rule.

## [0.5.1-beta.1] - review candidate, not published (included in 0.5.1)

Scan Journey & Visual Explorer (milestone 12, #133–#138). Review candidate only: not published, no tag. No change to safety rules, risk levels, cleanup or permissions; report-only storage never becomes a cleanup candidate. Release notes draft: `docs/release/v0.5.1-beta.1-notes.md`.

### Added

- **Scan page driven by the scan's state**: Ready (four modes: Smart Scan, recommended; Developer Scan; Media Scan; Full Disk Scan, with icons, a short description and expected time; one Start button; locations, categories, exclusions and advanced settings folded into Advanced options), Scanning (a focused view with current activity, storage found so far, elapsed time, files and folders, categories and Cancel; no percentage), Finished (outcome, total analyzed, estimated reclaimable, recommended cleanup, Trash, largest categories, a one-line coverage indicator and Explore my storage / Review cleanup candidates / View Overview; the technical report one click away). The page moves to the results by itself (#134, #135).
- **Visual Storage Explorer**: a proportional treemap and a virtualized list, breadcrumbs, drill-down by category and folder, search, category and size filters, sort by size, name or modified date, details with local previews, Reveal in Finder and Copy path, small categories grouped with an option to expand, and separate scopes for All storage, Cleanup candidates, Protected and report-only, Trash and Browse disk (#136).
- **Trash** shown with its measured size, a note that it still uses disk space and Reveal; never a cleanup candidate and never emptied (#137).
- **Extended Storage Access journey**: once macOS allows access the dialog says it in one line, turns it on and offers Scan now or Later; instructions stay folded away. After the next Smart Scan the results compare before and after for the same scope only (analyzed before and after, additional storage, Trash, newly readable locations, remaining limits) (#133).
- Scan history keeps a small coverage summary per scan so compatible scans can be compared.

### Changed

- One set of terms in English and Arabic: Total analyzed, Recognized items, Estimated reclaimable, Recommended cleanup, Recovered. Scan modes are named Smart Scan, Developer Scan, Media Scan and Full Disk Scan in the dashboard and the CLI.
- "Partial" now names its reason: locations that could not be read, scanner errors, cancellation, and locations skipped by design (exclusions, protected app data, extended access off) are counted separately (#135).
- Inventory keeps folders from 20 MB (was 50 MB) and each folder's largest categories, so the Explorer can drill deeper.

### Fixed

- Category bars all looked the same size (the bar fill had no colour).
- Horizontal overflow and a squeezed sidebar while scanning.
- The Explorer showed "No scan results" while the first scan was running.
- Treemap labels met WCAG AA contrast on every category colour.

### Added (restart notice, from PR #139)

- **Cleanup finished notice**: after a cleanup or app removal that changed something, a short dialog says the cleanup is done and that some apps may keep showing the old free space for a while. Restarting is presented as optional and only refreshes what apps display; it does not free more space. When items went to the Trash it says they still use space until the Trash is emptied in Finder, and that restarting doesn't empty it. Dry runs and cleanups where nothing succeeded show no dialog. Nothing is restarted or emptied automatically.

## [0.5.0] - 2026-12-15

Comprehensive Storage Discovery & Accuracy (milestone 11, #123–#130), published under the npm `latest` dist-tag. No change to safety rules, risk levels or cleanup. Upgrading from 0.4.0 keeps settings, history and the data folder; the automatic scan becomes the deep storage scan. Release notes: `docs/release/v0.5.0-notes.md`.

### Added

- **Deep storage scan** (`--mode full`, the default automatic scan): besides developer storage and media, a read-only inventory of every accessible file in the home folder, including hidden folders, `~/Library` and the Trash, each file counted once (#124, #125).
- **Full disk analysis** (`--mode disk`): the deep scan plus accessible storage on the rest of the startup data volume. One filesystem, no administrator rights, protected folders reported, never bypassed (#124).
- **Storage classification**: 27 mutually exclusive categories (Trash, applications, dependencies, package caches, build outputs, Git, AI models, containers, VMs, device backups, developer tools, logs, caches, app data, videos, audio, images, screenshots, archives, disk images, installers, documents, production media with source/output/intermediate roles, downloads, project files, other) (#126).
- **Scan coverage** on the Overview and in the Scan report: scan mode, discovered of used (approximate ratio), used but not attributed, Trash, protected & report-only, folders not analysed with reasons, cloud-only files, Full Disk Access guidance naming the host app, and a deep scan / full disk entry point when coverage is low (#127, #128).
- **Explorer → Storage**: views (all, developer, personal, applications, media & production, protected & report-only), categories, folder tree with breadcrumbs, largest files with filters, Reveal in Finder (#129).
- Settings: extra locations for the deep scan; opt-in for other apps' data containers.
- **Simpler Overview**: the startup disk card carries a compact coverage line (analysed of used, a Partial marker, Scan details) and the Extended Storage Access switch; three figures (Available, Analyzed, Potential savings); the storage map "Where is your storage going?" with group icons and percentages next to Recommended cleanup, above the fold. Detailed accounting (unattributed storage, Trash, protected items, skipped folders, cloud files, size definitions) moved to the Scan page. Shorter English and Arabic copy on every page; long notes became tooltips; scanner categories fold away when all are ticked.
- `scripts/diagnostics/storage-gap.mjs` and `deep-scan-summary.mjs`: read-only, aggregate-only diagnostics for storage reconciliation.
- Live "storage measured so far" while the inventory runs (files, folders, files per second, unreadable folders, top categories).
- **Extended Storage Access** (macOS, optional): a switch in the coverage card, Scan page and Settings. Off by default: locations macOS protects with Full Disk Access (Trash, Mail, Messages, Safari, …) are not tried and are reported as needing extended access. Turning it on opens a short setup (why, what it allows, which app to allow, restart note); System Settings opens only on a click; the switch shows "on" only after a read-only access check (`GET /api/access`, opens protected folders without listing them) confirms it. Turning it off restricts later scans and explains that the macOS permission is removed in System Settings.
- Host app detection for the permission: Terminal, iTerm, VS Code and editors built on it (Cursor, Windsurf), Warp, Ghostty, WezTerm, JetBrains IDEs, Claude; disagreeing signals are reported as uncertain with generic guidance.
- Storage map shows **All storage** (the inventory, same total as the KPI and coverage card) by default for deep scans, with **Cleanup items** as a separate view.
- `DSA_INVENTORY_PROFILE=<file>`: local filesystem timing profile; `scripts/diagnostics/profile-summary.mjs` summarises it without personal folder names.

### Changed

- Performance: entries are processed in bounded chunks and folder fan-out is capped (deep scan peak memory 342–508 MB → 176–178 MB on an 8 GB M2), and the CLI uses 16 file-system threads unless `UV_THREADPOOL_SIZE` is set (deep scan 35 s → 19 s, full disk analysis 52 s → 33 s, same totals).
- Overview: no permission instruction panel or second warning panel; a compact "Limited access to some folders" line and the Extended Storage Access switch. Detailed guidance stays on the Scan page.
- Figures that count cleanup items name that scope: the Media & personal KPI shows everything measured plus the large files to review; Media & files, Applications and the scan summary say what they list versus what the deep scan measured.
- Arabic messages with a count no longer fall back to English.
- Full disk analysis is an explicit **Advanced** action in the Rescan menu and the Scan page, never the default and never remembered as the next default.
- "Discovered" is now a measurement of storage for deep and full disk scans; quick developer scans say they are targeted. "Full storage scan" is renamed **Deep storage scan**; "Developer" is **Quick developer scan**.

### Safety

- Inventory results are report-only: nothing from them is selectable or preselected. Cleanup rules, risk levels and the review are unchanged.

## [0.4.0] - 2026-12-14

First stable 0.4.0, published under the npm `latest` dist-tag. It contains everything from 0.4.0-beta.1 and 0.4.0-beta.2 below, plus the dashboard redesign, a full storage scan by default and a read-only app icon endpoint. No change to safety rules, risk levels or cleanup. Upgrading from 0.3.0 keeps your settings, history and data folder; the automatic scan becomes a full storage scan unless you turn that off in Settings. Release notes: `docs/release/v0.4.0-notes.md`.

### Upgrade notes

- The dashboard's automatic scan now also lists large media and personal files in Downloads, Desktop, Documents, Movies, Pictures and Music (names and sizes only, never selected, Trash-only). On macOS the first scan may show one permission prompt per protected folder; declining is fine and the scan continues without it.
- `autoScanIncludeMedia` from 0.4.0-beta.2 is ignored; turn off **Settings → Personal files → Full storage scan** for a developer-only automatic scan (stored as `launchScanMode`: `full` or `developer`).

### Changed

- **New dashboard design** (#115–#121): one design system (dark-first with a matching light theme), a grouped sidebar with icons and disk status that collapses to icons, page headers with their actions, and a cleanup bar that always sits at the bottom of the window without covering content.
- **Overview** is a command center: disk card, Available / Discovered / Media & personal / Est. reclaimable / Selected / Recovered (measured) kept apart, storage map, recommended cleanup, media, largest consumers, risk and recent activity.
- **Scan** shows every category as a visible tick with Select all / Deselect all; a category whose scanners are all off in Settings is unticked and disabled instead of looking selected.
- **Explorer** has a category rail, a compact toolbar, breadcrumbs and a details drawer; **Projects** has list and grid views with technology marks and expandable details; **Media & files** has a kind rail, a Filters toggle and a preview drawer; **Applications** has filter tiles, list/grid and each app's own icon (read from its bundle; a letter tile when there is none); **Duplicates** shows groups of copies side by side (still report-only); **Cleanup** shows Review → Confirm → Results with results first; **History** leads with figures and the growth chart; **Settings** is split into sections with a save bar and a warning before leaving unsaved changes.

- **Full storage scan by default.** The dashboard's automatic scan and **Rescan** now cover developer storage plus large media and personal files in the media locations (default Downloads, Desktop, Documents, Movies, Pictures and Music). `dsa dashboard` prints the scope before the browser opens. Developer only and Media & personal only stay in the Rescan menu and on the Scan page; Settings can make the automatic scan developer-only (`launchScanMode`, replacing the `autoScanIncludeMedia` opt-in, which is now ignored). Read-only as before: personal files are never selected for you and only go to the Trash. App libraries (Photos, Music, iMovie…) are never entered.
- **Overview simplified** (Mac UX review): the scan report left the Overview for the Scan page (**Last scan report**: outcome, coverage, warnings, scope and scanner status). The Overview shows one status line under its title (kind of scan, duration, age, warnings when partial, View report) and puts the disk, figures, storage map and recommended cleanup first.
- **Media on the Overview**: a Media & personal files figure, a breakdown by type with sizes, counts and bars (each opening Media & files filtered to that type), and the largest personal files. Largest storage consumers now include personal files, each item counted once.
- **Global header** on every page with English / العربية, System / Light / Dark, privacy mode and Settings; the sidebar keeps navigation and disk status.

### Fixed

- From the Mac review: Arabic theme buttons failed the accessibility check (the sidebar switch now offers System / Light / Dark like Settings); the Explorer table no longer overflows at 1280–1440 px; the Settings save bar only floats when there are unsaved changes; English plurals ("1 item", "1 action"); one amber banner for a partial scan; Duplicates explains what to do before the first search; fewer repeated Review buttons.
- Text and primary buttons that failed WCAG AA contrast, and storage-map buttons whose spoken name did not include their visible label. An automated accessibility check (axe) now covers every page in English and Arabic, dark and light.

## [0.4.0-beta.2] - 2026-12-14

Fixes pages stuck on "Loading…" in 0.4.0-beta.1 and makes clear what a scan covered. Published with the npm `beta` dist-tag.

### Fixed

- **Pages stuck on "Loading…" with several dashboard tabs open** (#109). Every tab kept its own live-update connection, and browsers allow 6 connections to one host, so with 6 tabs the pages loaded on demand since 0.4.0 waited forever. All tabs of a browser now share one connection (one tab holds it, a hidden tab gives it up), pages are fetched in the background after the first screen, and a page that fails or takes over 10 seconds shows Retry and Reload instead of an endless "Loading…" or a blank screen. Retry downloads the page again even though browsers keep refusing a page address that failed once.
- **Old scan details coming back** (#112): every scan gets a fresh progress panel; events from another or a finished scan are ignored. The previous results stay visible, read-only and dimmed, until the new ones replace them.
- **Media & files said "No large media files found" when media was never scanned** (#111): it now says it has not been scanned yet, lists the folders, and offers the scan.

### Added

- **Scan summary** after every scan (#110): what was scanned (projects by technology, and each storage group with its items and size), what was scanned but empty, and what was not scanned and why, including media and personal files, with **Scan media & personal files too**.
- **Rescan menu** (#110): Developer only, Media & personal, Full scan, or the Scan page for other folders and options.
- **Include media in the automatic scan** (#110): an explicit opt-in on the summary and in Settings, off by default. Only the media scanner joins, over your media locations; personal files are never selected for you and only go to the Trash.
- Scan progress shows the scan's steps (done, in progress, not started) and what this scan found so far; page skeletons while loading (#113).

## [0.4.0-beta.1] - 2026-12-14

Storage UX redesign and media management (milestone "Storage UX Redesign & Media Management"). Published with the npm `beta` dist-tag once approved; `latest` stays 0.3.0. Design notes, acceptance criteria and measurements: `docs/product/storage-ux-redesign.md`.

### Added

- **Storage overview** (#101): disk capacity, used and available space next to discovered, reclaimable, selected and recovered space, and a disk bar that keeps "used, not analysed" apart from what the scan found.
- **Interactive storage map** (#101): a sunburst of families, categories and items with breadcrumbs, a back control, hover details, a synced list and tri-state group checkboxes. Report-only and protected items are hatched or grey; groups never select personal files or high-risk items.
- **Persistent selection bar** (#102): count, estimate, categories and personal files on every page, with Clear, a list to remove single items, and a notice when a newer scan dropped selected items.
- **Cleanup review dialog** (#103): one dialog before every cleanup with the plan's items, estimate, categories, method (Move to Trash recommended, and why the space is freed only when the Trash is emptied), risk summary, item list, warnings and a dry run. Permanent deletion needs DELETE typed inside the dialog. Keyboard and screen-reader friendly (focus trap, Escape, focus restore), right to left in Arabic, one submit per click.
- **Media & files** (#104, #105, #106) replaces the Personal files page: videos, screen recordings, photos, screenshots, audio, documents, archives, installers and disk images, and other large files in the folders you choose; grid and list views; search, size, format, modified, folder, duplicate and selection filters; five sorts; local previews of images, video and audio; Reveal, Open with the default app (never for installers or archives) and Copy path; exact duplicates from the duplicate search.
- **Scan modes** (#104): Developer, Media & Personal (opt-in, only the chosen media locations) and Full, on the Scan page and as `dsa scan --mode developer|media|full`. Media locations are saved in Settings.
- Measurement scripts: `scripts/measure-footprint.mjs`, `scripts/measure-media-ui.mjs`, and `scripts/benchmark.mjs --media N`.

### Changed

- The `large-files` scanner is now **Media & large files**: media and documents from 1 MB (configurable), archives and installers from 10 MB, other files from 100 MB, up to 10,000 results, ten levels deep, in the authorised media locations. Without media locations it keeps the 0.3.0 folders.
- Cleanup no longer has an inline typed confirmation: the Cleanup page opens the review dialog.
- Pages other than Overview, Scan and Cleanup load on first visit: the first screen downloads about half the JavaScript of 0.3.0.
- The read-only duplicate search accepts personal media folders such as Downloads or Pictures (still never `/`, Library or system locations).

### Security

- Media previews stream by candidate id only, never by path, after re-checking the file (no links, same real path), with a sandboxing Content-Security-Policy, `nosniff` and byte ranges. Only image, video and audio formats are served; SVG, HTML and PDF never are. Thumbnails are made in the browser and kept in memory only.

## [0.3.0] - 2026-12-12

First stable release, published under the npm `latest` dist-tag: `npx developer-storage-analyzer` and `npm install -g developer-storage-analyzer` (command `dsa`) need no tag. It contains exactly the features of 0.3.0-beta.1; no new features.

### Changed

- README, install guide, local-run guide, compatibility notes and release checklist use tag-free install commands, and beta-only wording is gone. The compatibility limits are unchanged: verified on one Apple M2 with macOS 26.6.2 only; Linux experimental; Windows experimental and read-only; CLI in English only.
- Messages that said "in this beta" now say "in this version" (Windows cleanup refusal, disabled `docker container prune` and `ollama rm`). Behaviour is unchanged.
- Release gate: a `latest` release must not carry `publishConfig.tag = beta`, so a stable publish cannot inherit the beta tag.
- Removed the stale known issue about the progress panel staying on "Starting" from the README (fixed in 0.1.0-beta.2).

## [0.3.0-beta.1] - 2026-12-12

Feature beta: browser caches, a first read-only Windows build, and clearer app usage when Spotlight has no records. Published with the npm `beta` dist-tag.

### Added

- **Browser caches** (#86, opt-in): Chrome (Beta, Dev, Canary), Chromium, Edge, Brave, Arc and Firefox on macOS, Linux and Windows. Only named cache folders inside a profile are listed (HTTP cache, compiled-code cache, GPU and shader caches, Firefox `cache2`); profiles, cookies, history, logins, extensions, local storage and IndexedDB never are. Trash only, never preselected or recommended. Service worker caches, and every cache of a browser that is running, are medium risk. Links are not followed.
- **Windows, stage 1** (#66, experimental and read-only): the CLI and dashboard run on Windows instead of exiting. Scans and reports work for Node.js projects, JavaScript build outputs, JavaScript package caches and browser caches; every item is report-only, `clean` exits with code 3, and the safety guard and executor refuse any action. Audit and staged plan: `docs/platform/windows.md`. An opt-in Windows CI job runs the tests and a real read-only scan.
- **Arabic scanner texts**: scanner names, descriptions and risk policies are shown in Arabic in Settings, Personal files and Scan. The CLI stays in English.

### Fixed

- **Applications: "Last used: Unknown" explained** (#96). The inventory reads the Spotlight indexing state (`mdutil -s /`, status only) and, when indexing is off or most apps have no usage record, the page says so: Unknown means "no record", not "never used". Linked apps say that usage is not read because links are not followed. Usage is still never guessed from file dates.

## [0.2.0-beta.1] - 2026-12-12

Feature beta: compare and track storage over time, manage scan roots, find duplicates, review installed apps, use the dashboard in Arabic, and reveal any item before cleanup. Published with the npm `beta` dist-tag once approved.

### Added

- **Compare scans** (#60): History compares any two saved scans by category and project (new, gone, grew, shrank). Scope differences (folders, categories measured, unavailable scanners, partial scans) are flagged, unmeasured data is "not comparable" rather than "gone", and cleanups between the scans are listed with estimated vs measured recovery kept apart. Each history entry now keeps a compact per-category and top-40-project snapshot; older entries compare by totals only.
- **Growth trends** (#61): a local chart and table of on-disk and reclaimable size over 7/30/90 days or all time, with change per day and the categories growing most. Only complete scans of the same folders are summarised. Computed in the dashboard; nothing leaves the computer.
- **Scan root management** (#63): each root is checked when saved. Invalid, system, file and symlink roots are refused, missing and permission-denied roots are kept with guidance, and duplicates and nested roots collapse. Roots at or above home, or inside personal folders, need an explicit confirmation the first time. Cleanup rules are unchanged.
- **Duplicates** (#62): an opt-in, report-only search for identical files (size, then 64 KB prefix, then full SHA-256). Hard links count once, links are not followed, and dependency, VCS, credential and private folders are skipped. Results stay in memory and can be revealed but not selected.
- **Applications** (#67, macOS): every app in /Applications and ~/Applications with size, version, source (Apple / App Store / Homebrew / other), **Last used** and **Times opened** from Spotlight (Unknown when macOS has no record; file dates are never used), running state, and an estimate of its ~/Library data. Each app is Protected, Review yourself (with the reason and vendor instructions) or Can be removed. The inventory stays in memory and is never exported.
- **Move apps to the Trash** (#67, policy approved 2026-12-11): only apps you tick (nothing preselected), after a dry-run review and a typed confirmation. Each app is re-verified immediately before the move: same bundle, not a link, owned by you, not running, not Apple. Apps go to the Trash (Put Back restores them). No sudo, no force quit, and ~/Library data is never removed.
- **Reveal before cleanup** (#77): a Reveal in Finder / Show in File Explorer / Show in file manager button next to every cleanable item.
- **Arabic and English** (#76): a language switch with a mirrored right-to-left layout in Arabic. Paths, commands and sizes stay left-to-right. The typed confirmation word is unchanged.
- **More developer tools** (#79–#85): mobile (CocoaPods, Carthage, SwiftPM, Flutter, Expo), more languages (Composer, NuGet, conda, Deno, Hex, Haskell, Scala, Zig, ccache, Bazel…), browser and test tools (Playwright, Cypress, Puppeteer, Electron), DevOps and VMs (Terraform, Helm, minikube, Vagrant, Pulumi; report-only Podman, Colima, Lima, VirtualBox, UTM, Parallels), and design tools (Adobe Media Cache, Figma, Sketch, DaVinci Resolve), plus extended Xcode, Android, IDE and AI coverage.

### Release infrastructure

- The release smoke test installs the exact version with retries and waits for the dist-tag, so a just-published version that hasn't reached every registry edge no longer fails the run.

## [0.1.0-beta.2] - 2026-12-11

Stability and release-infrastructure update. Published with the npm `beta` dist-tag once approved. No change to what is scanned, what is recommended, or how cleanup works.

### Fixed

- After a reload during a very fast scan, the progress panel no longer stays on "Starting · 0 · 0" (#52). A scan that is only saving its result is no longer reported as running; a new `scan-settled` event reaches every open page once the result and history entry are saved; and while the panel is shown the dashboard re-checks every 2 seconds whether the scan is still running.

### Documentation

- README: dark dashboard hero and an eight-step visual walkthrough (auto scan, recommended cleanup, item details, storage map, files and folders, projects, cleanup preview, history) (#56). The nine screenshots (about 380 KB, lossless WebP, synthetic demo data with Privacy Mode on) ship in the package under `docs/images/readme/`, and the packaged README loads them from jsDelivr's mirror of the same npm version, so they render on npmjs.com while the repository is private. No change to the CLI or dashboard.
- Backlog reconciliation of the original issues against the shipped beta (#59): `docs/release/backlog-reconciliation.md`.

### Release and testing infrastructure

- The macOS acceptance script installs the tarball with its own npm cache (`--cache`, `--offline`) and compares the complete listing of your real npm cache before and after the whole run; a packaging check runs it against a sentinel home (#57).
- Release workflow (#58): token-free OIDC publishing by default (the bootstrap token is used only when a run asks for it); a tested package gate (`scripts/check-release-package.mjs`) that also requires README images to be pinned to the released version and shipped; a check that a prerelease never moves `latest`; an anonymous check that README images load after publishing; actions pinned to commit SHAs.

### Known issues

- Moving items to the real macOS Trash needs Full Disk Access for the terminal on recent macOS versions; without it the action fails with an explanation and nothing is deleted.

## [0.1.0-beta.1] - 2026-12-10

First public beta, published with the npm `beta` dist-tag. npm also pointed `latest` at it, as it does for a package's first version.

### Added (scan on launch and recommended selection)

- **Scan on launch:** opening the dashboard starts one read-only scan of the default developer locations from the Overview (configured scan roots, else conventional project folders; never the whole home), with live totals by category, Cancel (partial results kept) and Rescan. Refreshes, reconnects and other tabs join it. Opt-in personal scanners never run automatically. Setting: _Scan automatically on launch_.
- **Recommended cleanup:** only eligible, low-risk, Trash-able, regenerable items with measured, unshared sizes are preselected; personal data, app data (including caches under Application Support), AI models, runtimes, backups, Docker, tool clean commands and nested duplicates never are. Recommended and user-chosen items are labelled apart; _Select recommended_ / _Select none_; individual exclusions persist across rescans. Setting: _Preselect recommended items after a scan_.
- Overview separates storage discovered, estimated reclaimable, selected for review, moved to Trash and space actually recovered.
- `dsa dashboard --presentation`: dark theme and privacy masking for that session only (recordings).

### Fixed (final acceptance)

- A Cancel pressed while a finished scan was being saved was reported as accepted but did nothing. It is now refused (`cancelled: false`) and the result says the Cancel was not applied; the results are complete.
- Stopping the dashboard now waits for a running scan to save its result, so history is never written after shutdown.
- Saved scan locations and exclusions must be folder paths (absolute or starting with `~/`). Relative entries and patterns such as `**/x/**` are refused instead of being resolved against the folder the server started in.
- Two scan requests in the same instant could both start; the second is now rejected.
- The Cleanup page added nested selections twice in its estimate.
- A Cancel that arrives after a scan has finished is now reported on the result instead of silently doing nothing.
- When a newer scan arrives (a rescan, or a scan started in another tab), items you added to the selection yourself stay selected if they are still eligible; before, the selection fell back to the recommended items only.
- The settings fix from 0.1.0-beta.1 also keeps "Scan automatically on launch" and "Preselect recommended items" when another setting is saved.
- "Select none" and "Clear view selection" now count as deliberate exclusions, so a later scan does not preselect those recommended items again.
- A very fast scan could leave the progress panel stuck on screen when it finished before the dashboard heard about it (one remaining case after a reload is listed under Known issues).

### Known issues

- After a reload during a very fast scan, the progress panel can stay on "Starting · 0 · 0" with a Cancel button (about 3 in 40 such reloads on an Apple M2). The scan has finished and its result is saved; reload the page to see it. Fixed in 0.1.0-beta.2.
- Moving items to the real macOS Trash needs Full Disk Access for the terminal on recent macOS versions; without it the action fails with an explanation and nothing is deleted.

### Beta safety changes

- Personal-file discovery is strictly opt-in: the large-files **and** device-backups scanners are off by default. Their results appear only on a separate Personal files page (dashboard) or with `clean --include-personal` (CLI), are excluded from developer totals, are never preselected, cannot be selected in bulk and are Trash-only.
- Personal files, device backups, app leftovers, AI model weights and runtimes are never selected automatically, whatever the risk preference.
- Cleanup reports separate "moved to Trash (not freed yet)", "deleted permanently" and "cleaned by tools" from the measured change in free space. This applies to the CLI, the dashboard result, Overview and History.
- `docker container prune` and `ollama rm` are disabled in this beta (report-only, the command is shown) because their effect cannot be verified safely before macOS acceptance testing.

### Fixed

- Saving a single setting (for example with the Privacy button) reset every other setting to its default, including scan locations, exclusions and disabled scanners. Only the fields sent are changed now.
- `report --json --redact` now redacts home paths inside the cleanup history too.
- **Native cleanup isolation (release blocker F1):** with an isolated home (`DSA_HOME_DIR`, tests and fixture demos) native tools used to run against the real user's caches. Every subprocess now sees the isolated `HOME`; native adapters redirect their state into it and must prove, by asking the tool where it will act, that the location is inside it. Tools that act on shared state (`brew cleanup`, `xcrun simctl`, Docker, Ollama) are refused there. Fails closed.
- **Stale selection after cleanup (F3):** cleaned items leave the scan, the selection, totals, project summaries and the Cleanup badge. Failed, skipped and cancelled items stay selected for review. The executed plan is cleared.
- **Treemap readability (F2):** colour by storage family in a fixed, colour-blind-checked order with light and dark steps; legend, zoom, label pills with proper contrast, report-only hatching and richer tooltips.
- **Path privacy (F4):** paths are shown as `~/…`; a privacy (presentation) mode masks the home folder, user names and e-mail addresses everywhere; `--redact` and the new redacted history export use the same rules.

### Added

- **Files & folders explorer:** a read-only browser of regular and hidden files inside home and the scan roots, with breadcrumbs, Up, sorting, filtering, on-demand folder sizes, largest items, kind and modification date, Copy path, Reveal in Finder, and clear permission-denied, privacy-protected, credential, symlink and other-volume states. Only verified cleanup candidates can be selected.
- Privacy mode toggle (sidebar and Settings), redacted report export in History, "Browse files" and item details from Projects.
- `macos-acceptance.mjs --isolation-test`: proves native cleanup stays inside a throw-away home and that the real caches are unchanged.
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
