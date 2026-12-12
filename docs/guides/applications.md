# Applications inventory (macOS)

The **Applications** page lists the apps in `/Applications` and `~/Applications` (and one folder level
below, such as `/Applications/Utilities`), so you can find apps you used once or forgot about. It is
separate from _App leftovers_ (#31), which looks for data left behind by apps that are already gone.

## What each column means

| Column       | Source                                                                                                                          | When unavailable           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Size         | Bundle size on disk, measured without reading file contents                                                                     | Unknown                    |
| Last used    | macOS Spotlight `kMDItemLastUsedDate`                                                                                           | **Unknown**: never guessed |
| Times opened | macOS Spotlight `kMDItemUseCount`                                                                                               | **Unknown**                |
| Source       | `com.apple.*` → Apple · App Store receipt → App Store · matching Homebrew cask folder → Homebrew · otherwise Downloaded / other | —                          |
| Status       | See below                                                                                                                       | —                          |

File modification dates are **never** used as usage evidence: updates, backups and Spotlight itself
change them. If Spotlight indexing is off for a disk, or macOS has no record, the app shows Unknown.
Sort by _Last used_ or _Times opened_ puts Unknown last, so it is never mistaken for "old".

When Spotlight indexing is off for the startup disk (read with `mdutil -s /`, a status query that
changes nothing), or when at least five apps were checked and most have no date, the page shows a
notice: Unknown then means "no record", not "never used" (#96). Turning indexing back on (System
Settings > Spotlight) brings dates back only as you open apps again. Apps that are links to an app
elsewhere are not followed, so their usage and size are not read.

Details for each app also show an **estimate** of its data in `~/Library` (Application Support, Caches,
Logs, …), matched by bundle identifier or name. That data is listed for information and is never removed
with the app.

## Status

- **Protected**: Apple and system apps. Never offered for removal.
- **Review yourself**: the app may need more than moving the bundle, or something is uncertain. Examples:
  installed from the App Store (remove in Launchpad or Finder; macOS may ask for your password); managed by
  Homebrew (`brew uninstall --cask`); comes with its own uninstaller; inside a vendor suite folder; owned
  by another user or the system (needs an administrator password); running; a link; identity or size
  could not be read; a second copy with the same identifier exists. The details say why and what to do.
- **Can be removed**: a standalone app that you own, verified by every check above.

## Moving an app to the Trash

Approved removal policy (maintainer decision, 2026-12-11):

1. Only apps marked **Can be removed** have a checkbox, and none is ticked for you.
2. **Review removal** is a dry run. It re-checks each ticked app and shows what would happen. Nothing
   changes yet.
3. You type the confirmation shown (for example `move 2 apps to trash`). A review can be used once
   and expires after 15 minutes.
4. Right before each move, the app is checked again:
   - it is still directly inside an Applications folder;
   - it is the same bundle you reviewed (same device and inode), not a link;
   - it is owned by you, in a folder you can write to;
   - it is not running, and still passes every rule above.
     Anything else is skipped with the reason.
5. The bundle is **moved to your Trash** (Finder's _Put Back_ restores it). Nothing is deleted for good,
   no app is quit, `sudo` is never used, and the app's data in `~/Library` is left in place.

Space is freed only when you empty the Trash. If the Trash is on another disk, the move fails and
nothing is deleted instead. In an isolated home (tests and acceptance runs), only apps inside that
home can be moved.

## Privacy

The inventory is built on demand, kept in memory only, and never written to history, reports or exports.
No network access, no telemetry. In privacy mode, paths are masked like everywhere else.

## Limits

- macOS only. Apps outside the two Applications folders are not listed.
- Mobile-device-management (MDM) installed apps cannot be detected as such; they are usually owned by the
  system and therefore shown as _Review yourself_.
- Homebrew detection compares cask folder names with app names, so it can miss casks whose name differs
  from the app.
- Running apps are detected from the process list (`ps`); if it cannot be read, the app is shown as
  _Review yourself_.
