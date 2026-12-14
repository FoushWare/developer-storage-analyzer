# Advanced discovery

Milestone M05 adds discovery where usage cannot be known for certain. Every such item shows a **confidence score** with the reasons behind it. A score is an estimate, never a guarantee, and only a high score (80 or more) makes an item selectable. Even then it is high risk, never preselected, and needs the high-risk acknowledgement.

## Projects and generated folders (#28)

Projects are found by marker files (package.json, Cargo.toml, pyproject.toml, …) under your scan roots. Generated folders (`node_modules`, `.next`, `dist`, `.turbo`, `.nx/cache`, `target`, `.venv`, …) are attributed to their owning project, including packages inside monorepos. `dist`/`build`/`out` are proposed only when the project's `.gitignore` ignores them and a build config exists. Source folders, lockfiles, `.env` files, `.git` and project roots are never candidates. You select items per project or per item; nothing is cleaned without an explicit selection.

## SDKs and runtimes (#29)

Inventoried: Node.js (nvm, fnm), Python (pyenv), Java (SDKMAN, `~/Library/Java/JavaVirtualMachines`), Rust (rustup toolchains) and Xcode installs (report-only).

| Evidence                                                                                                                        | Effect            |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Default version (nvm alias, pyenv global, SDKMAN current, rustup default)                                                       | Protected: in use |
| Pinned by a scanned project (`.nvmrc`, `.node-version`, `.python-version`, `.java-version`, `rust-toolchain`, `.tool-versions`) | Protected: in use |
| Not default                                                                                                                     | +40               |
| Projects were scanned and none pins it                                                                                          | +15               |
| A newer version of the same major is installed                                                                                  | +25               |
| Not modified for 180 days                                                                                                       | +20               |
| A project pin uses an alias we cannot resolve (`lts/*`, `node`, `system`)                                                       | −40               |

High (≥80) items can be moved to the Trash; everything else is review-only. The tool never runs uninstallers. Pin files are read only at project roots, up to 1 KB, without following links. CI configs, shell scripts or global tools may still use a version, so check before removing.

## App leftovers (#31, macOS)

Folders in `~/Library/{Application Support, Caches, Logs, HTTPStorages, Saved Application State, WebKit}` are compared with the bundle ids of apps in `/Applications` and `~/Applications` (one level of subfolders, e.g. Utilities).

| Evidence                                      | Effect    |
| --------------------------------------------- | --------- |
| Named with a bundle id no installed app uses  | +35       |
| Plain name that matches no installed app      | +10       |
| Present in two or more Library locations      | +15       |
| Not modified for over a year / 90 days        | +30 / +15 |
| Modified in the last 90 days                  | −20       |
| An installer receipt with that id exists      | −40       |
| A command-line tool with that name is on PATH | −40       |
| No installed bundle ids could be read         | −30       |

A name mismatch alone scores at most 35, far below the threshold. Apple (`com.apple.*`), group containers and shared vendor folders (Google, Microsoft, JetBrains, Adobe, Docker, …) are never reported. `~/Library/Containers` and `Group Containers` are never opened because macOS protects other apps' data there.

## Large files, archives and backups (#32)

- **Media & large files** is an **opt-in** scanner, used by the Media & Personal and Full scan modes (`dsa scan --mode media`, or the Scan page). It lists only the media locations you choose (default Downloads, Desktop, Documents and Movies; never the home folder itself, Library, the Trash or hidden folders) up to ten levels deep: media and documents from 1 MB (configurable in Settings), archives and installers from 10 MB, other files from 100 MB, largest 10,000. Hidden folders, app and media library bundles, `node_modules`, links and hard-linked files are skipped. Results appear on the **Media & files** page, Trash only, never preselected.
- **Device backups** (`~/Library/Application Support/MobileSync/Backup`) are always protected and report-only. Their contents and device names are never read. Manage them in Finder. Listing them needs Full Disk Access; without it you get one warning explaining that.
- **Device firmware** (`.ipsw` in `~/Library/iTunes/* Software Updates`) is medium risk and can be moved to the Trash.

All of these are **personal data**: never preselected, never part of "select low-risk", shown with a "Personal" tag, and refused in permanent-deletion plans (Trash only). Use **Reveal in Finder** in the item details to look before you decide.

## Error, platform and permission behaviour

| Situation                         | Behaviour                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| Linux                             | Runtimes and large files work; app leftovers and device backups are reported as unsupported |
| Version manager missing           | Nothing reported for it                                                                     |
| Unreadable default/pin file       | Treated as absent (lower confidence, never higher)                                          |
| Symlinked pin or settings file    | Not followed                                                                                |
| Binary Info.plist and no `plutil` | App counted without bundle id; leftover scores drop                                         |
| macOS denies a personal folder    | `permission-denied` warning for that folder; scan continues                                 |
