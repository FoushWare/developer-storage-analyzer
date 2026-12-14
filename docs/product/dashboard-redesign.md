# Dashboard experience redesign (0.4.0-beta.3)

Status: implemented on branch `claude/project-thread-lyc0sv` (draft PR). Not merged, not published.
Starting point: 0.4.0-beta.2 (master `513904b`).

The goal is a dashboard that is visual first, simple for a first-time user and still complete for a
developer: one consistent design system, one app shell, and every page rebuilt on it. The product
architecture does not change: `npx developer-storage-analyzer` / `dsa` start the same loopback
server and open the same browser dashboard. No Electron, Tauri, native app, daemon, framework
migration, paid service, external API, telemetry or cloud dependency was added. The only new
dependency is `@axe-core/playwright`, a dev dependency used by the accessibility test.

## Audit of 0.4.0-beta.2 (what changed and why)

| Finding in beta.2                                                                                                         | Change                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flat top navigation with ten text tabs; no grouping, no status, no icons                                                  | Grouped sidebar (Workspace / Storage / Management) with icons, cleanup badge, live scan dot, disk status, collapse to icons                               |
| Each page invented its own header, buttons and spacing                                                                    | One page header (title, one-line subtitle, page actions slot) and shared components                                                                       |
| Cleanup bar was `sticky` inside the page; on short pages it floated mid-screen                                            | Bar is the last row of the content column: anchored to the viewport bottom and never on top of content                                                    |
| Overview mixed scan logs, explanations and figures at the same level                                                      | Command center: disk card, five KPIs, storage map, recommended cleanup, largest consumers; logs and measurement notes in disclosures                      |
| Discovered, estimated reclaimable and measured free-space change were easy to confuse                                     | Three separate KPIs with their own wording ("Discovered", "Est. reclaimable", "Recovered (measured)")                                                     |
| Scan categories: an "all" state that hid which categories were really scanned; categories off in Settings looked selected | Every category is a visible check tile; Select all / Deselect all; a category whose scanners are all off is unticked, disabled and says "off in Settings" |
| Explorer category was a dropdown; detail opened as a centred dialog                                                       | Category rail with size and count, compact toolbar, breadcrumbs, details in a side drawer                                                                 |
| Media filters took a full row of selects                                                                                  | Kind rail, search, sort and a "Filters" toggle (open when a filter is active); grid/list switch                                                           |
| Applications, Duplicates and History were long tables                                                                     | Filter tiles, list/grid, app tiles; duplicate groups as cards with previews; KPIs and charts first, tables in disclosures                                 |
| Settings was one long form with a single save button at the end                                                           | Sectioned settings with a side index, a sticky save bar showing unsaved/saved state, Discard, and a guard when leaving with changes                       |
| Some text and primary buttons failed WCAG AA contrast; some names did not contain their visible label                     | New tokens pass axe (WCAG 2.1 A/AA) on every page in English and Arabic, dark and light                                                                   |

## Design system

Defined in `apps/dashboard/src/index.css` (tokens and component classes in `@layer components`, so
Tailwind utilities still override them), `components/ui.tsx` and `components/Icon.tsx`.

- **Tokens.** Surfaces `--page`, `--surface`, `--surface-2`, `--surface-3`, `--sidebar`; ink
  `--ink`, `--ink-2`, `--ink-3`; lines `--hair`, `--hair-strong`; accent `--accent`,
  `--accent-ink`, `--accent-fill` (filled buttons), `--accent-soft`; semantic `--good`,
  `--warning`, `--serious`, `--critical`, `--protected` with `-ink` and `-soft` variants; seven
  category colours `--cat-1..7` plus `--cat-other` and `--cat-personal`; radii `--r-sm`, `--r`,
  `--r-lg`; elevation `--shadow-1`, `--shadow-2`; shell sizes `--sidebar-w`, `--bar-h`. Dark is
  the reference theme; light has the same roles.
- **Typography.** System UI stack with Arabic fallbacks (Noto Sans Arabic, Geeza Pro); 14 px base;
  roles `.t-page`, `.t-section`, `.t-eyebrow`, `.t-figure`; tabular numbers for sizes.
- **Icons.** One inline SVG line set (`Icon`, 50+ glyphs) drawn locally; direction-aware chevrons
  flip in Arabic. No icon font or remote asset.
- **Controls.** `.btn` (+ `-primary`, `-danger`, `-ghost`, `-sm`, `-lg`), `.icon-btn`, `.input`,
  `SearchField`, `ToolbarSelect`, `.seg` segmented control, `ViewToggle`, `.chip`, `.check-tile`,
  `.option-card`, `.rail-item`.
