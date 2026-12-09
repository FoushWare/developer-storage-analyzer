# Contributing

Thanks for helping. This project deletes files for people, so changes are held to a high safety bar.

## Setup

```sh
pnpm install
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test   # fast gate
pnpm build && pnpm test:e2e && pnpm test:pack                    # full gate
```

Node 22.12+ and pnpm 10 are required. See the [testing guide](docs/testing.md) for suites and coverage thresholds.

## Ground rules

- **Never run cleanup against a real home directory** while developing or testing. Use `createFixture()` and `fakeRunner`.
- Do not use `child_process.exec` or shell strings. Native commands go through the allowlist in `packages/cleanup`.
- Scanners propose risk; only `packages/safety` decides eligibility. Do not bypass `verifyTarget`.
- Do not add network calls, telemetry or runtime dependencies without discussion.
- Unknown sizes are `null`, not `0`. Do not fabricate numbers in code, tests or docs.

## Pull requests

- Keep PRs focused; describe what you verified and how.
- Changes to `packages/safety`, `packages/cleanup` or `packages/server` need a test for the failure mode (what if the filesystem or request is hostile?).
- New scanners: follow [Writing a scanner](docs/guides/scanner-development.md) and regenerate the support matrix.
- Update docs that describe changed behaviour.

## Reporting bugs

Use the issue templates. Include `dsa doctor --json` and, if relevant, `dsa scan --json --redact`. Review the output before posting. For security issues, see [SECURITY.md](SECURITY.md).
