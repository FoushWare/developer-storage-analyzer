# Scanner support matrix

<!-- Generated from scanner metadata by tests/unit/docs.test.ts. Do not edit by hand: run `UPDATE_DOCS=1 pnpm vitest run tests/unit/docs.test.ts`. -->

| Scanner | id | Category | macOS | Linux | Default | Risk policy |
| --- | --- | --- | --- | --- | --- | --- |
| Node.js project artifacts | `node-projects` | Node.js dependencies | yes | experimental | on | node_modules with a lockfile is low risk; without a lockfile medium. dist/build/out are medium and only reported when Git-ignored. |
| JavaScript build outputs | `js-build-artifacts` | Build artifacts | yes | experimental | on | Framework caches with matching config are low risk; generic build folders are medium and must be Git-ignored. |
| JavaScript package manager caches | `node-caches` | Package manager caches | yes | experimental | on | Caches are low risk; the pnpm store is medium because projects hard-link into it. |
| Python | `python` | Python | yes | experimental | on | Caches low; virtualenvs medium (high without a manifest); .tox medium. |
| Gradle & Maven | `jvm` | Gradle & Maven | yes | experimental | on | Gradle caches low; Maven local repository medium (may contain artifacts installed locally with `mvn install` that cannot be re-downloaded). |
| Rust & Cargo | `rust` | Rust & Cargo | yes | experimental | on | Low: fully regenerable build output and download caches. Installed binaries (~/.cargo/bin) are never candidates. |
| Go | `go` | Go | yes | experimental | on | Build cache low; module cache medium (read-only files, needs network to restore). |
| Ruby | `ruby` | Ruby | yes | experimental | on | Bundler cache low; vendor/bundle medium. Installed gems (~/.gem, rbenv) are never candidates. |
| Xcode & simulators | `xcode` | Xcode & simulators | yes | no | on | DerivedData and simulator caches are low; device support medium; archives high (contain dSYMs needed to symbolicate crashes); simulator devices are handled only via `xcrun simctl delete unavailable`. |
| Homebrew cache | `homebrew` | Homebrew | yes | experimental | on | Low risk: downloads only, installed packages are untouched. |
| IDE & editor caches | `ide-caches` | IDE & editor caches | yes | no | on | Cache folders are low; workspaceStorage (per-workspace editor state, local history) is high; settings and extensions are never candidates. |
| Android tooling | `android` | Android tooling | yes | no | on | Build cache low; system images medium; AVDs high (emulator user data). |
| Docker | `docker` | Docker | yes | experimental | on | Build cache and dangling images low; stopped containers high; volumes protected. |
| AI tools & models | `ai-tools` | AI tools & models | yes | experimental | on | Model weights are high risk and never preselected; assistant data (conversations, credentials) is protected. |
| SDKs & runtimes | `runtimes` | SDKs & runtimes | yes | experimental | on | Default or project-pinned versions are protected. Others are review-only unless the usage-confidence score is high (≥80), and even then high risk and never preselected. Xcode installs are report-only. |
| App leftovers | `app-leftovers` | App leftovers | yes | no | on | Always high risk and never preselected. Only items with a high evidence score (≥80) are eligible; a name mismatch alone can never reach that. Apple, shared vendor and group folders are excluded. |
| Device backups | `device-backups` | Device backups | yes | no | opt-in | Backups are protected and report-only (never selectable). Firmware files are medium risk, personal data, Trash only. |
| Large files & archives | `large-files` | Large files & archives | yes | experimental | opt-in | Personal data: always high risk, never preselected or bulk-selected, Trash only (permanent deletion is refused). |

## Details

### Node.js project artifacts (`node-projects`)

node_modules folders and framework build caches inside JavaScript projects.

- **Detection:** Project traversal; requires package.json beside the folder. Build folders also require a build tool config and a .gitignore entry.
- **Permissions:** Read access to the scan roots. No file contents are read except the project root .gitignore.
- **Risk policy:** node_modules with a lockfile is low risk; without a lockfile medium. dist/build/out are medium and only reported when Git-ignored.
- **Cleanup:** Move to Trash (or permanent delete with separate confirmation).
- **Regeneration:** Reinstall with the project package manager; rebuild with the project build script.
- **Cancellation:** Checks the abort signal between directory reads.
- **Errors:** Unreadable directories are reported as permission warnings; sizes become partial.

