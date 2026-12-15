# Developer Storage Analyzer

See what is filling your Mac's disk, both developer storage and your own large files, and reclaim it safely.

Developer Storage Analyzer finds `node_modules`, build outputs, package-manager caches, Docker data, Xcode and simulator files, AI models and old runtimes. It also finds the large videos, photos, recordings, documents and installers in your personal folders. For every item it explains how big it really is, why it is there, how risky it is to remove and how to get it back. It is a small npm command-line tool that also opens a local dashboard in your browser. Both use the same scan, safety and cleanup engines.

**Scans are read-only.** Nothing is removed until you review a cleanup plan and confirm it, and the default action moves items to the Trash.

![Overview in dark mode after a deep storage scan. The startup disk card shows 433.0 GB of 494.0 GB used (88%), a bar split into developer, media, personal files, applications, system and not analysed, and one line: Analyzed 2.0 GB of 433.0 GB used, Partial, Scan details and the Extended Storage Access switch, off. Three figures follow: Available 61.0 GB, Analyzed 2.0 GB and Potential savings 650.3 MB. Below, "Where is your storage going?" shows a sunburst with personal files, developer, media, applications, system and other files, next to Recommended cleanup: 9 low-risk items, 349.4 MB, and a Review 9 selected button.](docs/images/readme/overview-en.webp)

<sub>Every screenshot shows version 0.5.0 on a synthetic demo home folder: the files, apps, sizes and dates are demo data, not real savings.</sub>

## Install and run

Requires Node.js 22.12 or newer. No sudo.

```sh
npx developer-storage-analyzer          # opens the dashboard and starts a read-only deep storage scan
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
dsa scan --mode full                      # deep storage scan: everything in your home folder
dsa scan --mode disk                      # full disk analysis: also apps and shared folders
dsa scan --path ~/Projects --verbose      # every item with its reason and how to regenerate it
dsa scan --json --redact > scan.json      # machine-readable, home path replaced with ~
dsa clean --dry-run                       # build a cleanup plan and check it without changing anything
dsa clean                                 # interactive: select, review the plan, approve
dsa doctor                                # check Node, platform, data folder, Trash and tools
dsa report                                # last scan and cleanup history, no new scan
```

Exit codes: `0` ok, `1` error, `2` usage error, `3` unsupported platform, `4` partial result, `5` refused (for example running `clean` as root), `130` cancelled. Full reference: [CLI guide](docs/guides/cli.md).

## What a first run scans

`dsa dashboard` prints what it will scan, opens the browser and starts one read-only **deep storage scan**. It measures every file you can read in your home folder (hidden folders, `~/Library` and the Trash included), each counted once by its blocks on disk, and sorts it into developer storage, media, personal files, applications, system and other. Alongside it, the developer scanners recognise what can be cleaned and the media scanner lists your large personal files.

The Overview then answers four questions: how much space is left, what is using it, how much could be recovered and how to clean it safely. Everything the scan could not read is shown as **not analyzed**, never hidden in a category.

**Rescan** repeats the deep scan. Its menu also offers a **quick developer scan**, a media-only scan and, as an advanced action, a **full disk analysis** that also measures apps and shared folders on the startup disk. Turn off **Scan automatically on launch** in Settings to scan only when you ask.

![Scan page: four scan modes, Deep storage scan selected and recommended, Quick developer scan, Media and Personal, and Full disk analysis marked Advanced; a project folder, six ticked media locations and a Run a scan card that says the scan is read-only.](docs/images/readme/full-scan-en.webp)

## A tour of the dashboard

### Where is your storage going?

The storage map shows everything the scan measured, by group and category, with sizes and percentages. Click a group to zoom in and a category to open its files in **Explorer**. **Cleanup items** switches the map to only what can be reviewed for cleanup. Nothing in the All storage view can be selected.

![Storage map zoomed into Media, 211.6 MB: the ring shows Videos 83.0 MB, Images 71.2 MB, Audio 56.5 MB and Screenshots, each with its percentage and file count, next to Recommended cleanup.](docs/images/readme/storage-map-en.webp)

### Coverage and Extended Storage Access

The disk card says how much of the used space the scan analyzed, and marks the scan **Partial** when something could not be read. **Scan details** lists what was skipped and why, the Trash, protected items and how sizes are counted. On macOS some folders (the Trash, Mail, Messages, Safari) need Full Disk Access. The optional **Extended Storage Access** switch explains this, opens System Settings only when you click it, and shows on only after a read-only check confirms the access. The analyzer works without it and never asks for the permission by itself.

