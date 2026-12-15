# Storage discovery: root cause and real-device reconciliation

Scope: milestone 11 "Comprehensive Storage Discovery & Accuracy" (#123–#130, #65),
PR #131. All figures are measured. A field marked "not measured" was not
reported by the run that produced the row; nothing is estimated.

## 1. Symptom (0.4.0, user's Mac)

Capacity 245.11 GB, used 231.7 GB. Dashboard: Discovered 11.7 GB (developer
11.1 GB, personal 615.5 MB), "Used but not analyzed" 220 GB, reclaimable 1.3 GB,
full scan 4.7 s.

## 2. Root cause (code at 16ae67d)

1. "Discovered" was the sum of cleanup candidates, not an inventory. Anything
   that was not a candidate was never counted.
2. The media/personal scanner listed only files above per-kind thresholds
   (1 MB / 10 MB / 100 MB) and skipped hidden folders, `~/Library`, `.git`,
   `node_modules`, app bundles and depth > 10.
3. Nothing measured Applications, Trash, `~/Library/Application Support`,
   `/Users/Shared`, `/Library`, `/opt` or visible home folders outside the six
   default media folders.

Diagnostic evidence (read-only walk of `/System/Volumes/Data`,
`scripts/diagnostics/storage-gap.mjs`): 0.4.0 visited ~12k folders and 182k
files, the volume has 231,100 folders and 2.27 M files. Its 615 MB personal
total is 257 files above threshold. Largest missed areas: other visible home
folders 58.0 GB (one folder 48.2 GB), Application Support 18.7 GB, other
system 15.7 GB, `/Users/Shared` 13.3 GB (macOS "Other Users & Shared" 13.34 GB),
hidden home folders 12.8 GB, Applications 11.7 GB, `/Library` 8.7 GB, system
temp 6.8 GB, `/opt` 6.8 GB.

## 3. Fix

Three modes: Quick developer scan (unchanged targeted scan), Deep storage scan
(default; inventory of the home folder), Full disk analysis (the Data volume).
A streaming `lstat`-only inventory (allocated size, hard links counted once, no
symlink following, one filesystem, bounded concurrency, cancellable) is
classified into 27 mutually exclusive categories in 6 groups. Accounting
reports discovered, unresolved (= used − discovered), approximate ratio,
coverage level, Trash, protected, cloud-only, hard-link duplicates and every
unscanned folder with its reason. Inventory is report-only: cleanup
eligibility still comes only from `packages/safety`.

## 4. Real-device reconciliation (Apple M2, 8 GB, macOS 26.6.2, 2026-12-14)

Read-only, isolated data dir, nothing deleted, no permission prompt approved.

| Measure                             | 0.4.0 full   | New developer | New deep (full)        | New full disk          |
| ----------------------------------- | ------------ | ------------- | ---------------------- | ---------------------- |
| Discovered                          | 11.70 GB     | 11.10 GB      | 95.12 GB               | 164.48 GB              |
| Share of used (231.9 GB)            | 5.0%         | 4.8%          | 41.0%                  | 70.9%                  |
| Unresolved                          | ≈220 GB      | 220.9 GB      | 136.8 GB               | 67.5 GB                |
| Developer (dependencies / projects) | 11.1 GB      | not measured  | not measured           | 20.5 / 20.0 GB         |
| Documents                           | not measured | not measured  | not measured           | 0.17 GB                |
| Production media                    | –            | –             | not measured           | 14.3 GB                |
| App support / system data           | –            | –             | not measured           | 21.0 / 28.7 GB         |
| Trash                               | not measured | not measured  | unreadable (needs FDA) | unreadable (needs FDA) |
| Reclaimable (safe candidates)       | 1.32 GB      | not measured  | 1.34 GB                | not measured           |
| Wall time                           | 6.2 s        | 6.2 s         | 30.7 s                 | 2,639 s                |
| Peak RSS                            | 159 MB       | 153 MB        | 479 MB*                | 461 MB*                |

\* Measured before the memory fix (2cb7d99). Re-measured on the Mac on 2026-12-15:
deep scan 176–223 MB, full disk 194–290 MB, 19–52 s (section 5).

Why the full disk run still leaves 67.5 GB unresolved (all measured):

- Data volume APFS usage 193.04 GB vs 164.2 GB walked; the rest is outside a
  user-level walk: 269 permission-denied folders, `~/Library/Containers` and
  Group Containers (skipped by default to avoid the macOS app-data prompt),
  Trash (12.76 GB per macOS, unreadable without Full Disk Access), 3 update
  snapshots (unsized).
- Other APFS volumes counted in "used": System 16.61, Preboot 16.36,
  Recovery 2.60, VM 2.15 GB. Simulator volumes (8.9 and 20.2 GB) are separate
  filesystems and not crossed.
- Hard-link duplicates counted once: 2.3 GB (13,977 files).

The full disk run took 44 min on an 8 GB machine with heavy swapping; the
independent diagnostic walk took 61 min, so it is filesystem-bound.

## 5. Performance investigation (Apple M2, 8 GB, 2026-12-15)

All runs read-only, fresh data folder each, warm filesystem cache, swap steady at
731–773 MB. "old" = 36c1040 (before the memory fix), "new" = 8e8c973, "candidate" =
0.5.0-beta.1 (d061d2c; 16 file-system threads by default).

| Run                  | Threads | Wall s      | Peak RSS MB | CPU s (user+sys) | Discovered GB | Inventory files       |
| -------------------- | ------- | ----------- | ----------- | ---------------- | ------------- | --------------------- |
| Deep, old ×2         | 4       | 37.5 / 33.7 | 342 / 508   | 43.6 / 45.3      | 95.59         | 1,302,753 / 1,302,764 |
| Deep, new ×2         | 4       | 36.7 / 34.1 | 176 / 178   | 37.0 / 37.3      | 95.59         | 1,302,759 / 1,302,769 |
| Deep, new            | 16      | 19.1        | 199         | 56.0             | 95.60         | 1,302,774             |
| Full disk, new       | 16      | 32.6        | 287         | 94.5             | 164.98        | 2,306,964             |
| Full disk, new       | 4       | 51.6        | 194         | 64.1             | 164.98        | 2,306,970             |
| Deep, candidate ×2   | 16      | 18.7 / 22.6 | 223 / 209   | 57.0 / 55.9      | 96.44         | 1,315,271 / 1,315,276 |
| Full disk, candidate | 16      | 34.4        | 290         | 94.6             | 165.87        | 2,320,588             |

File counts grow slightly between runs because new files appear; unscanned counts are
identical in every run (deep: 51 denied, 2 app-data; full disk: 3 other filesystems,
269 denied, 2 app-data). The memory fix does not change accuracy.

Bottleneck (timing profile, full disk, 16 threads): 2.57 M `lstat` calls = 772 s of
summed busy time (94% of filesystem time, avg 0.3 ms); 238 k `readdir` calls = 48 s.
With 4 threads one 60,907-entry folder took 19.1 s to list (0.3 s with 16 threads).
The largest areas are project folders with `node_modules`, `/Users/Shared` projects,
`/opt/homebrew` and `~/Library`. CPU is not the limit: it is metadata latency, so more
parallel metadata calls help.

The 44-minute run (2026-12-14) was not reproduced: same scope, same ~2.3 M files, 33–52 s
today. That run started right after a 61-minute diagnostic walk with heavy swapping on
8 GB; a cold metadata cache plus memory pressure is the likely cause, but it could not be
confirmed without a reboot or a cache purge (which needs administrator rights, not used).

Evaluated and adopted: chunked entries and capped folder fan-out (memory), 16 libuv
threads (speed), no `lstat` for entries the listing reports as links, incremental
running totals. Evaluated and rejected: caching between scans by folder modification
time (a file growing in place does not change its folder's time, so totals would be
wrong); skipping large folders (would silently exclude files). Redundant traversal: the
developer and media scanners run before the inventory and walk parts of home again; they
take a few seconds of a deep scan, so merging them is left for later.

## 6a. Dashboard accounting model and permissions (2026-12-15 review)

Found on review: some Overview parts still used cleanup candidates while others used the
inventory (Mac screenshot: discovered 165.8 GB, disk-bar media 28.1 GB, Media & personal
KPI 615.5 MB, storage map "Everything found" 11.7 GB).

| Component                               | Source now                                                   | Scope label                              |
| --------------------------------------- | ------------------------------------------------------------ | ---------------------------------------- |
| Coverage card, Discovered KPI, disk bar | `storageAccounting()` (inventory + cleanup items outside it) | discovered of used                       |
| Storage map, default view               | same accounting, by group → category                         | All storage                              |
| Storage map, second view                | cleanup candidates                                           | Cleanup items                            |
| Media & personal KPI                    | media + personal groups                                      | "all measured · N large files to review" |
| Media overview, Media & files           | inventory total + listed large files                         | "measured X · listing N files (Y)"       |
| Applications                            | installed apps list + inventory app folders / app data       | both named                               |
| Scan summary                            | cleanup items                                                | "items recognised for review"            |
| Explorer                                | All storage tab vs Cleanup candidates tab                    | tab names                                |

Permissions: "Claude" was shown because the candidate was started by a Claude remote
session; macOS attributes Full Disk Access to the app that started the process. Host
detection now combines `TERM_PROGRAM` and `__CFBundleIdentifier` and reports likely /
uncertain / unknown. Extended Storage Access (off by default) decides only what scans
try; a read-only check opens protected folders without listing them, and the switch
shows "on" only when that check confirms access.

Mac check of 9b18064 (2026-12-15, warm cache, default 16 threads, swap unchanged at 964 MB):

| Run          | Wall s | Peak RSS MB | CPU s | Discovered GB | Of used | Files     | Unscanned                                                    |
| ------------ | ------ | ----------- | ----- | ------------- | ------- | --------- | ------------------------------------------------------------ |
| Deep scan #1 | 18.8   | 196         | 58.0  | 96.43         | 41.4%   | 1,315,744 | needs extended access 16, denied 35, app data 2              |
| Deep scan #2 | 18.4   | 210         | 56.1  | 96.44         | 41.4%   | 1,315,749 | same                                                         |
| Full disk    | 32.1   | 236         | 95.8  | 165.88        | 71.3%   | 2,321,202 | other FS 3, denied 253, needs extended access 17, app data 2 |

Totals match d061d2c (96.44 / 165.87 GB): the new default-off Extended Storage Access
only renames the reason for the protected folders, it does not lose coverage. Full disk
profile: 238,272 directory reads (46.9 s busy), 2,573,786 lstat calls (792.5 s busy);
the top areas are home folders, shared project folders and /opt/homebrew.

## 6. Tests

Linux: unit 419 passed + 4 skipped, E2E 58/58, pack 15/15, release package check 36
files. Mac (d061d2c): unit 422/422, E2E 58/58, pack 16/16, tarball sha256 identical to
Linux (4f172551…6468), acceptance 65 passed / 0 failed and isolation 71 / 0 (real npm and
Homebrew caches unchanged), warnings only for Trash without Full Disk Access and port 4874
in use. Mac (9b18064): unit 430/430, E2E 63/63, pack 16/16, tarball sha256 identical to
Linux (4f2838b0…06ed, 1,675,681 bytes), release check 36 files, acceptance 65 / 0 and
isolation 71 / 0 with the same two warnings. Linux (9b18064): unit 425 + 5 skipped, E2E
63/63, pack 15/15. Bench (synthetic, Linux): 360k files 7.6–7.7 s, 106–117 MB.

## 7. Known limitations

- Trash and other TCC-protected folders need Full Disk Access for the host app
  (Terminal, iTerm, VS Code, …); the dashboard names the host and links to the
  setting. No elevation is ever requested.
- Full disk analysis took 44 min once on a cold cache under memory pressure; 32–34 s warm (confirmed again at 9b18064).
- Other APFS volumes and snapshots are shown as used but not walked.
- Containers / Group Containers are opt-in (Settings).
- Category "other" is still large (103 GB of the walk by file type); more rules
  can be added without changing totals.

## 8. Proposed release notes

- New Deep storage scan (default) inventories your whole home folder and
  shows how much of used space was found, with a coverage meter.
- New Full disk analysis inventories the whole data volume (slow; opt-in).
- New Storage tab in Explorer: categories, folder tree, largest files, Reveal.
- Honest accounting: unresolved space and every folder that could not be read,
  with the reason and Full Disk Access guidance.
- Inventory is report-only; cleanup rules are unchanged.
