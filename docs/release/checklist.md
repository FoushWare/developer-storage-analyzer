# Release checklist (#37)

Releases are **manual and human-approved**. Nothing in CI publishes, tags or creates releases.

## Automated gates (must be green on the release commit)

- [ ] CI `verify` (Node 22 and 24): format, lint, typecheck, `test:coverage` thresholds, `pnpm audit --audit-level high`, non-root permission tests
- [ ] CI `e2e`: build, `test:pack` (12 checks), Playwright
- [ ] Optional macOS CI job run via `workflow_dispatch`

## Manual gates

- [ ] No open high-severity safety or security issues
- [ ] macOS hardware verification recorded on #34 (see [compatibility](../compatibility.md))
- [ ] #16 manual approval recorded for destructive commands
- [ ] License confirmed by the maintainer (MIT proposed)
- [ ] CHANGELOG updated; version bumped in `release/package.json`
- [ ] `npm view developer-storage-analyzer` re-checked for name availability
- [ ] Package contents reviewed: `pnpm build && pnpm test:pack`, then `npm pack --dry-run` in `dist/package`

## Publishing (maintainer only, after explicit approval)

1. Tag `vX.Y.Z` on the reviewed commit.
2. From `dist/package`: `npm publish --provenance --access public` (with 2FA).
3. Create the GitHub release from the tag with the CHANGELOG section.

Security issues are reported privately as described in `SECURITY.md`.
