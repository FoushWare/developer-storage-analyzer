# Storage UX redesign and media management (0.4.0-beta.1)

Milestone: **Storage UX Redesign & Media Management** (#101–#107). This page records the
audit, the design decisions, the acceptance criteria and the measured results. The product
stays what it was: an npm CLI (`npx developer-storage-analyzer`, `dsa`) that starts a
loopback server and opens the dashboard in the default browser. No desktop shell, no
installer, no background service, no new runtime dependency.

## 1. Audit (0.3.0 baseline)

| Area        | 0.3.0 behaviour                                                                                                     | Problem                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Overview    | Five figures, a recharts bar chart by category, a recommended list                                                  | No disk capacity context; "not analysed" space invisible; chart not interactive                   |
| Storage map | Treemap in Explorer only                                                                                            | No drill-down path; no link between the map and a list; protected/report-only not distinguishable |
| Selection   | Kept per scan, but only visible as a badge on Cleanup                                                               | Users lost track of what was selected while browsing pages                                        |
| Cleanup     | Inline steps; permanent deletion confirmed by a typed word at the end of a long page                                | Easy to miss what is about to happen; no single review moment                                     |
| Personal    | "Personal files" page: opt-in `large-files` scanner, 4 fixed folders, ≥100 MB archives / ≥500 MB files, 200 results | No media types, no previews, no filters, no grid, no way to choose folders                        |
| Scan        | One flow: roots + categories                                                                                        | No way to say "only my media" or "everything"                                                     |
| Bundle      | One 949 KB JS file on first load (recharts included)                                                                | Slower first paint for the Overview                                                               |

Baseline screenshots: `reports/storage-ux-0.4.0/before/` (project files), captured with
`SHOTS_PHASE=before` from `scripts/ux-shots` on the synthetic demo home.

## 2. Design decisions

- **Sunburst, not treemap or segmented bar, for the Overview map.** A segmented bar shows
  one level only. A treemap is good for "what is big" but its nesting is hard to read and
  drill-down loses context. The sunburst keeps the path visible (centre = focus,
  breadcrumbs above), puts families → categories → items on rings, and pairs naturally
  with a synced list. The Explorer keeps its treemap for flat browsing. The sunburst is a
  hand-written SVG (no chart library on the first screen).
- **Disk bar with "used, not analysed".** Developer storage, personal files, the used space
  we did not analyse (striped) and free space are separate, so discovered space is never
  presented as the whole disk. Demo disk sizes come only from `DSA_DEMO_DISK` in an
  isolated test home.
- **Group checkboxes are tri-state and conservative.** A group selects only eligible,
  non-personal, low- or medium-risk items. Personal files and high-risk items are always
  ticked one by one. Report-only and protected slices are hatched/grey.
- **Persistent selection bar.** A sticky region on every page (except Cleanup, which has
  its own steps) shows count, estimate, categories and personal count, with Clear, a list
  to remove single items, and "Review and clean up…". When a new scan drops selected items
  (gone or no longer allowed), the bar says how many.
- **One review dialog for every cleanup.** Native `<dialog>` (`showModal`): focus trap,
  Escape closes, focus returns to the opener, locked while running. It creates the
  immutable plan on open, shows items/estimate/categories/method, a risk summary, an
  expandable item list and warnings. Trash is the default and says the space is freed only
  when the Trash is emptied. Permanent deletion needs `DELETE` typed inside the dialog
  (case-insensitive, the word stays English in Arabic) and is refused for personal files.
  A ref guard prevents double submission. Plans and execution-time revalidation are
  unchanged on the server.
- **Media & files replaces Personal files.** Kind rail (videos, screen recordings, photos,
  screenshots, audio, documents, archives, installers & disk images, other), toolbar
  filters (search, size presets 50 MB–5 GB and custom, format, modified range, folder,
  duplicates, selection), five sorts, grid and list views. Filters persist per tab
  (sessionStorage). "Last opened" is shown as unknown: modification time is not last use.
- **Previews stay local and passive.** `GET /api/media/content?id=` streams a file of the
  latest scan by candidate id only (never a path), after `lstat` + `realpath` re-checks and
  `O_NOFOLLOW`, with `Content-Security-Policy: default-src 'none'; sandbox`, `nosniff`,
  byte ranges for seeking, and only for image/video/audio formats the browser decodes
  itself (never SVG, HTML or PDF). Thumbnails are made in the page from that stream, scaled
  to 320 px JPEG data URLs, three at a time, cached in memory (300 entries). Nothing is
  written to disk, nothing leaves the machine. "Open with default app" is refused for
  installers, archives and disk images.
- **Scan modes.** Developer (0.3.0 behaviour, personal scanners never run), Media &
  Personal (only the chosen media locations; developer scanners off) and Full (both).
  Media locations are validated like scan roots and must not be the home folder or above,
  Library, the Trash or hidden folders. They are saved in Settings and used by the CLI
  `dsa scan --mode media`.
- **Lazy pages.** Overview, Scan and Cleanup ship in the first bundle; Explorer, History
  (recharts), Media, Projects, Applications, Duplicates and Settings load on first visit.

## 3. Acceptance criteria and evidence

| #   | Criterion                                                                                                          | Evidence                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| A1  | Overview shows capacity, used, available, discovered, reclaimable, selected, recovered; "not analysed" is separate | `StorageFigures`; screenshot 01                                                                  |
| A2  | Map drills down with breadcrumbs and back; the list mirrors the focused level                                      | E2E "storage map drills into a family and back"                                                  |
| A3  | No double counting: nested candidates and hard links counted once; overlapping media locations count files once    | `outermostOnly`, engine dedupe; integration "overlapping media locations", "full scan"           |
| A4  | Selection persists across filters, views, pages and reload                                                         | E2E "media page … selection that persists"                                                       |
| A5  | Personal files, high-risk and protected items are never auto- or bulk-selected                                     | `bulkSelectable`; integration "never preselected or recommended"; E2E (no checked boxes)         |
| A6  | Cleanup only through the review dialog; Escape/focus restore; typed DELETE for permanent; one submit               | E2E "cleanup review, dry run, and safe fixture cleanup to Trash"; Arabic E2E                     |
| A7  | Personal files are Trash-only                                                                                      | integration "cannot be planned for permanent deletion"; E2E permanent notice                     |
| A8  | Media scan reads only chosen locations; refuses home, Library, Trash, hidden; skips links, bundles, hard links     | integration "media scan lists only …", "skips …", "refuses broad or protected …"                 |
| A9  | Preview by id only, sandboxed, ranges, re-checked; installers never opened                                         | integration "media preview and open endpoints" (8 tests); E2E preview headers                    |
| A10 | Large libraries stay responsive (windowed lists, lazy thumbnails)                                                  | `scripts/measure-media-ui.mjs`: 20 cards / 17 rows in the DOM for 9,572 files                    |
| A11 | Startup, package size, memory and developer scan do not regress beyond noise                                       | section 4                                                                                        |
| A12 | English and Arabic for every new string; RTL layout                                                                | i18n unit tests (key parity, Arabic script, placeholders); Arabic E2E incl. phone width on Media |

## 4. Measurements (Linux container, Node 22, 4 vCPU; not a Mac)

Before = 0.3.0 (`master` 857b8f2, built in a separate worktree). After = this branch. The
two builds were measured back to back and alternated (base, after, base, after) so that
container drift affects both. Commands: `node scripts/measure-footprint.mjs --browser`,
`node scripts/benchmark.mjs`, `node scripts/benchmark.mjs --media 20000`,
`node scripts/measure-media-ui.mjs`. Raw JSON: `reports/storage-ux-0.4.0/` (project files).

| Measure                                | Before (two runs)        | After (two runs)                                                                           | Change                                |
| -------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------ | ------------------------------------- |
| npm package, packed                    | 1,328,431 B              | 1,480,555 B                                                                                | +152 KB (+11.5%), see below           |
| of which code (CLI bundle + dashboard) | —                        | —                                                                                          | +26.5 KB (+2.0%)                      |
| of which README images                 | —                        | —                                                                                          | +125 KB (2 new, 4 replaced)           |
| Dashboard first-screen JS + CSS        | 970,113 B (gzip 270,808) | 466,206 B (gzip 135,108)                                                                   | −52%; other pages load on first visit |
| `dsa --version` median                 | 114 / 127 ms             | 105 / 120 ms                                                                               | no change (noise ±15 ms)              |
| Dashboard ready (URL printed)          | 125 / 129 ms             | 120 / 131 ms                                                                               | no change                             |
| Dashboard idle RSS                     | 65.1 / 65.2 MB           | 65.3 / 65.3 MB                                                                             | +0.2 MB                               |
| Browser first page (heading visible)   | 214 / 187 ms             | 161 / 151 ms                                                                               | about −20%                            |
| Server RSS after first page            | 67.3 MB                  | 67.6–67.7 MB                                                                               | +0.3 MB                               |
| Developer scan, 12,000 files, median   | 1,212 ms, peak 91 MB     | 1,044 ms, peak 93 MB                                                                       | no regression                         |
| Media scan, 20,000 files (new)         | —                        | 2,244 ms, peak 214 MB                                                                      | 10,000 results kept (cap)             |
| Media page, 9,572 files (new)          | —                        | first card 40 ms warm (550 ms cold), list view 76 ms, scroll to end 16 ms, page heap 23 MB | 20 cards / 17 rows in the DOM         |

**Why the package grew.** The code itself grew by 2% (media scanner, endpoints, new
pages). Most of the increase is README screenshots, which the package must carry because
the npm README loads them from the package through jsDelivr. They are never loaded by
the CLI or the dashboard. Recommended follow-up: now that the repository is public, the
README could load images from GitHub and stop shipping them (about −1 MB unpacked).

After a 10,000-result media scan the server holds about 200 MB (the full scan result in
memory); see limitations.

## 5. Known limitations

- Verified on Linux (unit, integration, Playwright E2E with a darwin platform override)
  only. **Not yet verified on a physical Mac** (Finder reveal/open, macOS folder prompts,
  HEIC preview in Safari).
- HEIC, RAW and most documents have no thumbnail in Chromium; an icon is shown.
- Files on other volumes can be found, previewed and revealed, but cleanup may refuse them
  (outside approved roots, or cross-volume Trash).
- "Last opened" is not read; it is shown as unknown rather than guessed from file dates.
- Server memory grows with very large media results (about 200 MB at the 10,000 cap).
- The disk figures use the startup volume only.
