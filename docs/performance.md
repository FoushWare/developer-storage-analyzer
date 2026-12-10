# Performance

`pnpm bench` (after `pnpm build`) generates a synthetic fixture in a temp directory, scans it three times with the built CLI and prints the median. It never scans your real home directory.

## Recorded run

Environment: dev container, Linux 6.18 x64, 4 vCPUs, Node 22.23.5, tmpfs-backed temp dir. Command: `node scripts/benchmark.mjs --projects 200 --files 50 --runs 3`.

| Metric                            | Median         |
| --------------------------------- | -------------- |
| Projects / candidates             | 200 / 400      |
| Files / directories visited       | 12,000 / 2,801 |
| Scan duration (engine)            | 681 ms         |
| Wall time (process start to exit) | 783 ms         |
| Peak memory (VmHWM)               | 85 MB          |

These numbers are specific to that machine and an in-memory filesystem. Real disks, especially with many small files, will be slower.

## Real Mac scan

Apple M2, 8 GB, macOS 26.6.2, Node 22.21.1, installed tarball from `dec88a6` (PR #49; later builds changed the scanners only slightly and were checked on fixtures, not re-timed on the real home), read-only `dsa scan --json` of the maintainer's real home with the opt-in personal scanners off and Docker not installed: 20.2 s and 20.8 s wall time, 284 MB maximum resident memory, 200 candidates in 122 projects, 28.0 GB allocated and 22.1 GB **estimated** reclaimable. The disk was about 99% full during the run. Nothing was cleaned; freed space on a real Mac has not been measured.

Please add your own runs with the environment line the script prints.

## Tuning

- `concurrency` in Settings (1–32, default 8) limits parallel filesystem calls.
- Narrow scan roots to your projects folder for the fastest scans.
- Traversal skips `.git`, `node_modules` internals (sized, not explored for projects), `Library` and hidden folders not matched by a rule, and stops at depth 8.
