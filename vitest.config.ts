import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.test.ts',
      'tests/security/**/*.test.ts',
    ],
    environment: 'node',
    testTimeout: 20000,
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      exclude: ['packages/*/src/index.ts', 'packages/cli/src/bin.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
      // Release gate: set just below measured values (2026-12-09). Raise, never lower, without review.
      thresholds: {
        lines: 80,
        statements: 78,
        functions: 85,
        branches: 65,
        'packages/safety/src/**': { lines: 90, branches: 80 },
        'packages/cleanup/src/**': { lines: 80, branches: 75 },
      },
    },
  },
});
