# Developer Storage Analyzer

See what is filling your Mac's disk, both developer storage and your own large files, and reclaim it safely.

Developer Storage Analyzer finds `node_modules`, build outputs, package-manager caches, Docker data, Xcode and simulator files, AI models and old runtimes. It also finds the large videos, photos, recordings, documents and installers in your personal folders. For every item it explains how big it really is, why it is there, how risky it is to remove and how to get it back. It is a small npm command-line tool that also opens a local dashboard in your browser. Both use the same scan, safety and cleanup engines.

**Scans are read-only.** Nothing is removed until you review a cleanup plan and confirm it, and the default action moves items to the Trash.

![Overview in dark mode after a Smart Scan. The startup disk card shows 433.0 GB of 494.0 GB used (88%), a bar split into developer, media, personal files, applications, system, not analyzed and free, and one line: Smart Scan, Analyzed 2.0 GB of 433.0 GB used, Partial, Analyze the whole disk, Scan details and the Extended Storage Access switch, off. Three figures follow: Available 61.0 GB, Analyzed 2.0 GB and Potential savings 650.3 MB with 349.4 MB recommended, then a row of four figures that each open their page: Recommended 349.4 MB, Selected 349.4 MB, Recovered (no cleanup yet) and Trash. Below, "Where is your storage going?" shows a ring chart and bars for personal files, developer, media, applications, system and other files, next to Recommended cleanup: 349.4 MB in 9 low-risk items and a Review 9 selected button.](docs/images/readme/overview-en.webp)

<sub>Every screenshot shows version 0.5.1 on a synthetic demo home folder: the files, apps, sizes and dates are demo data, not real savings.</sub>

## Install and run

Requires Node.js 22.12 or newer. No sudo.

```sh
npx developer-storage-analyzer          # opens the dashboard and starts a read-only Smart Scan
```

Or install it globally, then use `dsa` (or the full name `developer-storage-analyzer`):

```sh
npm install -g developer-storage-analyzer
dsa                                     # opens the dashboard
dsa --version
```

## Quick start

```sh
dsa dashboard                             # local dashboard on 127.0.0.1 (same as plain `dsa`)
dsa scan                                  # read-only terminal report of developer storage
dsa scan --mode full                      # Smart Scan: everything in your home folder
dsa scan --mode disk                      # Full Disk Scan: also apps and shared folders
dsa scan --path ~/Projects --verbose      # every item with its reason and how to regenerate it
dsa scan --json --redact > scan.json      # machine-readable, home path replaced with ~
dsa clean --dry-run                       # build a cleanup plan and check it without changing anything
dsa clean                                 # interactive: select, review the plan, approve
dsa doctor                                # check Node, platform, data folder, Trash and tools
dsa report                                # last scan and cleanup history, no new scan
```

Exit codes: `0` ok, `1` error, `2` usage error, `3` unsupported platform, `4` partial result, `5` refused (for example running `clean` as root), `130` cancelled. Full reference: [CLI guide](docs/guides/cli.md).

## What a first run scans

`dsa dashboard` prints what it will scan, opens the browser and starts one read-only **Smart Scan**. It measures every file you can read in your home folder (hidden folders, `~/Library` and the Trash included), each counted once by its blocks on disk, and sorts it into developer storage, media, personal files, applications, system and other. Alongside it, the developer scanners recognise what can be cleaned and the media scanner lists your large personal files.

The Overview then answers four questions: how much space is left, what is using it, how much could be recovered and how to clean it safely. Everything the scan could not read is shown as **not analyzed**, never hidden in a category.

The **Scan** page shows one thing at a time. Before a scan it offers four modes: **Smart Scan** (recommended), **Developer Scan**, **Media Scan** and **Full Disk Scan**, which also measures apps and shared folders on the startup disk. Folders and other choices stay under **Advanced options**. During a scan it shows what is being scanned and the time elapsed, never a made-up percentage. When the scan ends it shows the results: how much was analyzed, the potential savings, what is recommended, the Trash and the largest categories, with buttons to explore or review cleanup. Turn off **Scan automatically on launch** in Settings to scan only when you ask.

