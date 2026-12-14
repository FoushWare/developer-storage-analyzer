# Developer Storage Analyzer

Find out what is filling your Mac's disk as a developer, and reclaim it safely.

Developer Storage Analyzer scans for `node_modules`, build outputs, package-manager caches, Docker data, Xcode and simulator files, AI models, old runtimes and more. It explains every item: how big it really is, why it is there, how risky it is to remove, and how to get it back. It works as a command-line tool and as a local dashboard in your browser, and both use the same scan, safety and cleanup engines.

**Scans are read-only.** Nothing is ever deleted unless you review and approve a cleanup plan, and the default action moves items to the Trash.

> **Compatibility:** verified on one Apple Silicon Mac (Apple M2, macOS 26.6.2). Intel Macs and other macOS versions are not verified yet. Linux support is experimental, and Windows support is experimental and read-only. See [compatibility](docs/compatibility.md) and the [known limitations](#known-limitations).

![Developer Storage Analyzer dashboard in dark mode: the Overview after a full scan. A disk bar shows 433.0 GB of 494.0 GB used, split into developer storage found, personal files found, used space that was not analysed and free space; seven figures list disk capacity, used, available, storage discovered (1.8 GB), estimated reclaimable (537.8 MB), selected (274.4 MB) and space recovered. Below, the storage map sunburst and its list of families, and at the bottom a selection bar with 9 items selected and a Review and clean up button.](docs/images/readme/overview-en.webp)

<sub>All screenshots show the dashboard on a synthetic demo home folder with Privacy Mode on. The sizes, apps and dates are demo data, not real savings. The dashboard is also available in Arabic: see [the Arabic screenshots](#arabic-interface).</sub>

## Requirements

- macOS (Linux experimental; Windows experimental and read-only: scan and report, no cleanup)
- Node.js 22.12 or newer
- No sudo, no Full Disk Access required for the default scan

## Install and run

Run it without installing:

```sh
npx developer-storage-analyzer          # opens the dashboard
npx developer-storage-analyzer scan     # terminal report
```

Or install it globally, then use `dsa` (or the full name `developer-storage-analyzer`):

```sh
npm install -g developer-storage-analyzer
dsa --version
dsa                                     # opens the dashboard
```

To try the 0.4.0 beta (storage map, review dialog, Media & files page), add `@beta`: `npx developer-storage-analyzer@beta`.

To build and run an unreleased version from source, see [Run locally from source](docs/local-run.md).

## Quick start

```sh
dsa scan                                  # read-only scan of your common project folders
dsa scan --path ~/Projects --verbose      # every item with its reason and how to regenerate it
dsa scan --json --redact > scan.json      # machine-readable, home path replaced with ~
dsa clean --dry-run                       # build a plan and check it without changing anything
dsa clean                                 # interactive: select, review the plan, approve
dsa dashboard                             # local web UI on 127.0.0.1
dsa doctor                                # check Node, platform, data folder, Trash and tools
dsa report                                # last scan and cleanup history, no new scan
```

Exit codes: `0` ok, `1` error, `2` usage error, `3` unsupported platform, `4` partial result, `5` refused (for example running `clean` as root), `130` cancelled. Full reference: [CLI guide](docs/guides/cli.md).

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
| Personal (opt-in)   | Device backups, Media & large files                                 | iPhone backups (report-only); videos, photos, screenshots, recordings, audio, documents, archives and installers in the media locations you choose               |
| Browsers (opt-in)   | Browser caches                                                      | Chrome (Beta, Dev, Canary), Chromium, Edge, Brave, Arc, Firefox: HTTP, code and GPU caches only; never profiles, cookies, history or logins                      |

Every scanner's detection method, permissions and risk policy: [scanner support matrix](docs/scanners/README.md).

## How sizes are counted

- **On disk (allocated):** the blocks actually used. Hard-linked files are counted once per scan.
- **Logical:** the sum of file lengths.
- **Estimated reclaimable:** blocks that would be freed. Files shared through hard links (for example the pnpm store) are excluded, because deleting one link frees nothing.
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

- Every cleanup follows **select → immutable plan → approve → revalidate → execute → report**. Plans are hash-bound and expire after 15 minutes. ([cleanup safety guide](docs/guides/cleanup-safety.md))
- Right before each action the target is checked again. If it is now a symlink, has a symlinked parent, or has a different inode or modification time, it is **skipped**.
- The default is **move to Trash**. Permanent deletion needs its own confirmation. Personal files are Trash-only.
- **Moved to Trash is not freed space.** Reports show what went to the Trash (still using disk until you empty it) separately from space actually freed and from the measured change in free space.
- **Personal files are listed, never selected.** The dashboard's automatic scan is a full storage scan: developer storage plus large media and personal files in your media locations (Downloads, Desktop, Documents, Movies, Pictures, Music by default; you can change them or make the automatic scan developer-only in Settings). Only names and sizes are read. Device backups are scanned only when you turn that scanner on. Personal files are counted apart from developer storage, never preselected, never selectable in bulk and Trash-only.
- Personal files, device backups, app data, credentials and AI model weights are **never selected automatically**.
- Tool-managed storage (npm, pnpm, Yarn, Homebrew, Go, uv, Xcode simulators, Docker, Ollama) is cleaned only through that tool's own command, from a fixed allowlist, without a shell.
- Never needs or uses sudo, never follows symbolic links, never reads your source code or `.env` files.

## Privacy

- No telemetry, analytics, crash reporting or update checks. Tests prove the CLI opens no network connections and the dashboard requests nothing but the local server.
- Results and history stay in a local data folder (`~/Library/Application Support/developer-storage-analyzer`, mode 0700).
- `--redact` replaces your home path with `~` in output you share.

## Dashboard

`dsa dashboard` starts a server bound to `127.0.0.1` and prints a one-time link. The dashboard has Overview (storage figures and an interactive storage map), Scan (Developer, Media & Personal and Full modes), Explorer (with treemap), Projects, Media & files, Applications, Duplicates, Cleanup, History and Settings pages, light and dark themes, English and Arabic (right-to-left) interfaces, and keyboard navigation. Requests from other websites, other hosts or without the session's CSRF token are rejected. See the [dashboard guide](docs/guides/dashboard.md) and [security audit](docs/security/dashboard-audit.md).

## Known limitations

- Verified on one Apple M2 with macOS 26.6.2 ([macOS acceptance test](docs/release/macos-acceptance.md)). Intel Macs and other macOS versions are not verified yet.
- Moving items to the real Trash was not verified on the Mac: on recent macOS your terminal may need Full Disk Access, and without it the action fails safely with nothing deleted.
- `docker container prune` (stopped containers can hold data) and `ollama rm` (model weights) are **disabled**. Those items are report-only and show the command for you to run yourself.
- Windows is experimental and read-only: scans and reports work, cleanup is turned off, and it is checked in CI only, not on a physical Windows PC. See [Windows support](docs/platform/windows.md).
- The dashboard is in English and Arabic; the command-line interface is in English only.
- Runtime and app-leftover results are evidence-based estimates, not certainties.
- The tool never empties the Trash; space from Trash cleanups is released only when you empty it.

## Visual walkthrough

### 1. Scan automatically when the dashboard opens

`dsa dashboard` prints what it will scan, then starts one read-only **full storage scan**: your project folders, the standard developer tool and cache locations, and large videos, recordings, photos, audio, documents, archives and installers in your media locations. Progress is shown as activity, not an invented percentage, and you can cancel and keep a partial result. **Rescan** repeats the full scan; its menu also offers developer-only and media-only scans. A one-line status under the Overview title says which scan the figures come from, whether it was partial, and links to the full report on the Scan page. macOS may ask once before Desktop, Documents or Downloads can be read; you can decline and the scan continues without them.

![Overview page during the automatic scan: phase “Measuring sizes”, the current scanner, elapsed time, 581.6 KB found so far, per-category bars for package manager caches, Homebrew, Rust and Cargo, Python and AI tools, a “Recently found” list and a Cancel scan button.](docs/images/readme/01-auto-scan.webp)

### 2. Review the recommended cleanup

Only verified low-risk items that tools can regenerate and that go to the Trash are recommended. They are marked **★ Recommended** in the Explorer, next to medium- and high-risk items that are never preselected. Nothing is cleaned until you review a plan and confirm it.

![Explorer's Cleanup candidates table: nine items ticked with a “Recommended” badge, such as rusty/target, next-site/.next and Xcode DerivedData, alongside unticked medium- and high-risk items like a Hugging Face model and Xcode Archives, each with its size and risk level.](docs/images/readme/02-recommended-cleanup.webp)

### 3. See why each item was flagged

Details show where an item is, its size on disk, the evidence the scanner found, how it would be removed and the command that regenerates it. Reveal it in Finder or deselect it from here.

![Details dialog for rusty/target: low risk, Rust and Cargo, location ~/Projects/rusty/target, 413.7 KB on disk, evidence “Cargo.toml beside target/” and “CACHEDIR.TAG written by Cargo”, cleanup method Move to Trash, regenerate with cargo build, and Reveal in Finder and Deselect buttons.](docs/images/readme/03-candidate-details.webp)

### 4. Explore the storage map

The Overview's sunburst puts families, categories and items on rings sized by space on disk, with the same items in a list beside it. Click a ring to zoom in and the centre or the breadcrumbs to go back. Group checkboxes select only low- and medium-risk developer items; personal files and high-risk items are always ticked one by one. Hatched slices are report-only. The Explorer keeps a treemap for flat browsing.

![Storage map: a sunburst of everything found (1.8 GB) next to a list of families with size bars and percentages: Personal files 1.2 GB, AI & containers 150.5 MB, Apple & Android 120.4 MB (ticked), Language toolchains, JavaScript, Package caches and Build output (partly ticked), Editors & tools and Other (report-only). A legend explains removable, report-only, protected and selected slices.](docs/images/readme/04-storage-map.webp)

### 5. Browse files and folders

Files & folders browses everything on disk, including hidden files, and measures folders only when you ask. Browsing is read-only and never makes a file cleanable.

![Files and folders view of ~/Projects listing six project folders with Measure links, modified dates, how many cleanup candidates each contains, and Copy and Reveal buttons.](docs/images/readme/05-files-and-folders.webp)

### 6. Check each project

Projects groups generated folders by project with the command that regenerates them. Source code, lockfiles, `.env` files and Git data are never cleanup candidates.

![Projects page with cards for next-site, rusty, web-app and py-tool, each showing estimated reclaimable space, technologies, dependency, build output and cache sizes, risk badges for folders like .next and node_modules, and a “Regenerate with” command.](docs/images/readme/06-projects.webp)

### 7. Review before anything is cleaned

What you tick stays selected across pages, filters and reloads, and a bar at the bottom of every page shows the count, the estimate and the categories. **Review and clean up** opens one dialog with the plan: items, estimated space, categories, method, a risk summary and the full list. **Move to Trash** is the default and recoverable, and the dialog says the space is freed only when you empty the Trash. You can dry-run the plan first. Every item is checked again right before it is touched.

![Review cleanup dialog: 12 items, about 333.4 MB, 7 categories, method Move to Trash. Move to Trash is marked Recommended and explains that the space is freed only when you empty the Trash; Delete permanently explains it cannot be undone and that personal files are never deleted permanently. A risk summary shows 9 low-risk and 3 high-risk items, a high-risk acknowledgement is ticked, and the buttons are Cancel, Dry run and Move 12 items to Trash.](docs/images/readme/07-cleanup-preview.webp)

Permanent deletion is for developer items only and needs **DELETE** typed inside the dialog; the button stays disabled until then.

### Media & files

Media is part of the Overview: a Media & personal files figure, a breakdown by type (each opening Media & files filtered to it) and the largest personal files. On the Scan page you can change the folders to look in, such as an external drive. The home folder itself, Library, the Trash and hidden folders are never used, and the scan only reads names and sizes.

The **Media & files** page lists videos, screen recordings, photos, screenshots, audio, documents, archives, installers and other large files in a grid or a list, with filters for size, format, modified date, folder, duplicates and selection. Nothing is preselected, and personal files can only go to the Trash.

![Media & files page: a rail of file kinds with counts and sizes (23 files, 1.2 GB), filters, and a grid of cards for test-vm-disk.vmdk, Docker.dmg, ubuntu-24.04-desktop.iso, design-assets-2025.zip and others with size, kind, modified date and folder, plus a video thumbnail.](docs/images/readme/media-en.webp)

Images, video and audio are previewed on your computer only: the browser streams the file from the local server by an id from the scan, never by path. Reveal it in Finder, open it with its default app (never installers or archives) or copy its path. "Last opened" stays unknown rather than guessed from the modified date.

![Details of Holiday drone flight 4K.mp4: a playing video preview with controls, and its kind, size on disk, modified date, last opened unknown, high risk, duplicates, location ~/Movies and Trash only, with Reveal in Finder, Open with default app, Copy path, Previous, Next and Select for Trash buttons.](docs/images/readme/media-preview-en.webp)

### 8. Keep a history of scans and cleanups

History records every scan and cleanup on this computer, keeping the estimate separate from the measured change in free space. Export a full or redacted report.

![History page with a dry-run cleanup entry, “56 checked, nothing changed”, and a completed scan of 74 items, 92.0 MB on disk, plus Export report (JSON), Export redacted report and Delete history buttons.](docs/images/readme/08-history.webp)

### 9. Find apps you no longer use

Applications lists every app in `/Applications` and `~/Applications` with its size, when you last opened it and how many times, as recorded by macOS Spotlight. When macOS has no record it says **Unknown**; file dates are never used as a guess. Nothing is preselected: tick an app marked "Can be removed", review it and type the confirmation to move it to the Trash. Running apps, Apple apps and apps that need an administrator are never removable, and the app's data in `~/Library` is only reported.

![Applications page: 7 demo apps, 7.7 MB, sorted by last used with the oldest first. Pixel Studio was last used 420 days ago and opened once, and its details show the location, bundle ID, version, last-used date from macOS Spotlight and about 3.0 MB of app data that stays if the app is removed. Old IDE, Video Trimmer and Notes Pro can be removed, Chat is running and marked Review yourself, Safari is a protected Apple app and Map Viewer shows Unknown usage.](docs/images/readme/applications-en.webp)

### 10. Watch how storage grows

History charts on-disk and estimated reclaimable space across saved scans for 7, 30 or 90 days, names the categories that grew most and can switch to a table. Everything is computed on this computer.

![Growth trends chart on the History page: on disk and estimated reclaimable space rising from about 3 MB to 13 MB across three scans, with the summary "on disk +10.0 MB" and the fastest-growing categories Rust & Cargo +5.0 MB, Node.js dependencies +3.0 MB and Build artifacts +2.0 MB, above the Compare scans form and the list of scans.](docs/images/readme/trends-en.webp)

### 11. Compare two scans

Pick any two saved scans to see what grew, shrank, appeared or disappeared, by category and by project. A smaller number later is not treated as proof that space was recovered.

![Compare scans result: on disk +10.0 MB between two scans, with a table of categories where Rust & Cargo grew from 491.5 KB to 5.5 MB, Node.js dependencies from 458.8 KB to 3.5 MB and Build artifacts from 327.7 KB to 2.3 MB, while the other categories show no change, and a collapsed list of 3 changed projects.](docs/images/readme/compare-en.webp)

### 12. Find duplicate files

Duplicates finds files with identical content in your scan folders or the folders you enter. Only files of the same size are read, links are not followed, hard links count once, and private folders are skipped. Nothing is selected or deleted: use Reveal to decide yourself.

![Duplicates page: 1 duplicate group with 8.0 MB in extra copies after looking at 31 files. The file intro copy.mov, 4.0 MB each, has 3 copies in the mono, next-site and web-app projects, each with its changed date and a Reveal button.](docs/images/readme/duplicates-en.webp)

### 13. Browser caches (opt-in)

Turn on **Browser caches** in Settings and scan again. Only cache folders inside each browser profile are listed; cookies, history, logins and extensions never are. Nothing is ticked for you: quit the browser, then tick what you want to move to the Trash.

![Explorer filtered to Browser caches: Google Chrome HTTP, compiled script and GPU caches for two profiles and a Firefox HTTP cache, from 6.0 MB down to 405.5 KB, all low risk and none ticked, each with Details and Reveal buttons.](docs/images/readme/browser-caches-en.webp)

### Arabic interface

Choose **العربية** in the language menu at the bottom of the sidebar. The whole dashboard switches to Arabic and a right-to-left layout; command output, file paths and the typed confirmation words stay as they are.

![Arabic Overview page in right-to-left layout with the sidebar on the right: the disk bar, the seven storage figures and the storage map with its list.](docs/images/readme/overview-ar.webp)

![Arabic Applications page: the same 7 demo apps with last used, times opened, source and status columns in Arabic, sorted by last used.](docs/images/readme/applications-ar.webp)

![Arabic Explorer page: the storage explorer filters and the cleanup candidates table with risk badges, recommended items ticked, and Details and Reveal buttons.](docs/images/readme/explorer-ar.webp)

![Arabic History page with the growth trends chart and the fastest-growing categories.](docs/images/readme/trends-ar.webp)

![Arabic Compare scans result listing which categories grew between two scans.](docs/images/readme/compare-ar.webp)

![Arabic Duplicates page with one group of three identical video files and Reveal buttons.](docs/images/readme/duplicates-ar.webp)

![Arabic Explorer filtered to browser caches: the same Chrome and Firefox cache folders, none ticked.](docs/images/readme/browser-caches-ar.webp)

Screenshots 1 to 8 were captured from the 0.1.0-beta.1 dashboard; the Overview at the top, 9 to 12 and the Arabic screenshots from the 0.2.0-beta.1 dashboard; 13 and the Arabic browser caches screenshot from the 0.3.0-beta.1 dashboard. All use its presentation mode (dark theme, Privacy Mode on, real disk capacity hidden) in a Linux test environment with synthetic data, not on a real Mac. App usage in screenshot 9 comes from a simulated Spotlight.

## Documentation

- [CLI guide](docs/guides/cli.md) · [Dashboard guide](docs/guides/dashboard.md) · [Cleanup safety](docs/guides/cleanup-safety.md) · [Advanced discovery](docs/guides/advanced-discovery.md)
- [Run locally from source](docs/local-run.md) · [macOS acceptance test](docs/release/macos-acceptance.md) · [Coverage matrix](docs/coverage-matrix.md)
- [FAQ](docs/faq.md) · [Troubleshooting](docs/troubleshooting.md) · [Compatibility](docs/compatibility.md) · [Performance](docs/performance.md)
- [Architecture](docs/architecture/README.md) · [Threat model](docs/security/threat-model.md) · [Writing a scanner](docs/guides/scanner-development.md) · [Testing](docs/testing.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Bundled third-party licenses are listed in `THIRD_PARTY_NOTICES.md` inside the npm package.
