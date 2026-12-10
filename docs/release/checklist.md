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
- [ ] License confirmed (MIT proposed).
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

## Publishing (maintainer only, after explicit approval)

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
