# Storage discovery and accounting

Milestone **Comprehensive Storage Discovery & Accuracy** (#123–#130). This page defines the scan
modes, the storage inventory, the classification hierarchy and every number the dashboard and CLI
show, so that no figure is mixed up with another.

## Why this exists (0.4.0 gap)

In 0.4.0 the "Discovered" figure was the sum of cleanup candidates only. On a real 245 GB Mac with
231.7 GB used it showed 11.7 GB discovered and 220 GB "used, not analysed" after a 4.7 s scan that
the UI called a "full storage scan". The causes are in the code at `16ae67d`:

| Cause                                                                                                                                     | Where                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Discovered = sum of candidates, not a measurement                                                                                         | `apps/dashboard/src/components/StorageFigures.tsx` (`StorageKpis`)          |
| Media scanner lists single files above per-kind thresholds (1 MB media/documents, 10 MB archives, 100 MB other); small files never summed | `packages/scanners/src/personal.ts` `thresholdFor`, `MEDIA_*_MIN`           |
| Hidden folders, `Library`, `.git`, `node_modules`, app libraries/bundles skipped; depth ≤ 10; largest 10,000 kept                         | `personal.ts` `SKIP_DIRS`, `BUNDLE`, `MEDIA_MAX_DEPTH`, `MAX_MEDIA_RESULTS` |
| Media roots are only Downloads, Desktop, Documents, Movies, Pictures, Music                                                               | `personal.ts` `LARGE_FILE_FOLDERS`                                          |
| Developer scanners measure known cache/tool paths only                                                                                    | `packages/scanners/src/*`                                                   |
| Applications, Trash, `~/Library`, other folders in the home folder and everything outside it never counted                                | no scanner covered them                                                     |

The real-device evidence (read-only, aggregates only) is in the reconciliation report.

## Scan modes

| Mode (`--mode`)  | Name                 | Scope                                                                                                                             | Coverage claim                   |
| ---------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `developer`      | Quick developer scan | Known caches, tools, project artifacts                                                                                            | "Targeted": never a disk measure |
| `media`          | Media & personal     | Media locations only                                                                                                              | Targeted                         |
| `full` (default) | Deep storage scan    | Developer + media + **inventory of every accessible file in the home folder** + extra inventory roots                             | Approximate discovery ratio      |
| `disk`           | Full disk analysis   | Deep scan + every accessible file on the startup data volume (macOS: `/System/Volumes/Data`, shown as `/Users`, `/Applications`…) | Approximate discovery ratio      |

All modes are read-only and need no administrator rights. Nothing bypasses TCC or SIP.

## Storage inventory (`packages/core/src/inventory.ts`)

- One streaming, depth-first walk per root with bounded concurrency (32 filesystem calls in flight,
  at most 64 folder walks in parallel). Memory grows with the folders kept, not with the number of
  files (300,000 files: ~130 MB RSS in the Linux benchmark).
- Sizes from `lstat` only: allocated = `st_blocks × 512`, logical = `st_size`. Contents are never read.
- Symbolic links are never followed (no loops) and not counted.
- A file with several hard links is counted once (device + inode); extra links are reported.
- The walk never leaves the root's filesystem; other volumes are reported as not analysed.
- Overlapping roots are walked once (a root inside another root is dropped).
- Cloud files whose contents are not on disk (size > 0, no blocks: iCloud "dataless" files) count
  0 allocated bytes and are reported separately; they are never opened, so never downloaded.
- Folders that cannot be listed are reported with their reason and **no size**:
  `permission-denied`, `excluded`, `app-data-protected` (`~/Library/Containers` and
  `~/Library/Group Containers` are skipped by default because listing them shows the macOS "access
  data from other apps" prompt; opt in under Settings), `other-filesystem`, `missing`, `cancelled`.
- Kept: per-category totals, folders ≥ 50 MB (plus the first two levels; at most 6,000),
  the 500 largest files, the first 1,000 folders not analysed with counts per reason.
- Cancellation is checked before and after each folder listing; a cancelled inventory is kept
  and marked incomplete.

## Classification (`packages/core/src/classify.ts`)

Every file is counted in exactly one category, so category totals add up to the inventory total:

1. **Where it lives** (inherited from the nearest folder with a rule): Trash, applications (`.app`,
   `/Applications`, `~/Applications`), dependency folders (`node_modules`, `Pods`, `.venv`…),
   package caches (`~/.npm`, pnpm store, pip, Gradle, Maven, Cargo, Go, Homebrew, CocoaPods…),
   build outputs (`DerivedData`, `.next`, `.turbo`, `target` beside `Cargo.toml`…), Git
   repositories (`.git`), AI models (Ollama, Hugging Face, LM Studio…), containers (Docker,
   OrbStack, Colima…), virtual machines (UTM, Parallels, VMware, Vagrant), device backups,
   developer tools & SDKs (`~/Library/Developer`, Android SDK, rustup, nvm…), logs, caches &
   temporary files, application data (rest of `~/Library`), system data.
2. **File type**: videos, audio, images, screenshots, archives, disk images, installers, documents,
   logs. Media inside a developer project become **production media** with a role from the folder
   name: `out`/`renders`/`exports` → final output, `public`/`assets`/`src` → source,
   `frames`/`tmp`/`cache`/`.remotion` → intermediate, otherwise unknown.
3. **Location**: other downloads, project files, other files.

Each category has a cleanup posture (reproducible cache, potential cleanup, manual review,
protected, report-only, unknown). It is guidance only. **Inventory items are never selectable**:
cleanup still goes only through the existing candidates, `packages/safety` and the review. Personal
documents, media, archives, backups and production outputs are never recommended because they are
large. Old renders are not assumed disposable.

## Accounting (`packages/contracts/src/accounting.ts`)

| Figure                    | Definition                                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capacity, used, available | Volume (`statfs`)                                                                                                                                                          |
| Discovered                | Inventory allocated bytes + cleanup items outside the inventory's coverage (outside its roots or inside a folder it could not list), each counted once                     |
| Discovered logical        | Inventory logical bytes                                                                                                                                                    |
| Unresolved                | `used − discovered` (≥ 0). Not a category: system volumes and snapshots, other users, folders without permission, purgeable space, filesystem overhead, APFS clone sharing |
| Discovery ratio           | `discovered / used`, always labelled **approximate**: allocated file sizes and APFS "used" are different bases. Not shown for targeted scans                               |
| Coverage level            | targeted (no inventory), low (< 50 %), partial (< 85 %), broad                                                                                                             |
| Estimated reclaimable     | Eligible cleanup candidates only (unchanged)                                                                                                                               |
| Measured recovered        | Free space before/after a real cleanup (unchanged)                                                                                                                         |
| Trash                     | Inventory `trash` category; "not measured" when `~/.Trash` could not be listed                                                                                             |
| Protected & report-only   | Inventory categories with posture protected or report-only                                                                                                                 |

### Known limits

- APFS clones share blocks: a cloned file's allocated size is counted per file, so removing it can
  free less. Exact physical reclaimable space is not claimed.
- Snapshots, purgeable space, the sealed system volume, VM swap and other users are part of
  "used" but not of any file the scan can list: they stay in "unresolved".
- macOS Storage settings group files differently (for example "Documents" includes iCloud Drive
  and app documents). The categories here are not meant to match them.
- Without Full Disk Access, protected folders (Mail, Messages, Safari, sometimes the Trash) are
  reported as permission denied. Full Disk Access is optional: grant it to the host app the
  analyzer runs in (the terminal or editor, detected from `TERM_PROGRAM`) in System Settings →
  Privacy & Security → Full Disk Access.

## Performance

Scan depth trades against time: the quick developer scan takes seconds; the deep scan walks every
file in the home folder (proportional to the number of files); the full disk analysis also walks
the rest of the data volume. No duration is promised. Measured values are in the reconciliation
report (`docs/release/storage-discovery-report.md`).
