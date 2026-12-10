# Dashboard guide

The dashboard is a local web UI served by the CLI. It uses the same scan, safety and cleanup engines as the command line.

## Starting it

```sh
npx developer-storage-analyzer          # interactive terminal: opens the dashboard
npx developer-storage-analyzer dashboard --port 4874 --no-open
```

The CLI prints a one-time launch link (`http://127.0.0.1:<port>/auth/<token>`). Opening it starts a browser session; the link cannot be reused. Press Ctrl+C in the terminal to stop the server. If the port is busy, the next ten ports are tried, then a random free port.

## Pages

| Page     | What it does                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview | Disk capacity, estimated reclaimable space, storage by category (chart with table view), risk distribution, largest items, recent cleanups                                                        |
| Scan     | Choose roots and categories, start or cancel a scan, live progress, warnings and per-scanner status                                                                                               |
| Explorer | Two tabs. **Cleanup candidates**: search, filter by category/risk/size, sort, group, storage map, item details, Reveal in Finder (macOS). **Files & folders**: read-only file browser (see below) |
| Projects | Detected projects with their artifacts, risk, reclaimable size, item details and a "Browse files" shortcut                                                                                        |
| Cleanup  | Review selection, choose Trash or permanent deletion, build an immutable plan, acknowledge high-risk and permanent actions, dry run, confirm and see per-item results                             |
| History  | Past scans and cleanups, export as JSON (full or redacted), clear history                                                                                                                         |
| Settings | Scan roots, exclusions, disabled scanners, concurrency, theme, retention, default cleanup mode                                                                                                    |

![Overview](../screenshots/overview-light.png)

## Files & folders

A genuine, **read-only** filesystem view. It starts in your first scan root and can go up to your home folder; other scan roots appear under **Location**.

- Regular and hidden entries (toggle **Show hidden files**), breadcrumbs and **Up**.
- Sort by name, size, kind or modification date; filter the current folder; show only folders, files or cleanup candidates.
- File sizes come from the filesystem (allocated blocks). Folder sizes come from the latest scan, or are measured on demand with **Measure** / **Calculate folder sizes** (no links followed, one filesystem, read-only).
- **Copy path** copies the full local path; **Reveal** opens Finder on macOS.
- States: _Permission denied_, _Privacy-protected_ (Desktop, Documents, Downloads, Mail, Messages, other apps' containers, iCloud Drive… are listed but never opened, so browsing never triggers a macOS prompt), _Credential store_ (`.ssh`, `.gnupg`, `.aws`, Keychains…), _Symbolic link_ (target shown, never followed) and _Other volume_.
- Each row is either a **Cleanup candidate** (verified by a scanner, with its risk and eligibility), **Report only**, or **Discovered**. Seeing a file never makes it cleanable; only candidates from the latest scan can be selected.

## Storage map

The treemap colours tiles by storage family (JavaScript, package caches, build output, Apple & Android, AI & containers, language toolchains, editors & tools, other) in a fixed order checked for colour-vision deficiencies in both themes. Hatched tiles are report-only. Click a legend chip or a group to zoom in; click a tile for its details. The table view lists the same items.

## Privacy mode

Turn on **Privacy** in the sidebar (or Settings › Privacy) before screen sharing or recording. Every path is then masked: your home folder becomes `~`, other `/Users/<name>` folders become `/Users/<user>` and e-mail addresses `<email>`. Copy path still copies the real path for local use. History › **Export redacted report** applies the same rules to the JSON export, as does `--redact` in the CLI. File contents, credentials and environment variables are never shown in any mode.

## Size terms

- **Allocated size**: disk blocks actually used, each hard-linked file counted once.
- **Logical size**: the sum of file lengths.
- **Estimated reclaimable**: allocated blocks of files with a single link. Files shared through hard links (for example the pnpm store) are not counted because deleting one link frees nothing.

## Security model

- Binds to `127.0.0.1` only. Requests with any other `Host` header are rejected (DNS rebinding defence).
- Session cookie is `HttpOnly; SameSite=Strict` and is issued only through the one-time launch link.
- Every API call needs the `X-DSA-CSRF` header; foreign `Origin` and cross-site `Sec-Fetch-Site` requests are rejected.
- Strict Content Security Policy, no CORS, no external network requests, no telemetry.
- Reveal in Finder only accepts paths from the latest scan and runs `/usr/bin/open -R` without a shell.

See [threat model](../security/threat-model.md) for details.

## Accessibility

Light and dark themes, a skip link, keyboard-reachable navigation, labelled form controls, risk shown with icon and text (never colour alone), a table alternative for every chart, and reduced-motion support.
