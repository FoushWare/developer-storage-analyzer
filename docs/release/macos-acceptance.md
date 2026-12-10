# macOS acceptance test: v0.1.0-beta.1

Target machine: **Apple M2, 8 GB RAM**, current macOS, Node.js 22.12+. Takes about 20–30 minutes. Record the result on issue #34.

Nothing in this procedure deletes your files. The only change it can make is optional step 4, which moves a `node_modules` folder that the script creates itself into the Trash.

## 0. Prepare

Build the tarball as in [local-run.md](../local-run.md) steps 1–2. Then:

```sh
cd developer-storage-analyzer
TGZ="$PWD/dist/package/developer-storage-analyzer-0.1.0-beta.1.tgz"
shasum -a 256 "$TGZ"            # note the checksum in the report
```

Close memory-heavy apps you don't need, so the memory reading reflects the tool rather than other apps.

## 1. Automated read-only smoke test

```sh
node scripts/macos-acceptance.mjs "$TGZ"
```

It installs the tarball into a temporary folder and uses a temporary data folder. It then checks:

- the machine, `--version` and `doctor`
- a full read-only scan, including wall-clock time and peak memory (warns above 1 GB)
- the safety rules on your real data: no personal files without opt-in; nothing personal, backup, app-data, AI-model, runtime, high-risk or protected is preselected; credential folders are never eligible; the disabled beta commands stay report-only
- an opt-in personal-files scan, which is read-only
- a cleanup dry run, followed by a check that every scanned path still exists
- the dashboard: the one-time link, cookie flags, CSP, CSRF, DNS-rebinding and cross-origin rejection, and that the dashboard can't be reached from your network address
- that your real npm cache (the folder `npm config get cache` names, usually `~/.npm`) was not modified by the whole run: its complete listing (every path, size and modification time) is compared before and after. The script's own `npm install` uses `--cache` with a folder inside its temporary folder and `--offline`, so npm's records for the tarball never reach the real cache. If you use npm elsewhere during the run, this check can fail for that reason; rerun when idle.

Add `--isolation-test` to also prove that native cleanup is confined: it builds a throw-away home under the system temp folder with its own npm and Homebrew caches, cleans them there, and checks that npm stayed inside it, that `brew cleanup` was refused, and that your real `~/.npm` and `~/Library/Caches/Homebrew` were not modified (complete listing, not only the top level).

```sh
node scripts/macos-acceptance.mjs "$TGZ" --isolation-test
```

Expected result: `PASS: 0 failed`. Warnings are acceptable if you can explain them, for example `doctor: Trash access` before you have ever used the Trash. The script writes `dsa-acceptance-report-<time>.md` to the current folder. Attach it to #34. Home paths in it are shown as `~`.

## 2. macOS permission prompts (manual)

1. Run `npx dsa scan --scanner large-files` from the temp install, or use `dsa` if installed. Terminal may ask for access to Downloads, Desktop or Documents.
   - [ ] Click **Don't Allow** once. The scan must still finish and report those folders as skipped. It must not crash or retry.
   - [ ] Run it again after allowing access. Large files appear only under "Personal files".
2. [ ] Without Full Disk Access, `~/Library/Application Support/MobileSync` may be unreadable. The device-backups scanner must report this and continue.

## 3. Dashboard (manual)

```sh
cd "$(mktemp -d)" && npm install --no-audit --no-fund "$TGZ" && DSA_DATA_DIR="$PWD/data" npx dsa dashboard
```

Check each item in Safari and in Chrome:

- [ ] The browser opens from the one-time link. Opening the same link again shows a sign-in error.
- [ ] Overview shows disk capacity and available space that match > About This Mac > Storage within a few GB.
- [ ] Scan: a scan streams progress and can be cancelled.
- [ ] Explorer: there are no "Large files" or "Device backups" categories. Item details open, and Reveal in Finder opens the right folder.
- [ ] Explorer › Files & folders: open a project, turn on **Show hidden files**, sort by size, **Calculate folder sizes**, go Up to `~`. Documents, Desktop and Downloads show _Privacy-protected_ and no macOS permission prompt appears. `.ssh` shows _Credential store_. **Reveal** on a regular file opens Finder; **Copy path** pastes the full path.
- [ ] Storage map: tiles are coloured by family in both themes, labels are readable, a legend chip zooms in.
- [ ] Privacy: turn it on in the sidebar; no page shows your user name (Explorer, details, Projects, Scan, Cleanup). Turn it off again.
- [ ] Personal files: shows "No personal files to review" until you enable the opt-in scanners in Settings and rescan. Then nothing is checked and there is no "select all".
- [ ] Cleanup: choose one low-risk item, generate a plan, then run **Dry run** only. Do not run the cleanup here.
- [ ] Dark theme, a narrow window of about 400 px, and keyboard-only navigation with Tab and Enter all work.
- [ ] Stop with Ctrl-C. The terminal prints nothing alarming.

## 4. Optional: real Trash on a sandbox the script creates

```sh
node scripts/macos-acceptance.mjs "$TGZ" --trash-test
```

This step:

1. Creates `~/dsa-acceptance-<time>/demo-app` containing `package.json`, `src/index.js` and a 2 MB `node_modules`.
2. Runs a non-interactive `clean` restricted to that sandbox and to that single item.

Expected:

- `node_modules` is gone from the sandbox, while `src/index.js` and `package.json` are still there.
- The report says "moved to Trash, not freed".
- The item is in the Finder Trash, and **Put Back** restores it.

Afterwards, remove the sandbox (the script prints the exact `rm -r` command) and empty the Trash if you want.

## 5. Real data (only if 1–4 passed; your decision)

This is the first time the tool touches your real files. Do it only if you are comfortable.

```sh
dsa clean          # interactive: review each item; only low-risk items are preselected
```

- [ ] Start with one or two regenerable items, such as an old project's `node_modules` or a package cache. Use **Move to Trash**, not permanent.
- [ ] Rebuild that project (`npm install` or similar) and confirm it works.
- [ ] `dsa report` shows the run, with "to Trash (not freed)" kept separate from "freed".

## Record

Post the report file and these notes on #34:

| Item                                                         | Value |
| ------------------------------------------------------------ | ----- |
| macOS version / chip / RAM                                   |       |
| Node version                                                 |       |
| Tarball SHA-256                                              |       |
| Scan time and peak memory (from the report)                  |       |
| Smoke test result (PASS/FAIL, warnings)                      |       |
| Permission prompts behaved as described                      |       |
| Dashboard checks (Safari / Chrome)                           |       |
| Trash test (optional)                                        |       |
| Anything surprising in the scan (wrong size, wrong category) |       |

Mark macOS as "verified on Apple M2 / macOS <version>" in [compatibility.md](../compatibility.md) only when this record shows a pass.
