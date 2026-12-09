# AGENTS.md

Guidance for AI agents and contributors working in this repository.

## Start here

1. Read `docs/execution-ledger.md` (current milestone, branches, next action).
2. Read `docs/requirements-mapping.md` and `docs/security/threat-model.md`.
3. Work on the milestone branch named in the ledger; open/refresh a PR against the previous milestone branch.

## Commands

```sh
pnpm install
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test   # fast gate
pnpm build            # dashboard (Vite) + bundled CLI (esbuild)
pnpm test:e2e         # Playwright against fixtures
pnpm test:pack        # npm pack + install in a temp dir outside the workspace
```

## Hard rules

- Never run real cleanup against a real home directory. Tests use `tests/helpers/fixtures.ts` (temp dirs) and `fakeRunner` (no real native commands).
- Never publish to npm, push tags or create releases without explicit maintainer approval.
- Never use `child_process.exec`/shell strings. Native commands go through the allowlist in `packages/cleanup`.
- Scanners propose risk; only `packages/safety` decides eligibility. Do not bypass `verifyTarget`.
- Do not read file contents to compute sizes. Do not add network calls or telemetry.
- Unknown sizes are `null`, not `0`. Do not fabricate progress percentages, benchmarks or results.
- Update the ledger and GitHub issue evidence when finishing work.
