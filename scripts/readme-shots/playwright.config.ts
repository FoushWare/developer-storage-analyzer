import { defineConfig } from '@playwright/test';

/**
 * README screenshots (not part of CI): `pnpm build && pnpm readme:shots`.
 * A synthetic demo home, the dashboard's presentation mode (dark theme, privacy masking)
 * and fake `mdls`/`ps` for the Applications page. Nothing from the real machine is shown.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /shots\.spec\.ts/,
  globalSetup: './setup.ts',
  globalTeardown: './teardown.ts',
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 120_000,
  use: {
    baseURL: process.env.DSA_SHOTS_URL,
    storageState: 'scripts/readme-shots/.state/storage.json',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    trace: 'off',
  },
});
