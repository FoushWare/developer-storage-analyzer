import { defineConfig } from '@playwright/test';

/**
 * Storage UX redesign screenshots (not part of CI):
 *   pnpm build && SHOTS_PHASE=after pnpm exec playwright test -c scripts/ux-shots/playwright.config.ts --trace off
 * A synthetic demo home (developer projects plus generated media), privacy mode on and a
 * fixed demo disk size. Nothing from the real machine is shown.
 */
export default defineConfig({
  testDir: '.',
  testMatch:
    process.env.SHOTS_PHASE === 'before'
      ? /before\.spec\.ts/
      : process.env.SHOTS_PHASE === 'pages'
        ? /pages\.spec\.ts/
        : process.env.SHOTS_PHASE === 'journey'
          ? /journey\.spec\.ts/
          : process.env.SHOTS_PHASE === 'readme'
            ? /readme\.spec\.ts/
            : process.env.SHOTS_PHASE === 'v051'
              ? /v051\.spec\.ts/
              : process.env.SHOTS_PHASE === 'deep'
                ? /deep\.spec\.ts/
                : /after\.spec\.ts/,
  globalSetup: './setup.ts',
  globalTeardown: './teardown.ts',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 180_000,
  use: {
    baseURL: process.env.DSA_SHOTS_URL,
    storageState: 'scripts/ux-shots/.state/storage.json',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: Number(process.env.SHOTS_DPR ?? 1),
    colorScheme: process.env.SHOTS_THEME === 'light' ? 'light' : 'dark',
    trace: 'off',
  },
});
