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

\* Measured before commit 2cb7d99 (chunked entries, 16 parallel folders); on a
360k-file Linux fixture that commit cut peak RSS from 217 MB to 106–117 MB.
Not yet re-measured on the Mac.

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

## 5. Tests and benchmark (Linux)

Format, lint, typecheck clean. Unit 413 passed + 4 skipped; E2E 58/58;
pack 15/15. Bench (synthetic): 300k files 5.4–6.5 s, ~130 MB RSS; 360k files
with a 60k-entry folder 7.6–7.7 s, 106–117 MB (old code 8.8–9.2 s, 217 MB).

## 6. Known limitations

- Trash and other TCC-protected folders need Full Disk Access for the host app
  (Terminal, iTerm, VS Code, …); the dashboard names the host and links to the
  setting. No elevation is ever requested.
- Full disk analysis is slow on large, low-memory Macs (44 min measured).
- Other APFS volumes and snapshots are shown as used but not walked.
- Containers / Group Containers are opt-in (Settings).
- Category "other" is still large (103 GB of the walk by file type); more rules
  can be added without changing totals.

## 7. Proposed release notes

- New Deep storage scan (default) inventories your whole home folder and
  shows how much of used space was found, with a coverage meter.
- New Full disk analysis inventories the whole data volume (slow; opt-in).
- New Storage tab in Explorer: categories, folder tree, largest files, Reveal.
- Honest accounting: unresolved space and every folder that could not be read,
  with the reason and Full Disk Access guidance.
- Inventory is report-only; cleanup rules are unchanged.
