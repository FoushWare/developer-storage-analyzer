# Release checklist (#37, #41)

Releases are **manual and human-approved**. Nothing in CI publishes, tags or creates releases.

## Automated gates (must be green on the release commit)

- [ ] CI `verify` passes on Node 22 and Node 24:
  - format, lint and typecheck;
  - `test:coverage` thresholds;
  - `pnpm audit --audit-level high`;
  - the non-root permission tests.
- [ ] CI `e2e` passes: build, `test:pack` (14 checks) and Playwright (16 tests).

## Manual gates for v0.1.0-beta.1

- [ ] PRs #42 → M08 reviewed and merged in order (maintainer).
- [ ] [macOS acceptance test](macos-acceptance.md) passed on the Apple M2 / 8 GB machine, with the report attached to #34.
- [ ] #16: maintainer records approval that the Trash, permanent and native cleanup paths are enabled for the beta (`docker container prune` and `ollama rm` stay disabled).
- [ ] License confirmed (MIT proposed).
- [ ] No open high-severity safety or security issues.
- [ ] `npm view developer-storage-analyzer` still returns 404, meaning the name is still free.
- [ ] `release/package.json` version is `0.1.0-beta.1` and `publishConfig.tag` is `beta`.
- [ ] Contents reviewed with `cd dist/package && npm pack --dry-run`.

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
