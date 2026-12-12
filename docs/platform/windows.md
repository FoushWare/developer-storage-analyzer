# Windows support (#66)

Status in 0.3.0-beta.1: **experimental and read-only.** Scans, reports and the dashboard work; every cleanup is refused. Nothing here is verified on a physical Windows PC yet; the evidence is the opt-in `windows` CI job on `windows-latest` and fixture tests.

## Audit (what existed before 0.3)

| Area             | Finding                                                                             | Stage 1 result                                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CLI entry        | Refused `win32` with exit 3 before doing anything                                   | Runs; prints a read-only notice; `clean` exits 3                                                                                                       |
| Platform adapter | `win32` data dir (`%APPDATA%`) existed; no protected paths, no exclusions, no Trash | Protected paths and default exclusions for Windows; `cleanupSupported: false`; `trashDir: null`                                                        |
| Safety policy    | Unix protected-path lists only                                                      | Every candidate is report-only on Windows (`eligible: false`), with a note                                                                             |
| Execution guard  | Lexical and fingerprint checks; inode identity is weak on NTFS                      | `verifyTarget` and the executor refuse every action on Windows, native commands included                                                               |
| Command runner   | `which` looks for exact names (no `PATHEXT`), so `npm.cmd` etc. are not found       | Unchanged: no native tool is run on Windows (scanners skip missing tools)                                                                              |
| Scanners         | All gated to `darwin`/`linux`                                                       | Node.js projects, JavaScript build outputs, JavaScript package caches (Windows paths) and browser caches run on Windows; the rest report `unsupported` |
| Reveal           | `explorer.exe /select,` already implemented with path checks                        | Unchanged                                                                                                                                              |
| Dashboard launch | `open`/`xdg-open` only                                                              | Opens the sign-in link with `explorer.exe` (argument vector, no shell)                                                                                 |
| CI               | Linux only (+ opt-in macOS)                                                         | Opt-in `windows` job: typecheck, unit tests, Windows and browser-cache tests, a real read-only CLI scan and the `clean` refusal                        |

## Staged plan

1. **Read-only (0.3.0-beta.1, this release).** Scan and report only. No cleanup, no native commands.
2. **Recycle Bin (later).** Move to the Recycle Bin through a vetted mechanism (no PowerShell strings; a fixed `IFileOperation` helper or an allowlisted tool), with identity checks adapted to NTFS (file IDs), long paths, junctions and reparse points treated like symbolic links, and case-insensitive path policy. Needs a physical Windows run before release.
3. **More scanners (later).** NuGet, Gradle/Maven, Cargo, Python, Visual Studio, Android Studio and WSL disks (report-only) with Windows locations, each with fixture tests.

## Known limitations

- Junctions and other reparse points are reported as links by Node and are not followed; behaviour with OneDrive placeholders is untested.
- Sizes use the allocation size Node reports for NTFS files; other filesystems (network drives, FAT/exFAT) are untested.
- Tool-based checks (Docker, Homebrew, Spotlight, Xcode) are macOS/Linux only.
- The dashboard notice and CLI banner say that support is experimental and read-only.
