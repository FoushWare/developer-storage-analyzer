# Automated release (GitHub Actions)

Releases run from `.github/workflows/release.yml`. It is started by hand (`workflow_dispatch`) and never runs on push. It follows the same approach as the RTL Analyzer publish workflow: OIDC trusted publishing, a version check before publishing, and registry verification after it. It adds a separate verify job, publishes the exact verified tarball, and creates the tag and release itself.

## Jobs

| Job       | Permissions                                                    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `verify`  | `contents: read`                                               | Checks the inputs and that the commit is on `master` and matches `release/package.json`. Installs with a frozen lockfile and runs format, lint, typecheck, tests with coverage, the dependency audit, the build, `test:pack` and the Playwright tests. Packs **one** tarball, checks its file list against an allowlist, and scans it for private paths, credentials, keys, media and network endpoints. Records SHA-256, npm integrity and per-file hashes in `release-evidence.json`, and uploads both as an artifact. |
| `publish` | `contents: read`, `id-token: write`, environment `npm-release` | Downloads that artifact and checks its SHA-256. Publishes it with `--tag <dist_tag>`. If the version already exists with the same integrity, it skips publishing; with different contents, it stops. Then waits until the registry shows the version, its integrity and the dist-tag, and checks that a prerelease is not `latest`.                                                                                                                                                                                      |
| `github`  | `contents: write`                                              | Creates tag `v<version>` at the commit, or accepts an existing tag at the same commit and stops if it points elsewhere. Creates the GitHub release (a pre-release for prerelease versions) with the notes, the tarball and the evidence. An existing release is accepted.                                                                                                                                                                                                                                                |
| `smoke`   | none                                                           | Installs `<package>@<dist_tag>` from npm into a temporary folder with an isolated home. Runs `--version`, `doctor`, `scan` and `clean --dry-run`, and checks that nothing changed.                                                                                                                                                                                                                                                                                                                                       |

With `publish: false`, only `verify` runs. Use this as a dry run.

## Starting a release

1. Bump `release/package.json` and the changelog in a PR. Merge it to `master` once CI is green.
2. In GitHub, go to **Actions → Release → Run workflow** and fill in the inputs:
   - `version`: for example `0.1.0-beta.2`
   - `dist_tag`: `beta` for prereleases
   - `commit`: the full SHA of the `master` commit
   - `publish`: `true`

Or from a terminal:

```sh
gh workflow run release.yml -f version=0.1.0-beta.2 -f dist_tag=beta -f commit=<full sha> -f publish=true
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

## Recovery

- **A partial failure:** re-run the same workflow with the same inputs. A published version, tag or release that already matches is accepted, and nothing is published twice.
- **A bad release:** follow the rollback steps in [checklist.md](checklist.md). Use `npm deprecate` and a new version. Never republish the same version.
