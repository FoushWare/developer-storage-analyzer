# ADR-0006: Toolchain versions and license

Status: proposed for license, accepted for toolchain (2026-12-09)

- Node.js `>=22.12.0` (Node 20 is EOL; Commander 15 requires 22.12).
- TypeScript 6.0 (TypeScript 7.0.2 was evaluated; typescript-eslint 8.75 refuses to run with TS 7).
- Vitest 5, Playwright 1.63 (matches the browsers available in CI images), ESLint 10, Prettier 3.
- License: **MIT** proposed (no license existed). Maintainer confirmation required before release.
