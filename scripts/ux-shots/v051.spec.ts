import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * v0.5.1 Scan journey & Visual Explorer screenshots, English and Arabic, dark and light, on
 * the synthetic demo home (privacy mode on). The same spec runs on the old build (before)
 * and the new one (after); steps that only exist in one build are skipped there.
 *   pnpm build && SHOTS_PHASE=v051 SHOTS_OUT=before pnpm exec playwright test -c scripts/ux-shots/playwright.config.ts --trace off
 * The running scan and the macOS access check are simulated in the browser (synthetic
 * figures, no real paths).
 */
const OUT = path.resolve('scripts/ux-shots/.out', process.env.SHOTS_OUT ?? 'v051');
const FULL =
  '.shell{height:auto!important;min-height:100dvh}.content,.content-scroll{overflow:visible!important;height:auto!important}';

async function full(page: Page, file: string) {
  const style = await page.addStyleTag({ content: FULL });
  await page.screenshot({ path: file, fullPage: true });
  await style.evaluate((el) => (el as Element).remove());
}

const LIVE = (() => {
  const startedAt = new Date(Date.now() - 95_000).toISOString();
  const scanId = 'scan_demo_live';
  const ev = (e: Record<string, unknown>) => ({ scanId, ...e });
  return {
    scanId,
    startedAt,
    events: [
      ev({
        type: 'scan-started',
        startedAt,
        roots: [],
        scanners: ['node-projects', 'large-files'],
      }),
      ...['preparing', 'known-locations', 'projects', 'native-tools', 'sizing', 'classifying'].map(
        (phase) => ev({ type: 'phase', phase }),
      ),
      ev({ type: 'phase', phase: 'inventory' }),
      ev({
        type: 'progress',
        elapsedMs: 95_000,
        directoriesVisited: 61_240,
        filesVisited: 612_800,
        candidatesFound: 214,
        currentPath: null,
        currentScanner: 'Storage inventory',
        inventory: {
          files: 412_600,
          directories: 38_900,
          allocatedBytes: 48_300_000_000,
          unscanned: 37,
          byCategory: {
            'developer-projects': 12_400_000_000,
            dependencies: 9_800_000_000,
            'app-support': 7_100_000_000,
            'production-media': 6_200_000_000,
            installers: 4_900_000_000,
            images: 3_300_000_000,
            videos: 180_000_000,
            other: 4_600_000_000,
          },
        },
      }),
    ],
  };
})();

