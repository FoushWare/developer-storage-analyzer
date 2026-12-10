# Troubleshooting

Start with `dsa doctor`: it checks the platform, Node.js version, data folder, Trash access, optional tools and the dashboard port.

| Symptom                                            | Cause                                                       | What to do                                                                                                                |
| -------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `requires Node.js 22.12` or syntax errors at start | Old Node.js                                                 | Install Node 22.12+ (`nvm install 22`)                                                                                    |
| Exit code 3 on Windows                             | Unsupported platform                                        | Use macOS (or Linux, experimental)                                                                                        |
| `Refusing to clean as root` (exit 5)               | Run with sudo                                               | Run as your normal user; the tool never needs sudo                                                                        |
| Many `permission-denied` warnings                  | Folders your user cannot read, or macOS privacy protection  | Expected for protected folders; sizes are marked partial. Do not grant more access unless you want those folders included |
| "Device backups could not be listed"               | No Full Disk Access                                         | Optional: grant your terminal Full Disk Access in System Settings → Privacy & Security                                    |
| Move to Trash fails with "Permission denied"       | macOS blocks writing to `~/.Trash` from the terminal        | Grant your terminal Full Disk Access, or remove the item in Finder                                                        |
| Item "skipped: identity changed"                   | It was modified or replaced after the plan was made         | Scan again and make a new plan                                                                                            |
| "Plan expired"                                     | Plans are valid for 15 minutes                              | Create the plan again                                                                                                     |
| Docker shows nothing                               | Docker CLI missing or daemon not running                    | Start Docker Desktop and scan again                                                                                       |
| Ollama models shown as one protected folder        | `ollama` CLI not on PATH                                    | Install the CLI to manage models one by one                                                                               |
| Dashboard: "This launch link was already used"     | Links are single-use                                        | Run `dsa dashboard` again for a new link                                                                                  |
| Dashboard port busy                                | Another app uses 4874                                       | The next free port is tried automatically, or pass `--port`                                                               |
| Dashboard shows 421 / 403 errors                   | Opened through another hostname, proxy or browser extension | Use the exact `http://127.0.0.1:<port>` link printed by the CLI                                                           |
| Freed space smaller than estimated                 | Trash not emptied, APFS snapshots, hard links               | See the cleanup safety guide                                                                                              |
| Settings or history reset with a notice            | The file was corrupted and moved aside as `*.corrupt-*`     | Your old file is kept next to the new one                                                                                 |

When reporting a bug, include the output of `dsa doctor --json` and, if relevant, `dsa scan --json --redact`. Both contain no file contents; `--redact` hides your home path. Check the output before posting it.
