# Dashboard guide

The dashboard is a local web UI served by the CLI. It uses the same scan, safety and cleanup engines as the command line.

## Starting it

```sh
npx developer-storage-analyzer          # interactive terminal: opens the dashboard
npx developer-storage-analyzer dashboard --port 4874 --no-open
```

The CLI prints a one-time launch link (`http://127.0.0.1:<port>/auth/<token>`). Opening it starts a browser session; the link cannot be reused. Press Ctrl+C in the terminal to stop the server. If the port is busy, the next ten ports are tried, then a random free port.

## Why Developer can be larger than Potential savings

Open **Potential savings** to see eligible items by category. **Recommended cleanup** includes only the low-risk subset that meets the recommendation rules. Tool commands that cannot be undone through the Trash require a manual choice.

Under **Review developer files and media**, open a category to inspect measured files. Choose **Choose project folders** to check which paths the project scanners cover. When the inventory lists dependency or build folders outside those paths, you can add their parent projects for this scan. Save recurring locations in **Settings → Scan roots**. Choose **Choose media folders** to change personal file coverage. Neither action selects files for cleanup.

## Scan on launch

When you open the dashboard it starts one **read-only deep storage scan**, without visiting the Scan page. `dsa dashboard` prints the scope in the terminal before the browser opens, and the Scan page shows it in the last scan report:

- the folders in **Settings → Scan roots**, or, if you set none, the conventional project folders that exist (`~/Projects`, `~/Developer`, `~/code` and similar). Never the whole home folder: with none of those present only the standard cache locations are checked;
- the standard developer cache locations (npm, Xcode, Homebrew, …);
- large media and personal files (videos, recordings, photos, audio, documents, archives, installers) in the media locations: Downloads, Desktop, Documents, Movies, Pictures and Music unless you choose others. Only names and sizes are read; the home folder itself, Library, the Trash, hidden folders and app libraries are never entered. Personal files are never selected for you and can only go to the Trash;
- excluded folders and disabled scanners are skipped, and opt-in scanners such as device backups and browser caches never run automatically.

For a developer-only automatic scan, turn off **Settings → Personal files → Full storage scan**. **Rescan** repeats the full scan; its menu also offers developer-only and media-only scans.

Progress shows the phase, current scanner, elapsed time, folders visited, items found, bytes found so far and a running breakdown by category. There is no percentage because the amount of work is unknown in advance. **Cancel scan** keeps what was found as a partial result (there is no pause). If Cancel arrives after the last scanner has finished, the scan is reported as completed with a note saying the cancel was not applied. Only one launch scan runs per dashboard process: a refresh, a reconnect or a second tab joins it. Turn the automatic scan off with **Settings → Scan automatically on launch**. Cleanup never starts automatically.

## Recommended cleanup

After a scan the dashboard preselects only items the safety package marks **★ Recommended**. An item is recommended only if **all** of these hold:

