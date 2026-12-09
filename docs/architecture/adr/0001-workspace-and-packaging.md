# ADR-0001: pnpm workspace, single bundled npm package

Status: accepted (2026-12-09)

**Context.** The product must install with `npx` as one package, yet keep clear module boundaries.

**Decision.** Use a pnpm workspace with private internal packages (`@dsa/*`, never published). The CLI and all internal packages are bundled by esbuild into one ESM file; the dashboard is built by Vite into static assets copied into the package. Runtime dependencies (commander, zod) are bundled, so the published package has no runtime dependencies. No Nx/Turborepo: the graph is small and pnpm filters are sufficient.

**Consequences.** Fast `npx` start, small supply-chain surface, reproducible tarball. Internal packages import each other via TypeScript source in development.