### JavaScript build outputs (`js-build-artifacts`)

Next.js, Nuxt, SvelteKit, Vite, Parcel, Angular and Git-ignored dist/build folders.

- **Detection:** Project traversal; folder names matched together with package.json and framework configuration files.
- **Permissions:** Read access to the scan roots.
- **Risk policy:** Framework caches with matching config are low risk; generic build folders are medium and must be Git-ignored.
- **Cleanup:** Move to Trash.
- **Regeneration:** Re-run the framework build or dev server.
- **Cancellation:** Abort signal checked per directory.
- **Errors:** Per-item warnings; never fails the whole scan.

### JavaScript package manager caches (`node-caches`)

npm, pnpm, Yarn, Bun and Corepack global caches/stores.

- **Detection:** Known default locations in the home directory.
- **Permissions:** Read access to the home directory.
- **Risk policy:** Caches are low risk; the pnpm store is medium because projects hard-link into it.
- **Cleanup:** Prefer the package manager’s own command (npm cache clean, pnpm store prune, yarn cache clean); otherwise move to Trash.
- **Regeneration:** Packages are downloaded again on the next install (requires network).
- **Cancellation:** Short, bounded probe; abort checked between locations.
- **Errors:** Missing locations are skipped silently; permission errors reported.

### Python (`python`)

pip, uv and Poetry caches; virtual environments and tool caches inside projects.

- **Detection:** Known cache locations; project traversal for virtual environments (pyvenv.cfg) and tool caches.
- **Permissions:** Read access to home and scan roots.
- **Risk policy:** Caches low; virtualenvs medium (high without a manifest); .tox medium.
- **Cleanup:** pip/uv native cache commands when available, otherwise move to Trash.
- **Regeneration:** Reinstall dependencies from the manifest; caches re-download.
- **Cancellation:** Abort checked per directory.
- **Errors:** Per-item warnings.

### Gradle & Maven (`jvm`)

Gradle caches/wrappers, the Maven local repository and project build directories.

- **Detection:** Known ~/.gradle and ~/.m2 locations; project traversal for build/ and target/ beside build files.
- **Permissions:** Read access to home and scan roots.
- **Risk policy:** Gradle caches low; Maven local repository medium (may contain artifacts installed locally with `mvn install` that cannot be re-downloaded).
- **Cleanup:** Move to Trash.
- **Regeneration:** Dependencies are re-downloaded on the next build.
- **Cancellation:** Abort checked per directory.
- **Errors:** Per-item warnings.

### Rust & Cargo (`rust`)

Cargo registry caches and target/ directories of Cargo projects.

- **Detection:** Known ~/.cargo locations; target/ beside Cargo.toml, confirmed by the CACHEDIR.TAG Cargo writes.
- **Permissions:** Read access to home and scan roots.
- **Risk policy:** Low: fully regenerable build output and download caches. Installed binaries (~/.cargo/bin) are never candidates.
- **Cleanup:** Move to Trash.
- **Regeneration:** cargo build / cargo fetch
- **Cancellation:** Abort checked per directory.
- **Errors:** Per-item warnings.

### Go (`go`)

Go build cache and module download cache.

- **Detection:** Known default GOCACHE and GOMODCACHE locations.
- **Permissions:** Read access to home.
- **Risk policy:** Build cache low; module cache medium (read-only files, needs network to restore).
- **Cleanup:** `go clean -cache` / `go clean -modcache` when Go is installed (the module cache is read-only and must be removed by Go).
- **Regeneration:** Rebuilt/re-downloaded by go build.
- **Cancellation:** Abort checked between locations.
- **Errors:** Missing Go skipped.

### Ruby (`ruby`)

Bundler download cache and project vendor/bundle directories.

