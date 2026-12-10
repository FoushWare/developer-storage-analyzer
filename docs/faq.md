# Safety FAQ

**Will running a scan delete anything?**
No. `scan`, `report`, `doctor` and opening the dashboard never change files. Only an approved cleanup plan does.

**Is it safe to delete everything marked low risk?**
Low risk means "regenerated automatically or with one command", not "free". Removing `node_modules` means reinstalling before your next build; removing DerivedData makes the next Xcode build slower. Review the list.

**Why are high-risk items never preselected?**
They may be slow or impossible to get back (Xcode archives with crash symbols, AI models behind a login, emulator data) or their usage is a guess (old runtimes, app leftovers). You must pick them one by one and confirm a separate acknowledgement.

**Why can't I select some items at all?**
They are protected: credentials, project roots, `.git`, Docker volumes, device backups, AI assistant conversations, the default runtime version, and anything outside your home folder or scan roots. The tool reports them so you know where space goes, but you manage them with their own tools.

**I moved things to the Trash but my free space did not change.**
The Trash still uses space until you empty it. This tool never empties the Trash for you. See [why measured recovery differs](guides/cleanup-safety.md#why-measured-recovery-differs-from-the-estimate).

**What if a folder changes between the scan and the cleanup?**
Each item is checked again right before it is touched. If it became a symbolic link, moved, or was modified, it is skipped and reported as skipped.

**Does it need sudo or Full Disk Access?**
No. `clean` refuses to run as root. Full Disk Access is only needed if you want device backups listed; the large-file scanner may cause macOS to ask for access to Downloads, Desktop or Documents, and you can deny it.

**Does it send data anywhere?**
No. There is no telemetry or network access; see the [security audit](security/dashboard-audit.md).

**How sure is an "app leftover" or "unused runtime" result?**
It is a score built from evidence (bundle ids, receipts, age, version pins), shown with every reason. A score is never certainty, which is why these items are always high risk and only the highest scores are selectable.
