# Writing a scanner

Scanners discover storage and **propose** a risk. They never delete anything and never decide eligibility: `packages/safety` and the plan builder do.

## Shape

A scanner is a `ScannerDefinition` (`packages/core/src/scanner.ts`) registered in `packages/scanners/src/index.ts`:

```ts
export const exampleScanner: ScannerDefinition = {
  id: 'example', // stable, kebab-case
  name: 'Example tool',
  category: 'other', // a Category from @dsa/contracts
  description: '…',
  platforms: ['darwin', 'linux'],
  detection: 'How it finds things (shown to users)',
  permissions: 'What access it needs',
  riskPolicy: 'Why each item gets its risk',
  cleanupStrategy: 'Trash, native command or report-only',
  regeneration: 'How to get it back',
  cancellation: 'How it reacts to abort',
  errorHandling: 'What happens when tools or folders are missing',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: '.example/cache',
        displayName: 'Example cache',
        risk: 'low',
        reason: 'Download cache',
        regeneration: 'Downloaded again on next use',
      },
    ]);
  },
};
```

These metadata fields are user-facing: they generate the [support matrix](../scanners/README.md) and appear in Settings.

Other hooks:

- `projectRules`: artifact rules evaluated during the shared project traversal (see `node.ts`). Prefer these over walking the disk yourself.
- `refine(own, ctx)`: runs after project discovery with the project roots (see `runtimes.ts`).
- `optIn: true`: off unless the user enables it (for personal folders).

## Rules

- **Metadata only.** Use `ctx.exists`, `listEntries` and `lstat`. Read a file only if it is a tiny metadata file, through `readSmallText` (O_NOFOLLOW, size cap), and document it in an ADR. Never read source, `.env` or credentials.
- **Never follow symlinks.** Report them as `symlink-skipped` warnings.
- **Native commands** go through `ctx.runner` (execFile, no shell). Cleanup via a tool needs an adapter in `packages/cleanup/src/native.ts` with parameter validation.
- **Unknown sizes are `null`.** Let the engine measure paths; set `sizes` only when the tool reports them, with an honest `accuracy`.
- **Uncertain usage** means `method: 'none'` or a `confidence` score with every reason in `evidence` (see ADR-0007).
- **Errors** become warnings via `ctx.warn`; throw `ToolUnavailableError` when a required tool is missing.

## Tests

Add fixture-based tests in `tests/unit/scanners.test.ts` or `tests/integration`, using `createFixture` and `fakeRunner`. Cover: found, absent, symlinked, tool missing, tool failing, and the risk of each item. Then regenerate the matrix: `UPDATE_DOCS=1 pnpm vitest run tests/unit/docs.test.ts`.