| ![Scan page before a scan: "What would you like to scan?" with four cards, Smart Scan selected and marked Recommended, Developer Scan, Media Scan and Full Disk Scan marked Advanced, each with how long it usually takes, a Start Smart Scan button, the note that scans are read-only and local, and Advanced options collapsed.](docs/images/readme/scan-modes-en.webp)                                                     | ![Scan page while a Smart Scan runs: the focused progress view with what is being scanned now, the storage measured so far by category, the time elapsed, folders and files counted, and a Cancel button; no percentage is shown because the total is not known in advance.](docs/images/readme/scan-progress-en.webp) |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Scan results: Scan complete, Smart Scan. Total analyzed 2.0 GB in 119 files, Potential savings 650.3 MB from 23 cleanup opportunities, Recommended 349.4 MB in 9 low-risk items and Trash. Below, the largest categories with bars, from Disk images 390.0 MB down to Applications and AI models, and the buttons Explore my storage, Review cleanup candidates and View Overview.](docs/images/readme/scan-results-en.webp) |                                                                                                                                                                                                                                                                                                                        |

## A tour of the dashboard

### Where is your storage going?

The storage map shows everything the scan measured, by group and category, with sizes and percentages. Click a group to zoom in and a category to open its files in **Explorer**. **Cleanup items** switches the map to only what can be reviewed for cleanup. Nothing in the All storage view can be selected.

![Storage map zoomed into Media, 211.8 MB: the ring shows Videos 83.0 MB, Images 71.2 MB, Audio 56.5 MB and Screenshots, each with its percentage and file count, next to Recommended cleanup.](docs/images/readme/storage-map-en.webp)

### Coverage and Extended Storage Access

The disk card says how much of the used space the scan analyzed, and marks the scan **Partial** when something could not be read. **Scan details** lists what was skipped and why, the Trash, protected items and how sizes are counted. On macOS some folders (the Trash, Mail, Messages, Safari) need Full Disk Access. The optional **Extended Storage Access** switch explains this, opens System Settings only when you click it, and shows on only after a read-only check confirms the access. The analyzer works without it and never asks for the permission by itself.

