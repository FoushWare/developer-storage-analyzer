# ADR-0002: Zod schemas as versioned contracts

Status: accepted (2026-12-09)

All cross-boundary data (scan results, candidates, plans, approvals, reports, settings, history, API payloads) is defined once in `packages/contracts` with `schemaVersion: 1`. Server requests and persisted files are validated at runtime. Unknown sizes are `null` with `accuracy: "unknown"`, never `0`.
