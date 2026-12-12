# Release checklist (#37, #41)

Releases are **manual and human-approved**. Nothing in CI publishes, tags or creates releases.

## Automated gates (must be green on the release commit)

- [ ] CI `verify` passes on Node 22 and Node 24:
  - format, lint and typecheck;
  - `test:coverage` thresholds;
  - `pnpm audit --audit-level high`;
  - the non-root permission tests.
- [ ] CI `e2e` passes: build, `test:pack` (14 checks) and Playwright (23 tests).

## Manual gates for v0.1.0-beta.1

- [ ] PRs reviewed and merged in order (maintainer), each into the branch below it, see "Merge order".
- [ ] [macOS acceptance test](macos-acceptance.md) passed on the Apple M2 / 8 GB machine, with the report attached to #34.
- [ ] #16: maintainer records approval that the Trash, permanent and native cleanup paths are enabled for the beta (`docker container prune` and `ollama rm` stay disabled).
- [x] License confirmed: MIT (maintainer, 2026-12-10).
- [ ] No open high-severity safety or security issues.
- [ ] `npm view developer-storage-analyzer` still returns 404, meaning the name is still free.
- [ ] `release/package.json` version is `0.1.0-beta.1` and `publishConfig.tag` is `beta`.
- [ ] Contents reviewed with `cd dist/package && npm pack --dry-run`.

## Merge order

The PRs are stacked: each one's base is the branch of the one before. Merge from the bottom up, with a **merge commit** (not squash or rebase), so every later branch still contains the commits it was built on and its diff stays small. After merging a PR, delete its branch: GitHub then retargets the next PR to `master` automatically (or change the next PR's base to `master` by hand).

| Step | PR  | Branch                             | Contents                                                                |
| ---- | --- | ---------------------------------- | ----------------------------------------------------------------------- |
| 1    | #42 | `claude/project-thread-lj3omk`     | M00 + M01: foundations, scanners                                        |
| 2    | #43 | `claude/m02-safety-cleanup`        | M02: safety and cleanup                                                 |
| 3    | #44 | `claude/m03-cli`                   | M03: CLI                                                                |
| 4    | #45 | `claude/m04-dashboard`             | M04: dashboard                                                          |
| 5    | #46 | `claude/m05-advanced-discovery`    | M05: advanced discovery                                                 |
| 6    | #47 | `claude/m06-testing-security`      | M06: testing and security                                               |
| 7    | #48 | `claude/m07-release-docs`          | M07: release docs                                                       |
| 8    | #49 | `claude/m08-acceptance`            | M08: beta acceptance                                                    |
| 9    | #50 | `claude/project-thread-qb6tmt`     | Remediation, Files & folders, settings fix                              |
| 10   | #51 | `claude/auto-scan-smart-selection` | Scan on launch, recommended selection, presentation preset, final fixes |

Before each merge, check that its CI is green and that the PR's base is the branch just merged (or `master`). Publish only from `master` after step 10.

## Package must match the tested source

The Mac acceptance tested the tarball built from `50ec909` (SHA-256 `6dd1daa7…3a1e`). Later commits change documentation only. Before publishing, prove the code you publish is the code that was tested:

```sh
git diff --stat 50ec909 HEAD -- packages apps scripts release tests pnpm-lock.yaml package.json   # expect: nothing
pnpm install --frozen-lockfile && pnpm build
shasum -a 256 dist/package/dist/cli.js dist/package/dist/dashboard/assets/*                       # compare with a build of 50ec909
```

Only `README.md` and `CHANGELOG.md` inside the tarball may differ. If anything under `dist/` differs, stop: the Mac acceptance must be run again.

## Post-merge verification (before publishing)

- [ ] `master` head equals the merge of #51; `git diff <#51 head> master` is empty.
- [ ] CI is green on `master`.
- [ ] `pnpm verify` and `pnpm test:e2e` pass on a clean clone of `master`.
- [ ] The built `dist/` matches the tested build (section above).

## Publishing (maintainer only, after explicit approval)

Preferred: the automated [release workflow](automated-release.md), which runs every gate below, publishes the verified tarball and creates the tag and pre-release. The manual commands are the fallback.

Run these from a clean checkout of the merged release commit:

```sh
pnpm install --frozen-lockfile && pnpm build && pnpm test:pack
cd dist/package
npm pack --dry-run                               # final look at the file list
npm login                                        # account with 2FA
npm publish --tag beta --access public           # never without --tag beta for a prerelease
npm view developer-storage-analyzer dist-tags    # expect: beta: 0.1.0-beta.1 (and no latest)
cd ../..
git tag -s v0.1.0-beta.1 -m "v0.1.0-beta.1"     # or an annotated tag: git tag -a ...
git push origin v0.1.0-beta.1
```

Then create the GitHub release, marked as a **pre-release**, from the tag. Use the text in [v0.1.0-beta.1-notes.md](v0.1.0-beta.1-notes.md) and attach the tarball and its SHA-256.

Provenance: `npm publish --provenance` only works from a supported CI with OIDC (for example GitHub Actions with `id-token: write`). A local publish omits it.

Rollback: `npm deprecate developer-storage-analyzer@0.1.0-beta.1 "<reason>"`. Unpublishing within 72 hours is possible, but it blocks reusing that version number.

Report security issues privately as described in `SECURITY.md`.

## Post-publication smoke test

On a Mac, outside any checkout, with a throw-away data folder (`DSA_DATA_DIR=$(mktemp -d)`):

- [ ] `npm view developer-storage-analyzer dist-tags` shows the released version on the intended tag (`latest` for a stable release, `beta` for a prerelease; a prerelease never moves `latest`).
- [ ] `npm view developer-storage-analyzer@<version> dist.integrity` matches the local `npm pack` of the release commit.
- [ ] `npx developer-storage-analyzer --version` (stable) or `npx developer-storage-analyzer@beta --version` (prerelease) prints the version.
- [ ] For a stable release: `npm install -g developer-storage-analyzer` then `dsa --version` prints the version.
- [ ] `doctor` and `scan --json --redact` complete (exit 0, or 4 for a documented partial result).
- [ ] `dashboard` opens on 127.0.0.1 and runs one read-only scan.
- [ ] `clean --dry-run` changes nothing. Do not run a real cleanup as part of the smoke test.

## Rollback

- A broken beta: `npm deprecate developer-storage-analyzer@0.1.0-beta.1 "<reason>; use <next version>"`, then publish a fixed `0.1.0-beta.2` with `--tag beta`.
- If `latest` was set by mistake: `npm dist-tag rm developer-storage-analyzer latest` (or point it at a safe version).
- Unpublish only within 72 hours and only for a serious problem (for example a leaked secret); the version number can never be reused.
- Mark the GitHub pre-release as such in its notes, or delete it and its tag if the npm version was unpublished.