![Extended Storage Access dialog: the access check says macOS does not allow reading the protected locations yet, what the access adds to the scan (the Trash, Mail and Messages attachments, Safari data, other apps' data), that it was started from Terminal so Terminal is the app to allow, four steps in System Settings, and the buttons Continue without access, Recheck access and Open System Settings.](docs/images/readme/extended-access-en.webp)

### Media and personal files

The Overview breaks your media down by type and lists the largest personal files. Each type opens **Media & files** filtered to it. Personal files are counted apart from developer storage, never preselected and Trash-only.

![Overview section Media and personal files: 1.2 GB in total and 23 large files to review, broken down into installers, other large files, archives, documents, photos, videos, audio and screen recordings with bars, next to the five largest personal files. Below, the largest items, where personal files carry a Trash only label and developer items a risk level.](docs/images/readme/media-breakdown-en.webp)

**Media & files** shows the files in a grid or a list, with filters for kind, size, format, date, folder and duplicates. Images, video and audio are previewed on your computer only. You can also Reveal a file in Finder, open it with its default app (never installers or archives) or copy its path.

| ![Media and files grid: a rail of file kinds with counts and sizes, and cards for a VM disk, installers, an ISO, archives, a Keynote file and a 4K video with a thumbnail.](docs/images/readme/media-gallery-en.webp) | ![Preview drawer for IMG_4190.jpg: the image, its kind, 9.7 MB on disk, modified date, last opened not known, location ~/Pictures/Camera Roll and cleanup Trash only, with Reveal in Finder, Open with default app, Copy path and Select for Trash.](docs/images/readme/media-preview-en.webp) |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Explorer

**Explorer** shows what the scan found as a treemap or a list. **All storage** covers everything measured, **Cleanup candidates** what can be reviewed for cleanup, **Protected** what is never offered and **Trash** what is already there, waiting to be emptied. Click a tile to drill down, follow the breadcrumbs back up, search, filter, sort and open details with a preview, Reveal in Finder and Copy path.

![Explorer treemap of all storage, 2.0 GB measured and report-only: tiles for Disk images 390.0 MB (19%), Build outputs 327.0 MB, Installers 305.0 MB, Archives 225.0 MB, Applications 173.1 MB, AI models, Package caches, Documents, Videos, Images, Dependency folders and Audio, coloured by group, with scope tabs All storage, Cleanup candidates, Protected, Trash and Browse disk, a search box, category, size and sort filters and a Map or List switch.](docs/images/readme/explorer-en.webp)

### Cleanup figures you can open

Every cleanup figure opens what it is made of. **Analyzed** opens the Explorer, **Potential savings** the cleanup opportunities behind it, **Recommended** only the recommended items, **Selected** your current selection on the Cleanup page, **Recovered** the cleanup history and **Trash** what is in the Trash. They all come from the same scan and the same rules:

- **Potential savings**: the estimated space the cleanup opportunities could free, each item counted once (folders inside other folders and files shared through hard links are not counted twice). Protected and report-only storage and personal files are never part of it.
- **Recommended cleanup**: the verified low-risk part of it, which goes to the Trash and tools can rebuild.
- **Selected**: what you ticked, for review.
- **Recovered**: free space measured after a real cleanup. Items moved to the Trash are shown apart, because they keep using space until you empty the Trash.

Estimates are never presented as guaranteed recovery.

| ![Overview card Largest cleanup opportunities, See all 650.3 MB: Rust and Cargo 170.5 MB (2 items, 2 recommended, low risk), AI tools and models 150.5 MB (high risk), Xcode and simulators 120.4 MB (1 low, 1 high), Package manager caches 101.8 MB, Node.js dependencies 70.5 MB and Build artifacts 36.3 MB, each with a proportional bar in its colour; 5 more categories; then "Your choice only" links to 22 large personal files (1.1 GB) and apps you no longer use, and the note that space is freed only after review and that the Trash still uses space.](docs/images/readme/opportunities-en.webp) | ![Potential savings breakdown in Explorer: 650.3 MB from 23 cleanup opportunities, a bar split into Recommended 349.4 MB (9 low-risk items that go to the Trash and can be rebuilt) and Your choice 301.0 MB with the reasons (medium or high risk, cleaned by a tool, shares files with other folders), then the same opportunities by category with icons, bars, item counts, how many are recommended, the cleanup method and the risk.](docs/images/readme/potential-savings-en.webp) |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![A category opened in the breakdown: Rust and Cargo with Select the 2 recommended items and Show Rust and Cargo in the list, then rusty/target 170.4 MB and Cargo registry cache 77.8 KB, both ticked, marked Recommended and low risk, with Details and Reveal; below, the other categories with their risk mix, and Also worth a look, not in this estimate: 22 large personal files and apps you no longer use.](docs/images/readme/savings-category-en.webp)                                                                                                                                                | ![Projects list: rusty, web-app, next-site, ui, py-tool and mono with technology marks, package managers and estimated reclaimable space from 170.4 MB down to 28.7 KB.](docs/images/readme/projects-en.webp)                                                                                                                                                                                                                                                                             |

The journey stays one path: **Overview → Potential savings → a category → inspect its items → select → review → confirm → results**. Your selection is kept across pages and filters. Personal files and high-risk items are never selected for you. Items marked **★ Recommended** are the ones the Overview suggests. **Projects** groups generated folders by project, with the command that regenerates them. Source code, lockfiles, `.env` files and Git data are never cleanup candidates.

### Applications and duplicates

**Applications** lists the apps in `/Applications` and `~/Applications` with their own icons, sizes, and when you last opened them as recorded by Spotlight. When Spotlight has no record it says Unknown; file dates are never used as a guess. Nothing is preselected. Running apps, Apple apps and apps that need an administrator are never removable. **Duplicates** finds files with identical content and shows the copies side by side. It is report-only: you decide which copy to keep.

| ![Applications list: six demo apps with their icons, sizes, last used (from 1 day to 420 days ago, one Unknown), times opened and the status Can be removed.](docs/images/readme/applications-en.webp) | ![Duplicates page: 2 duplicate groups with 3.7 MB in extra copies, a video and a photo, each copy with its thumbnail, folder, changed date and a Reveal link.](docs/images/readme/duplicates-en.webp) |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Review before anything is cleaned

What you tick stays selected across pages, and the bar at the bottom shows the count and estimate. **Cleanup** walks through Review → Confirm → Results, and one review dialog shows the plan before anything happens: items, estimated space, method, a risk summary and a dry run. **Move to Trash** is the default and recoverable. Permanent deletion is for developer items only and needs **DELETE** typed inside the dialog. Every item is checked again right before it is touched. The dialog shows completed actions. After cleanup, review moved items in Finder. An optional Mac restart does not empty the Trash or free more space.

**Trash** shows current free space, measured Trash on the home volume and an estimate after emptying it. The estimate excludes future cleanup candidates. After a manual empty or restore, refresh the measurement and rescan for updated file lists. On macOS the analyzer respects the Extended Storage Access setting. You can still open Trash in Finder if its size is unavailable.

| ![Cleanup page: 9 selected items, 349.4 MB estimated, 0 high-risk and 0 personal files, grouped by category with Recommended badges, regenerate commands, and a panel explaining Move to Trash, Delete permanently and dry run.](docs/images/readme/cleanup-en.webp) | ![Review cleanup dialog: 9 items, about 349.4 MB, method Move to Trash marked Recommended with a note that space is freed only when the Trash is emptied, a risk summary and the buttons Cancel, Dry run and Move 9 items to Trash.](docs/images/readme/cleanup-review-en.webp) |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### History and settings

**History** keeps every scan and cleanup on this computer and charts how storage grows. It keeps the estimate apart from the measured change in free space, and you can export a full or redacted report. **Settings** covers scanning, scanners, cleanup preferences, performance, privacy, language and theme.

| ![History page: 3 saved scans, 0 cleanups, a growth chart of on-disk and reclaimable space across three scans and the note that Rust and Cargo grew most.](docs/images/readme/history-en.webp) | ![Settings page with sections General, Appearance and language, Scan locations, Developer storage scanners, Personal files, Cleanup preferences, Performance, Privacy and history and Advanced. Scan automatically on launch is on.](docs/images/readme/settings-en.webp) |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Arabic, English, light and dark

The header on every page switches between **English** and **العربية** and between System, Light and Dark. In Arabic the whole dashboard uses a right-to-left layout. Paths, commands and sizes stay left-to-right.

| ![Arabic Overview in right-to-left layout with the sidebar on the right: the disk card with its coverage line, three figures, the storage map and the recommended cleanup.](docs/images/readme/overview-ar.webp) | ![Arabic Overview in the light theme: the same layout on a white background.](docs/images/readme/overview-light-ar.webp)                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Overview in English in the light theme: the disk card, three figures, the storage map and recommended cleanup.](docs/images/readme/overview-light-en.webp)                                                     | ![Arabic Media and files page in the dark theme: file kinds on the right and file cards with sizes and dates in Arabic.](docs/images/readme/media-ar.webp)                                                                                    |
| ![Arabic Explorer in the light theme: the treemap of all storage with Arabic category names, scope tabs and filters laid out from right to left.](docs/images/readme/explorer-light-ar.webp)                     | ![Arabic Potential savings breakdown in the dark theme, right to left: the total, the recommended and your-choice parts, and the categories with bars, item counts, method and risk in Arabic.](docs/images/readme/potential-savings-ar.webp) |

## What it analyzes

| Area                | Scanner                                                             | Examples                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript projects | Node.js project artifacts, JavaScript build outputs                 | `node_modules`, `.next`, `.nuxt`, `.turbo`, `.nx/cache`, Git-ignored `dist`                                                                                      |
| Package caches      | JavaScript package manager caches                                   | npm, pnpm store, Yarn, Bun, Corepack                                                                                                                             |
| Languages           | Python, Gradle & Maven, Rust & Cargo, Go, Ruby, More languages      | virtualenvs, `__pycache__`, `~/.gradle/caches`, `target`, Go build cache, Bundler cache, Composer, NuGet, conda, Deno, Elixir, Haskell, Scala, Zig, ccache/CMake |
| Apple & mobile      | Xcode & simulators, Mobile tooling, Android tooling, Homebrew cache | DerivedData, device support, CocoaPods, SwiftPM, Flutter/Dart, Expo, AVDs, Homebrew downloads                                                                    |
| Editors & testing   | IDE & editor caches, Browser & test tools                           | VS Code, Cursor, Zed, Sublime, JetBrains, Android Studio caches; Playwright, Cypress, Puppeteer browsers                                                         |
| Containers & DevOps | Docker, DevOps & VMs                                                | build cache, dangling images, Terraform, Helm, kube and minikube caches, Vagrant boxes (VMs and volumes are report-only)                                         |
| Design              | Design & creative tools                                             | Adobe Media Cache, Camera Raw, Figma, Sketch, DaVinci Resolve render cache                                                                                       |
| AI                  | AI tools & models                                                   | Ollama, Hugging Face models and datasets, LM Studio, PyTorch, Whisper, Keras (assistant data is report-only)                                                     |
| Runtimes            | SDKs & runtimes                                                     | nvm, fnm, pyenv, SDKMAN, rustup versions, with usage evidence                                                                                                    |
| Leftovers           | App leftovers                                                       | `~/Library` folders of apps that seem to be uninstalled, with evidence scores                                                                                    |
| Personal            | Media & large files, Device backups (opt-in)                        | videos, photos, screenshots, recordings, audio, documents, archives and installers in your media locations; iPhone backups (opt-in, report-only)                 |
| Browsers (opt-in)   | Browser caches                                                      | Chrome (Beta, Dev, Canary), Chromium, Edge, Brave, Arc, Firefox: HTTP, code and GPU caches only; never profiles, cookies, history or logins                      |

Every scanner's detection method, permissions and risk policy: [scanner support matrix](docs/scanners/README.md).

## How sizes are counted

- **On disk (allocated):** the blocks actually used. Hard-linked files are counted once per scan.
- **Logical:** the sum of file lengths.
- **Potential savings (reclaimable):** blocks that would be freed, summed once over the cleanup opportunities (nested items are not counted twice). Files shared through hard links (for example the pnpm store) are excluded, because deleting one link frees nothing.
- Sizes that cannot be measured are shown as **unknown**, never as 0.

Measured free-space change after a cleanup is reported separately from the estimate. Trash, APFS snapshots and other activity can make them differ ([why](docs/guides/cleanup-safety.md#why-measured-recovery-differs-from-the-estimate)).

## Risk levels

| Level         | Meaning                                                                                             | Preselected?                            |
| ------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **Low**       | Regenerated automatically or with one command (caches, build output with a lockfile)                | Yes                                     |
| **Medium**    | Regenerable but costly or with some state (module caches, the pnpm store, virtualenvs)              | Only with the "balanced" preference     |
| **High**      | Slow or impossible to regenerate, or usage is uncertain (archives, models, old runtimes, leftovers) | Never; needs a separate acknowledgement |
| **Protected** | Must not be removed by this tool (credentials, project roots, volumes, backups, assistant data)     | Cannot be selected                      |

Risk is a judgement about regeneration cost, not a promise. Nothing here is "always safe": review what you remove.

## Safety model

- Every cleanup follows **select → immutable plan → approve → revalidate → execute → report**. Plans are hash-bound and expire after 15 minutes ([cleanup safety guide](docs/guides/cleanup-safety.md)).
- Right before each action the target is checked again. If it is now a symlink, has a symlinked parent, or has a different inode or modification time, it is **skipped**.
- The default is **move to Trash**. Permanent deletion needs its own typed confirmation. **Moved to Trash is not freed space**: reports keep it apart from space actually freed and from the measured change in free space.
- **Personal files are listed, never selected.** They are counted apart from developer storage, never preselected, never selectable in bulk and Trash-only. Device backups, app data, credentials and AI model weights are never selected automatically either.
- Tool-managed storage (npm, pnpm, Yarn, Homebrew, Go, uv, Xcode simulators, Docker, Ollama) is cleaned only through that tool's own command, from a fixed allowlist, without a shell.
- Never needs or uses sudo, never follows symbolic links, never reads your source code or `.env` files.

## Privacy

- No telemetry, analytics, crash reporting or update checks. Tests prove the CLI opens no network connections and the dashboard requests nothing but its local server.
- The dashboard binds to `127.0.0.1` with a one-time launch link. Requests from other websites, other hosts or without the session's CSRF token are rejected ([security audit](docs/security/dashboard-audit.md)).
- Results and history stay in a local data folder (`~/Library/Application Support/developer-storage-analyzer`, mode 0700). Media previews are streamed from the local server by an id from the scan, never by path.
- **Privacy mode** (the eye button in the header) masks your home folder, other user names and e-mail addresses in every path shown. `--redact` does the same for CLI output and exported reports.

## Platforms and permissions

- **macOS:** verified on one Apple M2 (8 GB) with macOS 26.6.2 ([macOS acceptance test](docs/release/macos-acceptance.md)). Intel Macs and other macOS versions are not verified yet.
- **Linux:** experimental, tested in CI.
- **Windows:** experimental and read-only. Scans and reports work, cleanup is turned off, and it is tested in CI only ([Windows support](docs/platform/windows.md)).
- **Permissions:** no sudo, and Full Disk Access is not needed to scan. Without it, protected folders such as the Trash are listed as not analyzed (see Extended Storage Access above). On first launch macOS may ask once before Desktop, Documents or Downloads can be read. If you decline, the scan continues without that folder and is marked partial. Moving items to the Trash may need Full Disk Access for your terminal on recent macOS. Without it the move fails safely and nothing is deleted.

## Known limitations

- Privacy mode masks paths only. File names, thumbnails, previews and app names stay visible, so check the screen before you share it.
- Recommended low-risk developer items are preselected after a scan, and the cleanup bar shows on every page while anything is selected. Turn preselection off in Settings.
- Smart Scan covers your home folder; a Full Disk Scan also covers apps and shared folders on the startup disk. Other volumes, APFS snapshots and purgeable space are not walked, so some used space stays "not analyzed". On an Apple M2 with 8 GB a Smart Scan took about 19 s and a Full Disk Scan (0.5.0) about 32 s with a warm cache; the first run after a restart is slower.
- "Last used" for apps comes from Spotlight, and shows Unknown when indexing is off. Apps whose icon is not a PNG-based `.icns` show a letter tile.
- `docker container prune` (stopped containers can hold data) and `ollama rm` (model weights) are **disabled**. Those items are report-only and show the command for you to run yourself.
- Runtime and app-leftover results are evidence-based estimates, not certainties.
- The tool never empties the Trash. The dashboard is in English and Arabic; the CLI is in English only.

## Documentation

- [CLI guide](docs/guides/cli.md) · [Dashboard guide](docs/guides/dashboard.md) · [Cleanup safety](docs/guides/cleanup-safety.md) · [Advanced discovery](docs/guides/advanced-discovery.md)
- [Run locally from source](docs/local-run.md) · [macOS acceptance test](docs/release/macos-acceptance.md) · [Coverage matrix](docs/coverage-matrix.md)
- [FAQ](docs/faq.md) · [Troubleshooting](docs/troubleshooting.md) · [Compatibility](docs/compatibility.md) · [Performance](docs/performance.md)
- [Architecture](docs/architecture/README.md) · [Threat model](docs/security/threat-model.md) · [Writing a scanner](docs/guides/scanner-development.md) · [Testing](docs/testing.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Bundled third-party licenses are listed in `THIRD_PARTY_NOTICES.md` inside the npm package.
