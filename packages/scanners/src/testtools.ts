import type { ScannerDefinition } from '@dsa/core';
import { probeLocations, userCache } from './helpers.ts';

/** Browser-testing binaries and Electron/native-addon tooling caches (#81). */
export const testToolsScanner: ScannerDefinition = {
  id: 'test-tools',
  name: 'Browser & test tools',
  category: 'test-tools',
  description:
    'Browsers downloaded by Playwright, Cypress and Puppeteer, plus Electron, electron-builder, node-gyp and TypeScript caches.',
  platforms: ['darwin', 'linux'],
  detection: 'Known per-user cache locations.',
  permissions: 'Read access to the home directory.',
  riskPolicy: 'Low risk: every item is downloaded again by the tool when needed.',
  cleanupStrategy: 'Move to Trash.',
  regeneration:
    'npx playwright install, npx cypress install, the next puppeteer install, or the next build.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing tools are skipped.',
  async scan(ctx) {
    const low = (path: string, displayName: string, reason: string, regeneration: string) => ({
      path,
      displayName,
      risk: 'low' as const,
      reason,
      regeneration,
    });
    return probeLocations(ctx, [
      low(
        userCache(ctx, 'ms-playwright'),
        'Playwright browsers',
        'Browser builds downloaded by Playwright',
        'npx playwright install',
      ),
      low(
        userCache(ctx, 'Cypress'),
        'Cypress binaries',
        'Cypress app binaries for each installed version',
        'npx cypress install',
      ),
      low(
        '.cache/puppeteer',
        'Puppeteer browsers',
        'Chrome for Testing builds downloaded by Puppeteer',
        'Re-downloaded on the next puppeteer install',
      ),
      low(
        userCache(ctx, 'electron'),
        'Electron downloads',
        'Electron release zips',
        'Re-downloaded on the next install',
      ),
      low(
        userCache(ctx, 'electron-builder'),
        'electron-builder cache',
        'Packaging tools and runtimes downloaded by electron-builder',
        'Re-downloaded on the next package build',
      ),
      low(
        userCache(ctx, 'node-gyp'),
        'node-gyp headers',
        'Node.js headers for building native addons',
        'Re-downloaded on the next native build',
      ),
      low(
        userCache(ctx, 'typescript'),
        'TypeScript type cache',
        'Type definitions downloaded for editor IntelliSense',
        'Re-downloaded by the editor',
      ),
    ]);
  },
};
