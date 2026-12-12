# Run an unreleased version locally from source

These commands build the exact npm tarball that would be published from a commit, then install and run it **without publishing anything**. To use the published release instead, run `npx developer-storage-analyzer` or `npm install -g developer-storage-analyzer`. They need macOS and Node.js 22.12 or newer (verified on an Apple M2 with macOS 26.6.2 only).

Everything here is read-only for your files until you approve a cleanup plan yourself. Scans never delete anything.

## 1. Prerequisites (once)

```sh
node --version            # must print v22.12.0 or newer
corepack enable           # provides the pinned pnpm 10.28 from package.json
```

If Node is older, install a current LTS, for example with `brew install node@22` or `nvm install 22`.

## 2. Get the source and build the tarball

```sh
git clone https://github.com/FoushWare/developer-storage-analyzer.git
cd developer-storage-analyzer
git checkout master                          # or the branch or commit you want to try
pnpm install --frozen-lockfile
pnpm build                                   # dashboard (Vite) + bundled CLI (esbuild)
pnpm test:pack                               # packs and installs it in a temp dir outside the repo
(cd dist/package && npm pack)                # writes dist/package/developer-storage-analyzer-<version>.tgz
TGZ=$(ls "$PWD"/dist/package/developer-storage-analyzer-*.tgz)
```

## 3a. Run it without installing globally (recommended for acceptance)

```sh
mkdir -p ~/dsa-local && cd ~/dsa-local
npm install --no-audit --no-fund "$TGZ"
npx dsa --version                            # the version in release/package.json
npx dsa doctor
npx dsa scan                                 # read-only
npx dsa clean --dry-run                      # shows the plan, changes nothing
npx dsa dashboard                            # opens http://127.0.0.1:4874 with a one-time link
```

Remove it later with `rm -r ~/dsa-local`.

## 3b. Or install the command globally from the tarball

```sh
npm install -g "$TGZ"
dsa --version
dsa                                          # no arguments: starts the dashboard
dsa scan --verbose
dsa dashboard --port 4875 --no-open          # prints the one-time link instead of opening a browser
```

Uninstall with `npm uninstall -g developer-storage-analyzer`.

## 4. Run straight from the repository (developers)

```sh
node dist/package/dist/cli.js scan
node dist/package/dist/cli.js dashboard
```

## Where things are stored

- Settings and history: `~/Library/Application Support/developer-storage-analyzer/` (delete it to reset).
- To keep a test run separate from your real settings, prefix any command with `DSA_DATA_DIR=/tmp/dsa-test`.

## Personal files

Large files, archives and device backups are **off by default**. Turn them on under Settings → Personal files (opt-in), or for one scan with `dsa scan --scanner large-files --scanner device-backups`. They appear only on the Personal files page, are never preselected and can only be moved to the Trash.

## Trash is not freed space

Items moved to the Trash still use disk space until you empty the Trash yourself; this tool never empties it. Reports show "Moved to Trash (not freed yet)" separately from space actually freed.