- eligible for cleanup and **low** risk (never medium, high, protected or unknown);
- not inside an application data folder (`~/Library/Application Support`, `~/.config`, `AppData/Roaming`), even when it is a cache;
- not personal data, and not in these categories: personal large files, device backups, app leftovers/app data, AI tools & models, SDKs & runtimes, Docker, Other;
- cleaned by moving it to the **Trash** (a tool's own clean command such as `brew cleanup` or `npm cache clean`, or permanent-only deletion, is never recommended);
- regenerable (a regeneration step is known) and, if it was found by evidence scoring, with **high** confidence;
- its size is measured (`exact` or `estimated`), fully readable, has something to reclaim and shares **no** hard-linked files (shared package stores such as pnpm's are excluded);
- not inside another recommended item (the outer one covers it; it is never counted twice).

Source code, credentials, configuration, documents and project roots are protected by the path rules before any of this applies. Each item shows why it was or was not recommended in its details. Recommended selections carry **★ Recommended**; items you add yourself carry **✓ Added by you**. **Select recommended** and **Select none** are on the Overview, Explorer and Cleanup pages. An item you deselect is remembered as **Excluded by you** and stays deselected after reloads and rescans (until you choose it again or press Select recommended). A refresh keeps your selection; a new scan invalidates any plan. Turn preselection off with **Settings → Preselect recommended items after a scan**. Nothing permanent is stored except those exclusions: there is no standing permission to delete. Review, the optional dry run, explicit confirmation and the final path revalidation are unchanged.

The Overview shows three figures: **Available** (free space reported by the volume), **Analyzed** (what the scan measured, with its share of used space) and **Potential savings** (an estimate for eligible items, with the recommended part). The disk card above them carries one coverage line: analyzed of used, a **Partial** marker when something could not be read, **Scan details** (the Scan page report: not analyzed storage, Trash, protected items, skipped folders, cloud files and how sizes are counted) and, on macOS, the optional **Extended Storage Access** switch. Selected storage is shown in the cleanup bar, measured recovered space in Cleanup and History. What a cleanup moved to the Trash is reported apart from freed space.

## Presentation preset (recordings)

`dsa dashboard --presentation` (or `DSA_PRESENTATION=1`) starts a dashboard whose sessions use the **dark theme** and **privacy masking**, without changing saved settings or anyone's normal theme. The Disk capacity and Available tiles are hidden, because they would show the real volume next to fixture data. Use it with a fixture home for demo recordings; see `docs/release/demo-recording.md`.

![Overview, dark presentation preset](../screenshots/dark/02-overview-results.png)

## Pages

| Page          | What it does                                                                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview      | Disk card with the storage bar and the coverage line, three figures, "Where is your storage going?" (all storage or cleanup items) next to Recommended cleanup, media and personal files by type, largest items |
| Scan          | Choose a mode (Developer, Media & Personal, Full), roots and categories or media locations, start or cancel a scan, live progress, warnings and per-scanner status                                              |
| Explorer      | Two tabs. **Cleanup candidates**: search, filter by category/risk/size, sort, group, storage map, item details, Reveal in Finder (macOS). **Files & folders**: read-only file browser (see below)               |
| Projects      | Detected projects with their artifacts, risk, reclaimable size, item details and a "Browse files" shortcut                                                                                                      |
| Media & files | Opt-in personal media from the chosen locations: kinds, filters, grid/list, local previews, Reveal, Open, Copy path, exact duplicates; Trash only, never preselected                                            |
| Cleanup       | Review the selection, then the review dialog: immutable plan, Trash or permanent deletion (typed DELETE), high-risk acknowledgement, dry run, confirm; per-item results                                         |
| History       | Past scans and cleanups, export as JSON (full or redacted), clear history                                                                                                                                       |
| Settings      | Scan roots, exclusions, disabled scanners, concurrency, theme, retention, default cleanup mode                                                                                                                  |

![Overview](../screenshots/overview-light.png)

### Selection bar and review dialog

What you select is kept per scan across pages, filters, views and reloads. A bar at the bottom of every page (except Cleanup) shows the count, estimate, categories and how many personal files are included, with **Clear**, **View list** (remove single items) and **Review and clean up…**. If a newer scan no longer finds a selected item, or no longer allows it, the item is dropped and the bar says how many.

The review dialog is the only way to start a cleanup. It creates the immutable plan when it opens, shows items, estimate, categories and method, a risk summary, an expandable item list, warnings and rejected items, and offers a dry run. Move to Trash is the default; the dialog says the space is freed only when you empty the Trash. Permanent deletion needs **DELETE** typed inside the dialog (the word is English in every language) and never applies to personal files. Escape closes the dialog and focus returns to the button that opened it; while a cleanup runs the dialog is locked and offers **Stop after current action**.

### Media & files

Run a **Media & Personal** or **Full** scan from the Scan page and choose the media locations (Downloads, Desktop, Documents, Movies, Pictures, Music, or any folder or external drive you add). The home folder itself, Library, the Trash and hidden folders are refused. The scan reads names and sizes only; it skips links, hard-linked files, bundles and `node_modules`.

The page groups files by kind and filters by size (50 MB to 5 GB, or custom), format, modified date, folder, duplicates (after **Find exact duplicates**) and selection, with five sorts, a grid and a list. Lists are windowed, so tens of thousands of files stay fast. Thumbnails and previews are made in the browser from the local server, which streams a file by its id in the latest scan, never by path, in a sandboxed response. Formats the browser cannot decode (HEIC in Chromium, RAW, documents) show an icon. **Open with default app** is refused for installers, archives and disk images.

## Growth trends

**History → Growth trends** plots on-disk and estimated reclaimable size for every completed scan in the
chosen range (7, 30, 90 days or all). **Show table** lists the same values for screen readers and exact
numbers. Below the chart, a summary gives the change over the range, the average per day, and the
categories growing most.

- Failed and cancelled scans are never plotted. Partial scans are plotted but left out of the summary.
- The summary only uses scans of the same folders as the latest scan, so adding a folder to Settings
  does not look like growth. Points where the folders changed are marked in the table.
- Category growth needs scans saved by 0.2.0 or later, and only counts categories measured at both ends.
- Everything is computed in the dashboard from the local history file. Nothing is sent anywhere.
  **Settings → History retention** controls how long scans are kept (default 90 days, at most 200
  scans).

## Comparing scans

**History → Compare scans** compares any two saved scans (needs at least two). It shows the change in
on-disk and estimated reclaimable size, then a table per category (new, gone, grew, shrank, same) and,
under **Projects**, the same per project.

- Every size is a scan-time estimate. A smaller number later is not proof of recovered space; measured
  free-space change only comes from cleanup reports, which are listed separately when a cleanup ran
  between the two scans.
- If the scans searched different folders, measured different categories (for example Docker was not
  available in one), or one was cancelled or partial, the result is marked _not fully comparable_ with
  the reasons. A category that was not measured in one scan shows "not comparable", never "gone".
- Each history entry keeps a compact breakdown: totals per category and the 40 projects with the most
  reclaimable space. A smaller project missing from one side is shown as "not comparable" because it may
  only be below that cut-off. Scans saved by versions before 0.2.0 have no breakdown: only totals are
  compared.
- No file contents, candidate lists or personal-file paths are stored in the breakdown; project folder
  paths are, the same as in the last-scan file. Delete history removes them.

## Scan roots

**Settings → Scan locations → Scan roots** lists the folders searched for projects (one per line; empty
uses common folders such as `~/Projects`). Each entry is checked when you save, read-only: the folder is
looked up and opened, nothing inside is read and links are not followed.

| Check                                                                                                 | Result                                                     |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Not an absolute or `~/` path, a file, or a symbolic link                                              | Refused; add the real folder instead                       |
| `/`, or a system location such as `/usr`, `/System`, `/etc`                                           | Refused                                                    |
| Not found right now (for example an unplugged drive)                                                  | Kept; skipped while absent                                 |
| The operating system refuses to list it                                                               | Kept, with how to allow access (macOS: Privacy & Security) |
| Listed twice, or inside another root                                                                  | Saved once / dropped, since the outer root covers it       |
| Your home folder or above it, or inside a personal folder (Documents, Desktop, Downloads, Library, …) | Needs an explicit confirmation the first time              |

Adding a root never relaxes the cleanup rules: personal files, source code, credentials and protected
locations stay ineligible wherever they are found.

## Duplicates

**Duplicates** finds files with identical content under the folders you enter (default: your scan
roots), from a minimum size of 1, 10 or 100 MB. It is a report: nothing is selected, changed or deleted.
Use **Reveal** to look at a copy in Finder and decide yourself.

- Files are grouped by size first. Only files that share a size are read: the first 64 KB, then the
  whole file (SHA-256). Reading large files takes time; **Cancel** stops the search and keeps a partial
  result.
- Symbolic links are never followed, other disks or volumes inside a folder are not entered, and hard
  links to one file count as one copy (listed as "hard link: same data, no extra space").
- Skipped: version control (`.git`), dependency and build trees (`node_modules`, `.venv`, `Pods`,
  `DerivedData`, …), app bundles, the Trash, credential folders (`.ssh`, `.aws`, Keychains, …), the
  private folders excluded from scans (Documents, Desktop, Downloads, Library, …) unless you enter a
  folder inside one, and your own exclusions. `/` and system folders cannot be searched.
- The search stops after 500,000 files and shows the 500 groups with the most extra space.
- Results stay in memory and are never saved to history or reports.

## Files & folders

A genuine, **read-only** filesystem view. It starts in your first scan root and can go up to your home folder; other scan roots appear under **Location**.

- Regular and hidden entries (toggle **Show hidden files**), breadcrumbs and **Up**.
- Sort by name, size, kind or modification date; filter the current folder; show only folders, files or cleanup candidates.
- File sizes come from the filesystem (allocated blocks). Folder sizes come from the latest scan, or are measured on demand with **Measure** / **Calculate folder sizes** (no links followed, one filesystem, read-only).
- **Copy path** copies the full local path; **Reveal** opens the containing folder with the item selected (Finder on macOS, File Explorer on Windows, the file manager on Linux).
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
- **Reveal** sits next to every item that can be cleaned up (Overview recommendations, Explorer rows and details, Projects, Personal, and the Cleanup review) so you can look before you delete. It is read-only: it opens the containing folder with the item selected and never opens, runs or changes the item.
- Reveal only accepts existing, canonical paths that are scan results or that the read-only explorer may list (never credential stores or privacy-protected folders), and runs a fixed program without a shell: `/usr/bin/open -R <path>` (macOS), `explorer.exe /select,<path>` (Windows), or the freedesktop `FileManager1.ShowItems` D-Bus call with an `xdg-open <containing folder>` fallback (Linux).

See [threat model](../security/threat-model.md) for details.

## Accessibility

Light and dark themes, a skip link, keyboard-reachable navigation, labelled form controls, risk shown with icon and text (never colour alone), a table alternative for every chart, and reduced-motion support.

## Checking older projects

Open **Potential savings** and expand **Additional project folders to check** to inspect the suggested locations. **Scan with these folders** runs a new Smart Scan with up to 64 project roots in total. It does not save new defaults. Eligible dependencies and generated output appear in the new estimate. Open the project subtotal and sort by **Oldest modified first** to review individual projects. Modification dates alone cannot establish whether a project is still in use.

## During and after cleanup

The progress bar counts completed actions, including failures and skips. An animated bar means the dashboard is waiting for execution updates or the final report. **Stop after current action** allows the current operation to finish.

On macOS, **Open Trash** lets you review moved items in Finder. Emptying the Trash is a separate manual action that also affects unrelated items in it. **Restart Mac…** asks for confirmation before requesting the system dialog. A restart is optional and does not empty the Trash.

### Checking space after cleanup

Overview shows current available space separately from potential savings. Open Trash to review files in Finder. Empty it manually only after checking everything inside. Refresh the card after restoring or emptying items, then rescan to refresh the storage map. The estimate excludes future cleanup and shared hard links. Missing or incomplete readings leave the projection unavailable.

### Developer storage and potential savings

The left panel counts allocated bytes from inventory categories once. Counts refer to files. A targeted scan may not have a file inventory. Use the category links to inspect specific paths.

The right panel counts eligible developer candidates only. The 90-day label describes the project's last recorded modification and never changes eligibility. Expand a group to read regeneration instructions, inspect an item or change its selection. The coverage message distinguishes targeted, partial and in-progress scans; an empty result does not imply that unscanned locations are clean. Developer selected counts only eligible developer opportunities. The separate scope summary states how many other items are selected. **Review all selected (all categories)** opens the shared selection, including any other categories selected elsewhere, without executing cleanup.

Smart actions depend on scan coverage, eligible opportunities and measured Trash. Preview opens Finder on macOS. Emptying remains manual. Refresh on return to compare measured space with the estimate.

### Overview V2 and global review

After a scan, open **Review & cleanup** in the bottom bar, even with zero items selected. Expand a group, then a project or folder. Search the scan by name, path, project or group. Filter by category, risk or selection and sort within groups. **Load more** shows another batch. Folder contents load on demand, so search covers indexed results, not every descendant on disk. Inventory totals may describe the same space as individual rows. Never add them to the candidate estimates.

Use **Details** for eligibility and recovery information. **Explorer** opens the location in the app. **Return to review** restores the same scan's filters, expanded rows and scroll position. Finder reveal depends on platform support and path validation. Check individual eligible rows to include them. Cancel closes the browser and retains your selection. Clear removes it. **Review selection** opens a separate confirmation with dry run and risk checks.

The six cards summarize measured usage. Expand Developer for the detailed breakdown. The hatched area represents used space outside the analysis. Extended access can help with permission errors but cannot expand a targeted scan into a full inventory. Inspect the scan report for skipped roots, exclusions, limits and errors. Complete analysis can still leave unaccounted space.

A dependency or build folder can appear in the storage map without a verified cleanup target. Check project roots and the item details. Low risk alone does not imply automatic selection. Recommendations require a reversible cleanup method, regeneration information and other safety checks. Commands run by external tools, shared files and deliberate exclusions can reduce the selection. Personal files require individual review and can only go to Trash. Recovered reports measured free-space change, which can also reflect unrelated disk activity.

### Project review and isolated sessions

A yellow **Isolated home** banner means the dashboard is measuring an alternate folder. The disk gauge may still refer to the physical disk. Launch the installed dashboard normally without a home override to inspect your own files. Use **Complete analysis** to include a home inventory. The developer scanner searches configured or conventional project roots. The inventory also finds project markers outside those roots. A marker may identify a nested package or an example. It does not prove that a folder is disposable.

Open **Review projects** or expand **Local projects** in Review & cleanup. Filter by name or path, then choose **Review project**. The folder timestamp describes directory metadata. The size breakdown uses the scan's allocated bytes. Project and personal review sizes describe alternative scopes. They can overlap the potential already shown for individual artifacts. Group checkboxes affect only filtered low-risk, Trash-eligible nonpersonal opportunities. Personal items need individual selection.

Use the generated-files list to keep the project. Whole-project removal is a separate high-risk operation. The dry run checks the current folder identity and contents, then shows a typed confirmation. Verify backups yourself. Loose branch references and a local remote URL are incomplete evidence. The app does not run Git hooks, contact remotes, determine working tree cleanliness or prove that any commit was pushed. A changed tree, linked checkout, nested project, unsupported location or missing measurement can prevent removal. A successful move invalidates the scan and starts a fresh analysis. Restore from Trash if needed. The app never empties Trash.
