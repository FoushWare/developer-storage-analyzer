# Automated release (GitHub Actions)

Releases run from `.github/workflows/release.yml`. It is started by hand (`workflow_dispatch`) and never runs on push. It follows the same approach as the RTL Analyzer publish workflow: OIDC trusted publishing, a version check before publishing, and registry verification after it. It adds a separate verify job, publishes the exact verified tarball, and creates the tag and release itself.

## Jobs

| Job       | Permissions                                                    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify`  | `contents: read`                                               | Checks the inputs and that the commit is on `master` and matches `release/package.json`. Installs with a frozen lockfile and runs format, lint, typecheck, tests with coverage, the dependency audit, the build, `test:pack` and the Playwright tests. Packs **one** tarball and gates it with `scripts/check-release-package.mjs` (tested in `tests/unit/release-package-check.test.ts`): an exact file allowlist (README images only as size-capped WebP under `docs/images/readme/`), the manifest (name, version, MIT, no install scripts, no runtime dependencies, `publishConfig.tag`), private paths, credentials, keys, media and network endpoints, and README images that must be served from jsDelivr pinned to this exact version and shipped in the tarball. Records SHA-256, npm integrity and per-file hashes in `release-evidence.json`, and uploads both as an artifact. |
| `publish` | `contents: read`, `id-token: write`, environment `npm-release` | Downloads that artifact and checks its SHA-256. Publishes it with `--tag <dist_tag>`, using OIDC unless the run asks for the bootstrap token. If the version already exists with the same integrity, it skips publishing; with different contents, it stops. Then waits until the registry shows the version, its integrity and the dist-tag, checks that a prerelease is not `latest`, and that `latest` did not move.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `github`  | `contents: write`                                              | Creates tag `v<version>` at the commit, or accepts an existing tag at the same commit and stops if it points elsewhere. Creates the GitHub release (a pre-release for prerelease versions) with the notes, the tarball and the evidence. An existing release is accepted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `smoke`   | none                                                           | Installs `<package>@<dist_tag>` from npm into a temporary folder with an isolated home. Runs `--version`, `doctor`, `scan` and `clean --dry-run`, and checks that nothing changed. Then loads every README image URL anonymously (no credentials) and requires HTTP 200 with an image type, retrying for up to five minutes while jsDelivr picks up the new version.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

With `publish: false`, only `verify` runs. Use this as a dry run.

## Starting a release

1. Bump `release/package.json` and the changelog in a PR. Merge it to `master` once CI is green.
2. In GitHub, go to **Actions → Release → Run workflow** and fill in the inputs:
   - `version`: for example `0.1.0-beta.2`
   - `dist_tag`: `beta` for prereleases
   - `commit`: the full SHA of the `master` commit
   - `publish`: `true`
   - `npm_auth`: `oidc` (the default). Use `bootstrap-token` only for a package's first publish, or while trusted publishing is not configured yet

Or from a terminal:

```sh
gh workflow run release.yml -f version=0.1.0-beta.2 -f dist_tag=beta -f commit=<full sha> -f publish=true -f npm_auth=oidc
```

3. Check the run summary. It lists the commit, the SHA-256, the npm integrity, and links to the npm version and the GitHub release.

## npm authentication

- **Steady state: OIDC trusted publishing.** No token is stored. On npmjs.com, open the package's Settings → Trusted publishing and add a publisher with these values:
  - GitHub Actions
  - owner `FoushWare`
  - repository `developer-storage-analyzer`
  - workflow `release.yml`
  - environment `npm-release`

  npm requires npm CLI 11.5.1 or newer, which the job installs. Provenance is not generated while the repository is private.

- **First publish of a new package.** npm cannot configure trusted publishing for a package that does not exist yet, so the first publish needs a credential from the package owner:
  1. Create a granular access token on npmjs.com with read and write access to packages and a short expiry (7 days is enough). If your account requires 2FA for writes, enable the token's bypass-2FA option.
  2. Store it as the secret `NPM_TOKEN` in the repository's `npm-release` environment (Settings → Environments).
- **npm and `latest` on a first publish:** npm always points `latest` at a package's first version and does not allow removing that tag. So after the first publish of a prerelease, `latest` also points to it. The workflow accepts this with a warning; `latest` moves when the first stable version is published.
- **After the first publish:** configure the trusted publisher above, delete the `NPM_TOKEN` secret and revoke the token. Later releases use OIDC only.
- **How the workflow chooses (since 0.1.0-beta.2, #58):** the `npm_auth` input decides, and it defaults to `oidc`. The `NPM_TOKEN` secret is passed to the publish step only when a run is started with `npm_auth=bootstrap-token`; with `oidc`, no token is read or written. The bootstrap path writes the token to `~/.npmrc` and removes it when the step ends, even on failure, and warns if the package already exists (trusted publishing should be used instead). The OIDC path stops with a clear message if the package doesn't exist yet, if npm is older than 11.5.1, or if npm rejects the trusted publisher.
- **The `0.0.0-stage` version:** npm created a placeholder version `0.0.0-stage` ("Temporary package placeholder for staged publishing") on 2026-12-10, outside this workflow. It isn't on any dist-tag, so installs ignore it, and the workflow's first-version check ignores `-stage` versions.

## Supply chain

- Every action in the release workflow is pinned to a full commit SHA, with its version in a comment. To update one, resolve the new tag to its commit (`git ls-remote --tags https://github.com/<owner>/<action>`) and change the SHA and the comment together.
- `tests/unit/release-workflow.test.ts` checks the workflow's invariants: manual start only, per-job permissions, SHA pinning, the environment binding, that the token is referenced once and only on request, that the published file is the verified tarball, the `latest` checks and the anonymous README image check.
- Recommended repository settings (maintainer): on the `npm-release` environment, require a reviewer and allow deployments from `master` only.

## Recovery

- **A partial failure:** re-run the same workflow with the same inputs. A published version, tag or release that already matches is accepted, and nothing is published twice.
- **A bad release:** follow the rollback steps in [checklist.md](checklist.md). Use `npm deprecate` and a new version. Never republish the same version.
