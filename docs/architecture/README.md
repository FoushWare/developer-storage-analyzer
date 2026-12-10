# Architecture (M00 · #5)

```mermaid
flowchart LR
  subgraph Interfaces
    CLI[packages/cli<br/>Commander]
    DASH[apps/dashboard<br/>React + Vite]
  end
  SERVER[packages/server<br/>node:http + SSE]
  APP[packages/app<br/>application service]
  CORE[packages/core<br/>engine · traversal · sizes · store · platform]
  SCAN[packages/scanners<br/>rule packs]
  SAFE[packages/safety<br/>policy · guard]
  CLEAN[packages/cleanup<br/>plans · executor · native adapters]
  CONTRACTS[packages/contracts<br/>Zod schemas]

  CLI --> APP
  DASH -- HTTP/SSE --> SERVER --> APP
  APP --> CORE & SCAN & SAFE & CLEAN
  SCAN --> CORE
  SAFE --> CORE
  CLEAN --> SAFE
  CORE --> CONTRACTS
```

## Pipeline

```mermaid
flowchart LR
  A[Scan] --> B[Candidate classification<br/>safety policy] --> C[User selection] --> D[Cleanup plan<br/>frozen + hashed + fingerprints]
  D --> E[Approval<br/>hash echo, risk/permanent acks] --> F[Final revalidation<br/>per action] --> G[Execution<br/>trash · delete · native] --> H[Recovery measurement<br/>statfs before/after] --> I[Audit/history]
```

## Packages

| Package          | Responsibility                                                                                                                               | Depends on             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `contracts`      | Versioned Zod schemas and types for candidates, scans, plans, reports, settings, history, events                                             | zod                    |
| `core`           | Platform adapter, bounded concurrency, safe traversal, size accounting, scanner registry/interfaces, scan engine, JSON store, command runner | contracts              |
| `scanners`       | Scanner definitions (known locations, project rules, native tools)                                                                           | core                   |
| `safety`         | Central risk/eligibility policy and filesystem guard                                                                                         | core                   |
| `cleanup`        | Plan creation, approval checks, executor, native command allowlist, Trash                                                                    | safety, core           |
| `app`            | Composition root used by both CLI and server (settings, history, scans, plans)                                                               | all of the above       |
| `server`         | Loopback HTTP API, session/CSRF, SSE, static assets                                                                                          | app                    |
| `cli`            | Commands; bundles everything into one executable                                                                                             | app, server            |
| `apps/dashboard` | React UI, built to static assets shipped in the npm package                                                                                  | contracts (types only) |

Scanners never delete and never decide eligibility: they _propose_ risk; the safety policy can only raise it. The executor only accepts plans created by the planner, and re-checks everything at execution time.

## Key decisions

See [`adr/`](./adr). Summary:

1. ADR-0001 pnpm workspace + one bundled npm package (esbuild), no Nx/Turbo.
2. ADR-0002 Zod contracts as the single source of truth.
3. ADR-0003 No file contents are read for sizing; only `.gitignore` at project roots.
4. ADR-0004 Plan/approve/revalidate cleanup; Trash by default.
5. ADR-0005 Loopback server with token→cookie bootstrap and CSRF header.
6. ADR-0006 MIT license (confirmed by the maintainer on 2026-12-10), Node ≥22.12, TypeScript 6 (typescript-eslint does not support TS 7 yet).

## Size semantics

- **Logical** — sum of `st_size` (apparent size).
- **Allocated** — sum of `st_blocks × 512`, each inode counted once per scan (hard links, nested candidates).
- **Estimated reclaimable** — allocated blocks of single-link inodes counted first by this candidate; hard-linked blocks are reported as _shared_ and excluded.
- **Measured recovery** — change in free space (`statfs`) before/after execution. Affected by Trash, APFS snapshots, purgeable space and concurrent activity.

APFS clones (copy-on-write) cannot be detected cheaply; cloned files are counted as fully allocated (documented limitation).

## Milestone exit criteria

Each milestone requires: format, lint, typecheck, unit/integration tests green; new behaviour documented; ledger and GitHub issue evidence updated; PR opened against the previous milestone branch.
