import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * Deep storage scan screenshots (Comprehensive Storage Discovery & Accuracy): the coverage
 * card, the disk bar by storage group, the Explorer Storage tab and the Scan page coverage
 * details, in English and Arabic, dark and light, on the synthetic demo home:
 *   pnpm build && SHOTS_PHASE=deep pnpm exec playwright test -c scripts/ux-shots/playwright.config.ts --trace off
 */
const OUT = path.resolve('scripts/ux-shots/.out', process.env.SHOTS_OUT ?? 'deep');

for (const theme of ['dark', 'light'] as const)
  for (const locale of ['en', 'ar'] as const)
    test(`deep ${locale} ${theme}`, async ({ page }) => {
      await page.addInitScript(
        ({ l, th }: { l: string; th: string }) => {
          localStorage.setItem('dsa-locale', l);
          localStorage.setItem('dsa-theme', th);
          localStorage.removeItem('dsa-explorer-tab');
        },
        { l: String(locale), th: String(theme) },
      );
      await fs.mkdir(OUT, { recursive: true });
      const shot = (n: string) =>
        page.screenshot({ path: path.join(OUT, `${n}-${locale}-${theme}.png`) });
      await page.goto('/#/overview');
      await expect(page.getByTestId('storage-coverage')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await page.waitForTimeout(800);
      await shot('01-overview');
      await page.getByTestId('storage-figures').screenshot({
        path: path.join(OUT, `02-disk-bar-${locale}-${theme}.png`),
      });
      await page.getByTestId('storage-coverage').screenshot({
        path: path.join(OUT, `03-coverage-${locale}-${theme}.png`),
      });
      await page.getByTestId('coverage-explore').click();
      await expect(page.getByTestId('inventory-explorer')).toBeVisible();
      await page.waitForTimeout(500);
      await shot('04-explorer-storage');
      await page.getByTestId('inv-view-media').click();
      await page.waitForTimeout(300);
      await shot('05-explorer-media');
      await page.getByTestId('inv-view-all').click();
      // Open the first folder of the tree (the home folder) and the next level.
      await page.getByTestId('inv-folders').locator('tbody tr button').first().click();
      await page.waitForTimeout(300);
      await page.getByTestId('inv-folders').scrollIntoViewIfNeeded();
      await shot('06-explorer-folders');
      await page.getByTestId('inv-files').scrollIntoViewIfNeeded();
      await shot('07-explorer-files');
      await page.goto('/#/scan');
      await expect(page.getByTestId('coverage-details')).toBeVisible();
      await page.getByTestId('coverage-details').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot('08-scan-coverage-details');
    });

/**
 * 0.5.0-beta.1 experience: Full Disk Access guide, Advanced full disk analysis, the scan
 * modes and the live "measured so far" panel. Platform, unreadable folders and the running
 * scan are simulated in the browser (synthetic figures, no real paths).
 */
for (const theme of ['dark', 'light'] as const)
  for (const locale of ['en', 'ar'] as const)
    test(`experience ${locale} ${theme}`, async ({ page }) => {
      await page.addInitScript(
        ({ l, th }: { l: string; th: string }) => {
          localStorage.setItem('dsa-locale', l);
          localStorage.setItem('dsa-theme', th);
        },
        { l: String(locale), th: String(theme) },
      );
      await fs.mkdir(OUT, { recursive: true });
      const shot = (n: string) =>
        page.screenshot({ path: path.join(OUT, `${n}-${locale}-${theme}.png`) });
      await page.route('**/api/session', async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, platform: 'darwin' } });
      });
      await page.route('**/api/scans/latest', async (route) => {
        const res = await route.fetch();
        const body = await res.json();
        if (body?.inventory) {
          const home = String(body.inventory.roots[0]?.path ?? '');
          body.inventory.unscannedCount = {
            ...body.inventory.unscannedCount,
            'permission-denied': 51,
          };
          body.inventory.unscanned = [
            { path: `${home}/.Trash`, reason: 'permission-denied' },
            ...body.inventory.unscanned,
          ];
          body.inventory.permissionHost = 'Terminal';
        }
        await route.fulfill({ response: res, json: body });
      });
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
      await page.goto('/#/overview');
      await expect(page.getByTestId('extended-access')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(500);
      await page.getByTestId('storage-coverage').screenshot({
        path: path.join(OUT, `09-coverage-access-${locale}-${theme}.png`),
      });
      await page.getByTestId('extended-access-switch').click();
      await expect(page.getByTestId('extended-access-dialog')).toBeVisible();
      await page.waitForTimeout(300);
      await shot('09b-extended-access-dialog');
      await page.getByTestId('xa-continue').click();
      await page.getByTestId('inventory-map').scrollIntoViewIfNeeded();
      await page.mouse.move(2, 2);
      await page.waitForTimeout(300);
      await page
        .locator('section', { has: page.getByTestId('inventory-map') })
        .first()
        .screenshot({
          path: path.join(OUT, `13-storage-map-${locale}-${theme}.png`),
        });
      await page.getByTestId('kpis').screenshot({
        path: path.join(OUT, `14-kpis-${locale}-${theme}.png`),
      });
      await page.getByTestId('media-overview').screenshot({
        path: path.join(OUT, `15-media-overview-${locale}-${theme}.png`),
      });
      await page.locator('[aria-haspopup="menu"]').first().click();
      await expect(page.getByTestId('rescan-menu')).toBeVisible();
      await page.waitForTimeout(300);
      await shot('10-rescan-menu-advanced');
      await page.keyboard.press('Escape');
      await page.goto('/#/scan');
      await expect(page.getByTestId('scan-modes')).toBeVisible();
      await page.waitForTimeout(300);
      await shot('11-scan-modes');
      await page.getByTestId('coverage-permissions').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot('16-scan-permissions');

      // A running full disk analysis, simulated: the live panel with storage measured so far.
      const startedAt = new Date(Date.now() - 95_000).toISOString();
      const scanId = 'scan_demo_live';
      const ev = (e: Record<string, unknown>) => ({ scanId, ...e });
      const events = [
        ev({
          type: 'scan-started',
          startedAt,
          roots: [],
          scanners: ['node-projects', 'package-caches', 'large-files'],
        }),
        ...[
          'preparing',
          'known-locations',
          'projects',
          'native-tools',
          'sizing',
          'classifying',
        ].map((phase) => ev({ type: 'phase', phase })),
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
              other: 4_600_000_000,
            },
          },
        }),
      ];
      await page.route('**/api/events**', (route) => route.abort());
      await page.route('**/api/scans/active', (route) =>
        route.fulfill({ json: { active: { scanId, startedAt, events } } }),
      );
      await page.goto('/#/overview');
      await page.reload();
      await expect(page.getByTestId('live-inventory')).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(6000);
      await page.getByTestId('live-scan').screenshot({
        path: path.join(OUT, `12-live-inventory-${locale}-${theme}.png`),
      });
    });
