# Testing guide

All tests run against **temporary fixtures** (`tests/helpers/fixtures.ts`) and a **fake command runner**. No test touches your real home directory or runs real native cleanup commands.

## Commands

| Command              | What it runs                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm test`          | Vitest: unit, integration and security suites                                               |
| `pnpm test:coverage` | Same, with coverage thresholds enforced (see below)                                         |
| `pnpm test:e2e`      | Playwright against the built CLI and dashboard (run `pnpm build` first)                     |
| `pnpm test:pack`     | `npm pack`, install into a temp project outside the workspace, run the binary and dashboard |
| `pnpm bench`         | Scan benchmark on a synthetic fixture (see [performance](performance.md))                   |
| `pnpm verify`        | format, lint, typecheck, tests, build, pack                                                 |

## Suites

| Path                                            | Purpose                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `tests/unit`                                    | Pure functions: sizes, parsers, policy                                                               |
| `tests/integration`                             | Scan engine, cleanup plans and execution, CLI, M05 discovery, freed-space reconciliation             |
| `tests/security/filesystem-adversarial.test.ts` | Symlink swaps, tampered plans, command injection                                                     |
| `tests/security/filesystem-regression.test.ts`  | Unicode/newline/metacharacter names, hard links, races, loops, permission failures, Trash collisions |
| `tests/security/server.test.ts`                 | Loopback server: Host, Origin, CSRF, tokens, bodies, static paths, cross-origin cleanup              |
| `tests/security/privacy.test.ts`                | Proves the CLI opens no network connections                                                          |
| `tests/e2e`                                     | Dashboard flows, accessibility basics, responsive layout, browser-side privacy                       |

Tests that need a non-root user (permission denial) are skipped when running as root and run in CI.

## Coverage gates

Measured on 2026-12-09: 82.9% lines, 67.9% branches overall. Thresholds in `vitest.config.ts` sit just below that: lines 80, statements 78, functions 85, branches 65, with stricter floors for `packages/safety` (lines 90, branches 80) and `packages/cleanup` (lines 80, branches 75). Raise them as coverage improves; lowering one needs a reason in the PR.

## Writing tests

- Build data with `createFixture()` and `write()`; clean up in `afterEach`.
- Use `fakeRunner({ tool: (args) => ({ stdout, exitCode }) })` for native tools. Never call real `docker`, `npm`, `brew` and so on.
- For any change to `packages/safety` or `packages/cleanup`, add an adversarial case: what happens if the filesystem changes between scan, plan and execution?
- Do not fabricate expected sizes; measure them with `fs.stat` in the test.