- **Surfaces.** `.card`, `Section`, `Kpi`, `.strip` (status strip), `Disclosure`, `Notice`,
  `Empty`, `.meter`, tables `table.data`.
- **Overlays.** Native `<dialog>` `Modal` (focus trap, Escape, focus return) with `variant="drawer"`
  for side details; toasts; the selection bar.
- **Risk.** Risk is always text plus colour plus shape (`RiskBadge`), never colour alone.
- **Motion.** Short slide/fade for drawers only; `prefers-reduced-motion` turns it off.

## App shell

- Sidebar groups: Workspace (Overview, Scan), Storage (Explorer, Projects, Media & files,
  Applications, Duplicates), Management (Cleanup, History, Settings). Footer: disk status meter and
  collapse. Collapsed state is remembered.
- Global header (56 px, above every page, stays while scrolling, independent of the sidebar):
  "Local only" note, English / العربية (each in its own language; switching keeps the page,
  results, filters and selection and flips the direction), System / Light / Dark, privacy mode and
  Settings. Page actions such as Rescan stay in each page's own header.
- Below 768 px the sidebar becomes a top bar with horizontal navigation.
- Content scrolls independently; navigation resets scroll and moves focus to the page.
- Page header: `h1`, one-line description (the Overview shows its scan status line instead,
  through `PageStatus`), page actions portal (`PageActions`).
- Cleanup selection bar: shown on every page except Cleanup whenever anything is selected; it is a
  grid row under the scroll area, so it is always at the bottom of the viewport and never covers
  content.

## Pages and acceptance criteria

Each criterion is checked by the E2E suite (`tests/e2e`) unless marked "screenshot".

1. **Overview** (simplified after the Mac UX review). Under the title one status line: kind of
   scan, duration, age, the number of problems when partial (unreadable folders, failed scanners;
   informational notes do not count), and View report, which opens the report on the Scan page.
   States: not scanned yet, running, completed, partial, cancelled (partial results), failed. Then
   disk capacity/used/available with a segmented bar (developer, personal, not analysed, free);
   KPIs Available, Discovered (developer · personal), Media & personal files, Est. reclaimable,
   Selected, Recovered (measured); storage map (sunburst + list, media kinds inside Personal files)
   beside recommended cleanup; media and personal files by type (size, count, proportional bar,
   each opening Media & files filtered to that type) with the largest personal files, or a one-line
   offer to scan media when the last scan did not include it; largest storage consumers (developer
   and personal, outermost items only); risk distribution with "how sizes are measured" beside
   recent cleanup activity. No scan report, coverage list or scan settings on the Overview.
2. **Scan.** Developer / Media & Personal / Full as radio cards; scan locations; media locations;
   category check tiles with Select all / Deselect all; categories off in Settings are unticked and
   disabled; advanced scanner configuration collapsed; run summary and a single Start button that
   explains why it is disabled; live progress with cancel and partial results; **Last scan report**
   (full width): outcome, partial reason, what was and was not scanned, launch scope with media
   locations, statistics, permission warnings, scanner errors and scanner status; last-scan summary
   with per-scanner status in a disclosure.
3. **Explorer.** Category rail with sizes and counts; search, risk, minimum size, sort, group,
   "cleanable only"; table and treemap; breadcrumbs; details drawer; persistent selection; file
   browser tab unchanged in behaviour (read-only).
4. **Projects.** List and grid; technology marks and package manager; dependency/build/cache meter;
   reclaimable artifacts; activity signals; expandable details with regeneration commands; "never
   called abandoned from dates alone" note; high-risk items never auto-added.
5. **Media & files.** Kind rail with counts and totals; large thumbnails; grid/list; search, sort,
   filters toggle; image/video/audio preview in a drawer; explicit selection only; Trash only;
   windowed rendering (20 cards / 17 rows in the DOM for 10,000 files).
6. **Applications.** Filter tiles (all, removable, review, protected); list/grid; size, last used,
   times opened, source, state; "Unknown" stays unknown; review and Trash-only removal flow
   unchanged.
7. **Duplicates.** Folder chips and "use my media locations"; minimum size; progress and cancel;
   groups with copies side by side and previews; no checkboxes (report-only); does not guess an
   original.
8. **Cleanup.** Steps (Review, Confirm, Results); KPIs; items grouped by category with per-item
   deselect; choice of Trash / permanent / dry run explained; the existing review dialog (immutable
   plan, typed DELETE for permanent) unchanged; results first, with per-item outcomes and links to
   rescan and history.
9. **History.** KPIs; growth trends chart; cleanup timeline with estimated vs measured; scan
   comparison; all scans in a disclosure; export, redacted export and delete history unchanged.