for (const theme of ['dark', 'light'] as const)
  for (const locale of ['en', 'ar'] as const)
    test(`v051 ${locale} ${theme}`, async ({ page }) => {
      await page.addInitScript(
        ({ l, th }: { l: string; th: string }) => {
          localStorage.setItem('dsa-locale', l);
          localStorage.setItem('dsa-theme', th);
          localStorage.setItem('dsa-explorer-tab', 'storage');
        },
        { l: String(locale), th: String(theme) },
      );
      await fs.mkdir(OUT, { recursive: true });
      const f = (n: string) => path.join(OUT, `${n}-${locale}-${theme}.png`);
      const has = async (id: string) => (await page.getByTestId(id).count()) > 0;

      // Overview
      await page.goto('/#/overview');
      await expect(page.getByTestId('storage-figures')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(800);
      await page.screenshot({ path: f('01-overview') });

      // Scan page (whatever it shows first), then its full length.
      await page.goto('/#/scan');
      await page.waitForTimeout(1200);
      await page.screenshot({ path: f('02-scan') });
      await full(page, f('02-scan-full'));
      if (await has('scan-new')) {
        await page.getByTestId('scan-new').click();
        await page.waitForTimeout(500);
        await page.screenshot({ path: f('03-scan-ready') });
        if (await has('scan-advanced-options')) {
          await page.getByTestId('scan-advanced-options').locator('summary').click();
          await page.waitForTimeout(300);
          await full(page, f('03b-scan-ready-advanced'));
        }
      }
      if (await has('scan-back-results')) {
        await page.getByTestId('scan-back-results').click();
        await page.waitForTimeout(600);
        await page.getByTestId('scan-results-report').click();
        await page.waitForTimeout(400);
        await full(page, f('04-scan-technical-report'));
      }

      // Explorer (storage view)
      await page.goto('/#/explorer');
      await page.waitForTimeout(1500);
      await page.screenshot({ path: f('05-explorer') });
      await full(page, f('05-explorer-full'));
      if (await has('sb-tile')) {
        await page.getByTestId('sb-tile').first().click();
        await page.waitForTimeout(500);
        await page.screenshot({ path: f('06-explorer-drill') });
        if (await has('sb-view-list')) {
          await page.getByTestId('sb-view-list').click();
          await page.waitForTimeout(300);
          await page.screenshot({ path: f('07-explorer-list') });
          const row = page.getByTestId('sb-row').first();
          if (await row.count()) {
            await page.getByTestId('sb-row-details').first().click();
            await page.waitForTimeout(400);
            await page.screenshot({ path: f('08-explorer-details') });
            await page.keyboard.press('Escape');
          }
        }
      }
      if (await has('sb-scope-trash')) {
        await page.getByTestId('sb-scope-trash').click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: f('09-explorer-trash') });
      }
      // Potential savings: the card opens the opportunities behind it.
      await page.goto('/#/overview');
      await page.getByTestId('kpi-reclaimable').click();
      await page.getByTestId('savings-breakdown').waitFor();
      await page.waitForTimeout(300);
      await page.screenshot({ path: f('09b-potential-savings') });
      await page.getByTestId('savings-category-toggle').first().click();
      await page.getByTestId('savings-category-items').waitFor();
      await page.waitForTimeout(200);
      await page.screenshot({ path: f('09c-savings-category'), fullPage: true });
      await page.goto('/#/overview');
      await page.getByTestId('opportunities').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: f('01b-overview-opportunities') });

      // Extended Storage Access: macOS, access verified, setting off.
      await page.route('**/api/session', async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, platform: 'darwin' } });
      });
      await page.route('**/api/access', (route) =>
        route.fulfill({
          json: {
            supported: true,
            access: 'granted',
            probes: [{ id: 'trash', status: 'readable' }],
            enabled: false,
            host: { name: 'Terminal', confidence: 'likely', alternatives: [] },
            checkedAt: new Date().toISOString(),
          },
        }),
      );
      // The setting starts off in this browser (the demo server has it on already).
      await page.route('**/api/settings', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, extendedStorageAccess: false } });
      });
      await page.goto('/#/overview');
      await page.reload();
      await expect(page.getByTestId('extended-access')).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('extended-access-switch').click();
      await expect(page.getByTestId('extended-access-dialog')).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: f('10-xa-verified') });
      if (await has('xa-turn-on')) {
        await page.getByTestId('xa-turn-on').click();
        await page.waitForTimeout(500);
        await page.screenshot({ path: f('10b-xa-enabled-scan-now') });
      }
      await page.keyboard.press('Escape');
      await page.unroute('**/api/settings');
      // Access not allowed yet: short explanation, instructions only on request.
      await page.unroute('**/api/access');
      await page.route('**/api/access', (route) =>
        route.fulfill({
          json: {
            supported: true,
            access: 'denied',
            probes: [{ id: 'trash', status: 'denied' }],
            enabled: false,
            host: { name: 'Terminal', confidence: 'likely', alternatives: [] },
            checkedAt: new Date().toISOString(),
          },
        }),
      );
      await page.route('**/api/settings', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, extendedStorageAccess: false } });
      });
      await page.goto('/#/overview');
      await page.reload();
      await expect(page.getByTestId('extended-access')).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('extended-access-switch').click();
      await expect(page.getByTestId('extended-access-dialog')).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: f('10c-xa-allow') });
      await page.keyboard.press('Escape');
      await page.unroute('**/api/settings');

      // Scanning (simulated running deep scan)
      await page.route('**/api/events**', (route) => route.abort());
      await page.route('**/api/scans/active', (route) =>
        route.fulfill({
          json: { active: { scanId: LIVE.scanId, startedAt: LIVE.startedAt, events: LIVE.events } },
        }),
      );
      await page.goto('/#/scan');
      await page.reload();
      await expect(page.getByTestId('live-scan')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(2500);
      await page.screenshot({ path: f('11-scan-scanning') });
      await page.setViewportSize({ width: 1024, height: 900 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: f('12-scan-scanning-1024') });
      await page.setViewportSize({ width: 1440, height: 900 });
    });
