# CLI reference

```sh
npx developer-storage-analyzer [command] [options]
```

Running without a command opens the dashboard in an interactive terminal; in a non-interactive environment (CI, pipes) it prints help. Nothing is ever deleted unless you approve a cleanup plan.

| Command     | Purpose                                                         |
| ----------- | --------------------------------------------------------------- |
| `dashboard` | Start the local dashboard on `127.0.0.1` and open the browser   |
| `scan`      | Read-only scan; prints a summary or JSON                        |
| `clean`     | Scan, select, plan, confirm and execute (or `--dry-run`)        |
| `report`    | Show the last saved scan and cleanup history without rescanning |
| `doctor`    | Check Node.js, platform, data folder, Trash access, tools, port |

## Common options

| Option                  | Commands                    | Description                                                                                                                                       |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-p, --path <dir>`      | scan, clean                 | Scan root (repeatable). Default: settings, then existing `~/Projects`, `~/Developer`, `~/code`, `~/src`, … , else home                            |
| `-c, --category <name>` | scan, clean                 | `node`, `package-cache`, `build-artifacts`, `docker`, `xcode`, `homebrew`, `ide`, `android`, `python`, `jvm`, `rust`, `go`, `ruby`, `ai`, `other` |
| `--scanner <id>`        | scan, clean                 | Limit to a scanner id                                                                                                                             |
| `--json`                | scan, clean, report, doctor | Machine-readable output on **stdout only**; progress and notes go to stderr                                                                       |
| `--verbose`             | scan, report                | Every item with path, reason, regeneration; all warnings                                                                                          |
| `--redact`              | scan, clean, report         | Replace your home directory with `~`                                                                                                              |
| `--no-progress`         | scan, clean                 | No progress line on stderr                                                                                                                        |

## `clean` options

| Option                    | Description                                                  |
| ------------------------- | ------------------------------------------------------------ |
| `--dry-run`               | Run every check including revalidation; change nothing       |
| `--permanent`             | Delete instead of moving to Trash (needs confirmation)       |
| `--select <id>`           | Choose specific candidate ids (from `scan --json`)           |
| `--include-medium`        | Also preselect medium-risk items                             |
| `-y, --yes`               | Approve without prompting (non-interactive)                  |
| `--acknowledge-high-risk` | Required (non-interactive) when the plan has high-risk items |
| `--acknowledge-permanent` | Required (non-interactive) with `--permanent`                |

Interactive mode shows a numbered list with low-risk items preselected. Type numbers/ranges (`1,3-5`) to toggle, `a` for all low-risk, `n` for none, `d 3` for details, Enter to continue, `q` to quit. High-risk plans require typing `high-risk`, permanent deletion requires typing `delete`, and every plan requires typing `yes`.

## `dashboard` options

| Option       | Description                                                                         |
| ------------ | ----------------------------------------------------------------------------------- |
| `--port <n>` | Port (1024–65535; `0` picks a free port). If the port is busy, a free one is chosen |
| `--no-open`  | Do not open a browser                                                               |

## Exit codes

| Code | Meaning                                                                                             |
| ---- | --------------------------------------------------------------------------------------------------- |
| 0    | Success (including dry run)                                                                         |
| 1    | Unexpected error                                                                                    |
| 2    | Usage error (unknown command/option, invalid category/scanner)                                      |
| 3    | Unsupported platform (Windows)                                                                      |
| 4    | Partial result (permission warnings, a scanner failed, some cleanup actions failed or were skipped) |
| 5    | Refused for safety (no confirmation, missing acknowledgement, running as root)                      |
| 130  | Cancelled (Ctrl-C or declined confirmation)                                                         |

## Cancellation

Ctrl-C during a scan stops it and prints partial results (exit 130). A second Ctrl-C quits immediately. During cleanup, Ctrl-C stops after the current action; remaining actions are reported as cancelled.

## Environment variables

| Variable       | Purpose                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| `NO_COLOR`     | Disable colours                                                                                           |
| `DSA_DATA_DIR` | Override the settings/history folder (default `~/Library/Application Support/developer-storage-analyzer`) |
| `DSA_HOME_DIR` | Treat another folder as home (testing)                                                                    |
| `DSA_DEBUG`    | Print stack traces for unexpected errors                                                                  |