- **Detection:** Known ~/.bundle/cache; vendor/bundle beside Gemfile.
- **Permissions:** Read access to home and scan roots.
- **Risk policy:** Bundler cache low; vendor/bundle medium. Installed gems (~/.gem, rbenv) are never candidates.
- **Cleanup:** Move to Trash.
- **Regeneration:** bundle install
- **Cancellation:** Abort checked per directory.
- **Errors:** Per-item warnings.

### Xcode & simulators (`xcode`)

DerivedData, archives, device support files and simulator data.

- **Detection:** Known locations under ~/Library/Developer.
- **Permissions:** Read access to ~/Library/Developer (no Full Disk Access needed).
- **Risk policy:** DerivedData and simulator caches are low; device support medium; archives high (contain dSYMs needed to symbolicate crashes); simulator devices are handled only via `xcrun simctl delete unavailable`.
- **Cleanup:** Move to Trash; simulators via xcrun simctl.
- **Regeneration:** DerivedData is rebuilt by Xcode; device support is re-copied when a device connects; archives cannot be regenerated.
- **Cancellation:** Abort checked between locations.
- **Errors:** Missing Xcode is not an error: nothing is reported.

### Homebrew cache (`homebrew`)

Downloaded bottles and source archives in the Homebrew cache.

- **Detection:** Known Homebrew cache location (~/Library/Caches/Homebrew).
- **Permissions:** Read access to ~/Library/Caches.
- **Risk policy:** Low risk: downloads only, installed packages are untouched.
- **Cleanup:** `brew cleanup -s` when brew is installed; otherwise move to Trash.
- **Regeneration:** Re-downloaded by brew install/upgrade when needed.
- **Cancellation:** Abort checked between locations.
- **Errors:** Missing Homebrew is not an error.

### IDE & editor caches (`ide-caches`)

VS Code / Cursor / Windsurf caches and JetBrains caches. Editor workspace state is reported as high risk.

- **Detection:** Known Application Support and Caches sub-folders.
- **Permissions:** Read access to ~/Library.
- **Risk policy:** Cache folders are low; workspaceStorage (per-workspace editor state, local history) is high; settings and extensions are never candidates.
- **Cleanup:** Move to Trash. Quit the editor first.
- **Regeneration:** Caches are recreated on next launch; workspace state (open tabs, local history) is lost.
- **Cancellation:** Abort checked between locations.
- **Errors:** Missing editors are skipped.

### Android tooling (`android`)

Android SDK system images, emulator AVDs and build caches.

- **Detection:** Known Android SDK and ~/.android locations.
- **Permissions:** Read access to the home directory.
- **Risk policy:** Build cache low; system images medium; AVDs high (emulator user data).
- **Cleanup:** Move to Trash. Prefer Android Studio’s SDK Manager / Device Manager for removal.
- **Regeneration:** System images re-downloadable via sdkmanager; AVD data is not regenerable.
- **Cancellation:** Abort checked between locations.
- **Errors:** Missing SDK skipped.

### Docker (`docker`)

Build cache, dangling images, stopped containers and volumes via the Docker CLI.

- **Detection:** `docker system df --format {{json .}}` (machine-readable). Docker internal storage is never touched directly.
- **Permissions:** Access to the Docker daemon socket (Docker Desktop running).
- **Risk policy:** Build cache and dangling images low; stopped containers high; volumes protected.
- **Cleanup:** Official docker prune commands only, each scoped narrowly. Volumes are never removed. In the 0.1 beta, stopped containers are report-only (the command is shown for you to run).
- **Regeneration:** Rebuild or pull images again.
- **Cancellation:** Command is killed if the scan is cancelled (30 s timeout).
- **Errors:** Missing CLI or stopped daemon marks the scanner unavailable; never an error for the whole scan.

### AI tools & models (`ai-tools`)

Ollama models, Hugging Face cache, LM Studio models, and the footprint of AI coding assistants.