10. **Settings.** Sections General, Appearance and language, Scan locations, Developer scanners,
    Personal files (opt-in), Cleanup preferences, Performance, Privacy and history, Advanced; side
    index; sticky save bar with unsaved/saved state and Discard; a confirmation before leaving with
    unsaved changes; root consent flow unchanged.

## Full storage scan by default

Requested by the maintainer in the Mac UX review (2026-12-14): the first automatic scan and Rescan
cover developer storage and media. `Settings.launchScanMode` (`full` default, or `developer`)
replaces the `autoScanIncludeMedia` opt-in, which is still parsed but ignored, so settings saved by
0.4.0-beta.2 also get the full scan. Default media locations: Downloads, Desktop, Documents,
Movies, Pictures, Music (app libraries such as `*.photoslibrary` are packages and never entered).
`dsa dashboard` prints the scope (`App.launchPlan()`) before opening the browser, and the report's
launch scope lists the media locations. Developer-only and media-only scans stay in the Rescan menu
and on the Scan page. `dsa scan` (CLI) keeps its developer default. Personal files are deduplicated
against developer items (a file inside a listed build folder is counted once, as part of it).

## Safety and privacy

No change to `packages/safety` or `packages/cleanup`. The launch scan includes the media scanner
by default (above); it reads names and sizes only, never selects anything, and personal files stay
Trash-only. The only other server addition is a read-only `GET /api/applications/icon?id=` (CSRF-checked, by inventory id, sandboxed
response headers) for application icons. Eligibility, protected paths, symlink protection, immutable
plans, typed DELETE, Trash-only personal files, report-only duplicates and the loopback-only server
are untouched; the E2E suite exercises them through the new UI. All testing used synthetic fixtures
in temporary homes.

## Measurements (Linux container, Node 22.23.5, 4 CPUs)

`node scripts/measure-footprint.mjs --runs 10 --browser` and
`node scripts/measure-media-ui.mjs --files 10000 --runs 3`, before = 0.4.0-beta.2 package, after =
this branch. Machine-dependent; repeat on the Mac before release.

| Measure                                   | beta.2      | redesign    | Change                              |
| ----------------------------------------- | ----------- | ----------- | ----------------------------------- |
| First-screen JS + CSS                     | 494,146 B   | 542,483 B   | +48.3 KB (+10%)                     |
| First-screen JS + CSS, gzip               | 142,419 B   | 154,565 B   | +12.1 KB (+9%)                      |
| Lazy page chunks                          | 553,250 B   | 571,136 B   | +17.9 KB                            |
| Packed tarball                            | 1,488,927 B | 1,507,490 B | +18.6 KB                            |
| `dsa --version` (median)                  | 103 ms      | 107 ms      | noise                               |
| Server ready (median)                     | 100 ms      | 110 ms      | noise                               |
| Server idle RSS                           | 66.3 MB     | 66.4 MB     | same                                |
| First page in headless Chromium (median)  | 116 ms      | 122 ms      | +6 ms                               |
| Media page, 10,000 files: first card      | 29 ms       | 29 ms       | same                                |
| Media page: switch to list / scroll end   | 62 / 7 ms   | 63 / 8 ms   | same                                |
| Media page: cards / rows in the DOM       | 20 / 17     | 20 / 17     | same                                |
| Media page: JS heap after GC (settled)    | 23.1 MB     | 23.1 MB     | same                                |
| Media scan of 10,000 files (one run each) | 1,416 ms    | 1,691 ms    | scanner unchanged; single-run noise |

The first-screen increase is the shell, the icon set and the new Overview, all in the entry chunk;
every other page stays lazily loaded.

## Known limitations

- Application icons: the app's own icon is shown when its bundle names an icns file with PNG
  entries (most apps). The server cuts the PNG out of the file as it is (no `sips`, no image
  library, no new dependency), by inventory id only, reading only `Contents/Resources/<name>.icns`
  (no links, at most 16 MB, PNG at most 1 MB, cached in memory). Apps that ship only an asset
  catalog (`Assets.car`) or old non-PNG icons keep the generated letter tile. Technology marks on
  Projects stay monograms (no third-party logos shipped).
- Duplicate previews appear only for files that the last media scan also found; other copies show
  a file icon.
- The treemap and sunburst are mouse/keyboard navigable through their lists; the SVG itself is a
  labelled image, not a keyboard widget.
- Accessibility is verified with axe (no serious or critical findings) and keyboard tests; it has
  not been tested with VoiceOver by a person.
- Measurements above are from the Linux container; Mac (M2, 8 GB) acceptance needs approval.
