## What and why

## How it was verified

- [ ] `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`
- [ ] `pnpm build && pnpm test:e2e && pnpm test:pack` (if UI, server or packaging changed)

## Safety checklist

- [ ] No real cleanup was run against a real home directory
- [ ] Changes to safety, cleanup or server code include a test for the hostile case
- [ ] No new network access, telemetry or runtime dependency
- [ ] Docs updated for changed behaviour (support matrix regenerated if scanners changed)