![Extended Storage Access dialog: the access check says macOS does not allow reading the protected locations yet, what the access adds to the scan (the Trash, Mail and Messages attachments, Safari data, other apps' data), that it was started from Terminal so Terminal is the app to allow, four steps in System Settings, and the buttons Continue without access, Recheck access and Open System Settings.](docs/images/readme/extended-access-en.webp)

### Media and personal files

The Overview breaks your media down by type and lists the largest personal files. Each type opens **Media & files** filtered to it. Personal files are counted apart from developer storage, never preselected and Trash-only.

![Overview section Media and personal files: 1.2 GB in total and 23 large files to review, broken down into installers, other large files, archives, documents, photos, videos, audio and screen recordings with bars, next to the five largest personal files. Below, the largest items, where personal files carry a Trash only label and developer items a risk level.](docs/images/readme/media-breakdown-en.webp)

**Media & files** shows the files in a grid or a list, with filters for kind, size, format, date, folder and duplicates. Images, video and audio are previewed on your computer only. You can also Reveal a file in Finder, open it with its default app (never installers or archives) or copy its path.

| ![Media and files grid: a rail of file kinds with counts and sizes, and cards for a VM disk, installers, an ISO, archives, a Keynote file and a 4K video with a thumbnail.](docs/images/readme/media-gallery-en.webp) | ![Preview drawer for IMG_4190.jpg: the image, its kind, 9.7 MB on disk, modified date, last opened not known, location ~/Pictures/Camera Roll and cleanup Trash only, with Reveal in Finder, Open with default app, Copy path and Select for Trash.](docs/images/readme/media-preview-en.webp) |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Explorer and projects

**Explorer** lists every item the scan recognised, with its size, reclaimable space and risk, a category rail, filters and a treemap. Items marked **★ Recommended** are verified low-risk items that tools regenerate. **Projects** groups generated folders by project, with the command that regenerates them. Source code, lockfiles, `.env` files and Git data are never cleanup candidates.

| ![Explorer table of cleanup candidates: rusty/target, Xcode DerivedData, next-site/.next and ui/node_modules ticked and marked Recommended, next to unticked items such as a Hugging Face model (high risk) and Xcode Archives, each with Details and Reveal buttons.](docs/images/readme/explorer-en.webp) | ![Projects list: rusty, web-app, next-site, ui, py-tool and mono with technology marks, package managers and estimated reclaimable space from 170.4 MB down to 28.7 KB.](docs/images/readme/projects-en.webp) |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Applications and duplicates

**Applications** lists the apps in `/Applications` and `~/Applications` with their own icons, sizes, and when you last opened them as recorded by Spotlight. When Spotlight has no record it says Unknown; file dates are never used as a guess. Nothing is preselected. Running apps, Apple apps and apps that need an administrator are never removable. **Duplicates** finds files with identical content and shows the copies side by side. It is report-only: you decide which copy to keep.

| ![Applications list: six demo apps with their icons, sizes, last used (from 1 day to 420 days ago, one Unknown), times opened and the status Can be removed.](docs/images/readme/applications-en.webp) | ![Duplicates page: 2 duplicate groups with 3.7 MB in extra copies, a video and a photo, each copy with its thumbnail, folder, changed date and a Reveal link.](docs/images/readme/duplicates-en.webp) |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Review before anything is cleaned

What you tick stays selected across pages, and the bar at the bottom shows the count and estimate. **Cleanup** walks through Review → Confirm → Results, and one review dialog shows the plan before anything happens: items, estimated space, method, a risk summary and a dry run. **Move to Trash** is the default and recoverable. Permanent deletion is for developer items only and needs **DELETE** typed inside the dialog. Every item is checked again right before it is touched.

| ![Cleanup page: 9 selected items, 349.4 MB estimated, 0 high-risk and 0 personal files, grouped by category with Recommended badges, regenerate commands, and a panel explaining Move to Trash, Delete permanently and dry run.](docs/images/readme/cleanup-en.webp) | ![Review cleanup dialog: 9 items, about 349.4 MB, method Move to Trash marked Recommended with a note that space is freed only when the Trash is emptied, a risk summary and the buttons Cancel, Dry run and Move 9 items to Trash.](docs/images/readme/cleanup-review-en.webp) |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### History and settings

**History** keeps every scan and cleanup on this computer and charts how storage grows. It keeps the estimate apart from the measured change in free space, and you can export a full or redacted report. **Settings** covers scanning, scanners, cleanup preferences, performance, privacy, language and theme.

| ![History page: 3 saved scans, 0 cleanups, a growth chart of on-disk and reclaimable space across three scans and the note that Rust and Cargo grew most.](docs/images/readme/history-en.webp) | ![Settings page with sections General, Appearance and language, Scan locations, Developer storage scanners, Personal files, Cleanup preferences, Performance, Privacy and history and Advanced. Scan automatically on launch is on.](docs/images/readme/settings-en.webp) |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |

### Arabic, English, light and dark

The header on every page switches between **English** and **العربية** and between System, Light and Dark. In Arabic the whole dashboard uses a right-to-left layout. Paths, commands and sizes stay left-to-right.

| ![Arabic Overview in right-to-left layout with the sidebar on the right: the disk card with its coverage line, three figures, the storage map and the recommended cleanup.](docs/images/readme/overview-ar.webp) | ![Arabic Overview in the light theme: the same layout on a white background.](docs/images/readme/overview-light-ar.webp)                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Overview in English in the light theme: the disk card, three figures, the storage map and recommended cleanup.](docs/images/readme/overview-light-en.webp)                                                     | ![Arabic Media and files page in the dark theme: file kinds on the right and file cards with sizes and dates in Arabic.](docs/images/readme/media-ar.webp) |
| ![Arabic Explorer in the light theme: categories on the right and the cleanup candidates table with risk labels and Recommended badges.](docs/images/readme/explorer-light-ar.webp)                              |                                                                                                                                                            |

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
- The deep scan covers your home folder; a full disk analysis also covers apps and shared folders on the startup disk. Other volumes, APFS snapshots and purgeable space are not walked, so some used space stays "not analyzed". On an Apple M2 with 8 GB a deep scan took about 20 s and a full disk analysis about 32 s with a warm cache; the first run after a restart is slower.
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
