# Developer Storage Analyzer

Find out what is filling your Mac's disk as a developer, and reclaim it safely.

Developer Storage Analyzer scans for `node_modules`, build outputs, package-manager caches, Docker data, Xcode and simulator files, AI models, old runtimes and more. It explains every item: how big it really is, why it is there, how risky it is to remove, and how to get it back. It works as a command-line tool and as a local dashboard in your browser, and both use the same scan, safety and cleanup engines.

**Scans are read-only.** Nothing is ever deleted unless you review and approve a cleanup plan, and the default action moves items to the Trash.

> **Status: public beta candidate (0.1.0-beta.1, not yet published).** Verified on one Apple Silicon Mac (Apple M2, macOS 26.6.2); other Macs and macOS versions are expected to work but are not verified yet. Linux support is experimental. See [compatibility](docs/compatibility.md) and the [known beta limitations](#beta-limitations).

![Overview page of the dashboard](docs/screenshots/overview-light.png)

## Requirements

- macOS (Linux experimental; Windows not supported)
- Node.js 22.12 or newer
- No sudo, no Full Disk Access required for the default scan

## Install and run

Once the beta is published (it is tagged `beta`, so the `@beta` suffix is required):

```sh
npx developer-storage-analyzer@beta          # opens the dashboard
npx developer-storage-analyzer@beta scan     # terminal report
```

Or install globally: `npm install -g developer-storage-analyzer@beta`, then use `developer-storage-analyzer` or the short alias `dsa`.

Before publication, build the tarball and run it locally: [Run the unpublished beta locally](docs/local-run.md).

## Quick start

```sh
dsa scan                                  # read-only scan of your common project folders
dsa scan --path ~/Projects --verbose      # every item with its reason and how to regenerate it
dsa scan --json --redact > scan.json      # machine-readable, home path replaced with ~
dsa clean --dry-run                       # build a plan and check it without changing anything
dsa clean                                 # interactive: select, review the plan, approve
dsa dashboard                             # local web UI on 127.0.0.1
dsa doctor                                # check Node, platform, data folder, Trash and tools
dsa report                                # last scan and cleanup history, no new scan
```

Exit codes: `0` ok, `1` error, `2` usage error, `3` unsupported platform, `4` partial result, `5` refused (for example running `clean` as root), `130` cancelled. Full reference: [CLI guide](docs/guides/cli.md).

## What it analyzes

| Area                | Scanner                                                                  | Examples                                                                                |
| ------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| JavaScript projects | Node.js project artifacts, JavaScript build outputs                      | `node_modules`, `.next`, `.nuxt`, `.turbo`, `.nx/cache`, Git-ignored `dist`             |
| Package caches      | JavaScript package manager caches                                        | npm, pnpm store, Yarn, Bun, Corepack                                                    |
| Languages           | Python, Gradle & Maven, Rust & Cargo, Go, Ruby                           | virtualenvs, `__pycache__`, `~/.gradle/caches`, `target`, Go build cache, Bundler cache |
| Apple tools         | Xcode & simulators, Homebrew cache, IDE & editor caches, Android tooling | DerivedData, device support, Homebrew downloads, VS Code and JetBrains caches, AVDs     |
| Containers          | Docker                                                                   | build cache, dangling images, stopped containers (volumes are never touched)            |
| AI                  | AI tools & models                                                        | Ollama models, Hugging Face cache, LM Studio (assistant data is report-only)            |
| Runtimes            | SDKs & runtimes                                                          | nvm, fnm, pyenv, SDKMAN, rustup versions, with usage evidence                           |
| Leftovers           | App leftovers                                                            | `~/Library` folders of apps that seem to be uninstalled, with evidence scores           |
| Personal (opt-in)   | Device backups, Large files & archives                                   | iPhone backups (report-only), old installers and archives                               |

Every scanner's detection method, permissions and risk policy: [scanner support matrix](docs/scanners/README.md).

## How sizes are counted

- **On disk (allocated):** the blocks actually used. Hard-linked files are counted once per scan.
- **Logical:** the sum of file lengths.
- **Estimated reclaimable:** blocks that would be freed. Files shared through hard links (for example the pnpm store) are excluded, because deleting one link frees nothing.
- Sizes that cannot be measured are shown as **unknown**, never as 0.

Measured free-space change after a cleanup is reported separately from the estimate. Trash, APFS snapshots and other activity can make them differ ([why](docs/guides/cleanup-safety.md#why-measured-recovery-differs-from-the-estimate)).

## Risk levels

| Level         | Meaning                                                                                             | Preselected?                            |
| ------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------- |
| **Low**       | Regenerated automatically or with one command (caches, build output with a lockfile)                | Yes                                     |
| **Medium**    | Regenerable but costly or with some state (module caches, the pnpm store, virtualenvs)              | Only with the "balanced" preference     |
| **High**      | Slow or impossible to regenerate, or usage is uncertain (archives, models, old runtimes, leftovers) | Never; needs a separate acknowledgement |
| **Protected** | Must not be removed by this tool (credentials, project roots, volumes, backups, assistant data)     | Cannot be selected                      |

Risk is a judgement about regeneration cost, not a promise. Nothing here is "always safe": review what you remove.

## Safety model

- Every cleanup follows **select → immutable plan → approve → revalidate → execute → report**. Plans are hash-bound and expire after 15 minutes. ([cleanup safety guide](docs/guides/cleanup-safety.md))
- Right before each action the target is checked again. If it is now a symlink, has a symlinked parent, or has a different inode or modification time, it is **skipped**.
- The default is **move to Trash**. Permanent deletion needs its own confirmation. Personal files are Trash-only.
- **Moved to Trash is not freed space.** Reports show what went to the Trash (still using disk until you empty it) separately from space actually freed and from the measured change in free space.
- **Personal files are strictly opt-in.** Large files and device backups are only scanned when you turn those scanners on. They are listed on their own Personal files page, excluded from developer totals, never preselected and never selectable in bulk.
- Personal files, device backups, app data, credentials and AI model weights are **never selected automatically**.
- Tool-managed storage (npm, pnpm, Yarn, Homebrew, Go, uv, Xcode simulators, Docker, Ollama) is cleaned only through that tool's own command, from a fixed allowlist, without a shell.
- Never needs or uses sudo, never follows symbolic links, never reads your source code or `.env` files.

## Privacy

- No telemetry, analytics, crash reporting or update checks. Tests prove the CLI opens no network connections and the dashboard requests nothing but the local server.
- Results and history stay in a local data folder (`~/Library/Application Support/developer-storage-analyzer`, mode 0700).
- `--redact` replaces your home path with `~` in output you share.

## Dashboard

`dsa dashboard` starts a server bound to `127.0.0.1` and prints a one-time link. The dashboard has Overview, Scan, Explorer (with treemap), Projects, Personal files, Cleanup, History and Settings pages, light and dark themes, and keyboard navigation. Requests from other websites, other hosts or without the session's CSRF token are rejected. See the [dashboard guide](docs/guides/dashboard.md) and [security audit](docs/security/dashboard-audit.md).

## Beta limitations

- Verified on one Apple M2 with macOS 26.6.2 ([macOS acceptance test](docs/release/macos-acceptance.md)). Intel Macs and other macOS versions are not verified yet.
- Moving items to the real Trash was not verified on the Mac: on recent macOS your terminal may need Full Disk Access, and without it the action fails safely with nothing deleted.
- Known issue: after a reload during a very fast scan the progress panel can stay on "Starting"; reload the page to see the saved result.
- `docker container prune` (stopped containers can hold data) and `ollama rm` (model weights) are **disabled** in this beta. Those items are report-only and show the command for you to run yourself.
- Runtime and app-leftover results are evidence-based estimates, not certainties.
- The tool never empties the Trash; space from Trash cleanups is released only when you empty it.

## Screenshots

| Cleanup plan and result                       | Personal files (opt-in)                          | History                                  |
| --------------------------------------------- | ------------------------------------------------ | ---------------------------------------- |
| ![Cleanup](docs/screenshots/cleanup-plan.png) | ![Personal files](docs/screenshots/personal.png) | ![History](docs/screenshots/history.png) |

Screenshots come from the automated test fixture on Linux, not from a real Mac.

## Documentation

- [CLI guide](docs/guides/cli.md) · [Dashboard guide](docs/guides/dashboard.md) · [Cleanup safety](docs/guides/cleanup-safety.md) · [Advanced discovery](docs/guides/advanced-discovery.md)
- [Run locally before publication](docs/local-run.md) · [macOS acceptance test](docs/release/macos-acceptance.md) · [Coverage matrix](docs/coverage-matrix.md)
- [FAQ](docs/faq.md) · [Troubleshooting](docs/troubleshooting.md) · [Compatibility](docs/compatibility.md) · [Performance](docs/performance.md)
- [Architecture](docs/architecture/README.md) · [Threat model](docs/security/threat-model.md) · [Writing a scanner](docs/guides/scanner-development.md) · [Testing](docs/testing.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) (proposed; pending maintainer confirmation). Bundled third-party licenses are listed in `THIRD_PARTY_NOTICES.md` inside the npm package.