- **Detection:** `ollama list`; Hugging Face hub cache directory names; known LM Studio and assistant directories. No file contents are read.
- **Permissions:** Read access to the home directory; ollama CLI for per-model management.
- **Risk policy:** Model weights are high risk and never preselected; assistant data (conversations, credentials) is protected.
- **Cleanup:** Ollama models are report-only in the 0.1 beta (run `ollama rm <model>` yourself); move to Trash for Hugging Face cache entries; LM Studio and assistant data are report-only.
- **Regeneration:** Models can be downloaded again (network, possibly authentication).
- **Cancellation:** Commands time out after 15 s and are killed on cancel.
- **Errors:** Missing tools are skipped; tool errors become warnings.

### SDKs & runtimes (`runtimes`)

Installed Node.js (nvm, fnm), Python (pyenv), Java (SDKMAN, user JDKs) and Rust (rustup) versions, plus Xcode installs, with usage evidence.

- **Detection:** Version-manager directories; defaults from nvm/pyenv/rustup settings and fnm/SDKMAN links; usage from .nvmrc, .node-version, .python-version, .java-version, rust-toolchain and .tool-versions in scanned projects (≤1 KB each, links not followed).
- **Permissions:** Read access to the home directory.
- **Risk policy:** Default or project-pinned versions are protected. Others are review-only unless the usage-confidence score is high (≥80), and even then high risk and never preselected. Xcode installs are report-only.
- **Cleanup:** Move the version directory to the Trash (equivalent to the manager’s uninstall). Never runs uninstallers.
- **Regeneration:** Reinstall with the version manager (shown per item).
- **Cancellation:** Abort checked between steps.
- **Errors:** Missing managers are skipped; unreadable settings are treated as "no default".

### App leftovers (`app-leftovers`)

Folders in ~/Library that appear to belong to apps that are no longer installed, each with an evidence score.

- **Detection:** Compares ~/Library folder names with bundle ids of apps in /Applications and ~/Applications (Info.plist CFBundleIdentifier), installer receipt names and command-line tools on PATH. Sandbox containers are never opened.
- **Permissions:** Read access to ~/Library and the Applications folders. No Full Disk Access needed.
- **Risk policy:** Always high risk and never preselected. Only items with a high evidence score (≥80) are eligible; a name mismatch alone can never reach that. Apple, shared vendor and group folders are excluded.
- **Cleanup:** Move to Trash only.
- **Regeneration:** Not regenerable; the app recreates empty defaults if reinstalled.
- **Cancellation:** Abort checked between locations.
- **Errors:** Unreadable locations and plists are skipped; with no readable bundle ids the score is lowered.

### Device backups (`device-backups`)

Opt-in: local iPhone/iPad backups (report-only) and downloaded device firmware.

- **Detection:** Lists ~/Library/Application Support/MobileSync/Backup and the iTunes software-update folders. Backup contents and device names are never read.
- **Permissions:** Listing backups needs Full Disk Access; without it a warning explains how to include them.
- **Risk policy:** Backups are protected and report-only (never selectable). Firmware files are medium risk, personal data, Trash only.
- **Cleanup:** Backups: manage in Finder. Firmware: move to Trash.
- **Regeneration:** Backups cannot be regenerated; firmware is downloaded again on demand.
- **Cancellation:** Abort checked between locations.
- **Errors:** Permission denied becomes a single explanatory warning.

### Large files & archives (`large-files`)

Opt-in: installer images, archives and files over 500 MB in Downloads, Desktop, Documents and Movies.

- **Detection:** Walks those folders up to 4 levels (no hidden folders, bundles, node_modules or links) using file metadata only. Archives ≥100 MB, other files ≥500 MB; largest 200 shown.
- **Permissions:** macOS may ask for permission to access Downloads, Desktop and Documents. Denied folders are reported, not retried.
- **Risk policy:** Personal data: always high risk, never preselected or bulk-selected, Trash only (permanent deletion is refused).
- **Cleanup:** Move to Trash only.
- **Regeneration:** Installers and archives can usually be downloaded again; other files cannot.
- **Cancellation:** Abort checked for every folder.
- **Errors:** Permission-denied folders become warnings.

