import { test, expect } from '@playwright/test';
import { startDashboard } from './launch-helper.ts';
import { waitScanIdle } from './scan-helper.ts';
test('overview groups in both directions', async ({ browser }) => {
  const d = await startDashboard();
  try {
    for (const width of [1440, 390]) {
      const ctx = await browser.newContext({
        baseURL: d.base,
        storageState: d.storageState,
        viewport: { width, height: 900 },
        reducedMotion: 'reduce',
      });
      await ctx.addInitScript((w) => {
        localStorage.setItem('dsa-theme', w === 390 ? 'light' : 'dark');
        localStorage.setItem('dsa-locale', w === 390 ? 'ar' : 'en');
      }, width);
      const page = await ctx.newPage();
      await page.goto('/#/overview');
      await waitScanIdle(page);
      await expect(page.getByTestId('storage-figures')).toBeVisible();
      const usage = page.getByTestId('dev-usage'),
        savings = page.getByTestId('dev-savings');
      await expect(savings).toBeVisible();
      const l = (await usage.boundingBox())!,
        r = (await savings.boundingBox())!;
      if (width === 1440) {
        expect(l.y).toBeLessThan(650);
        expect(r.y).toBe(l.y);
        expect(r.x).toBeGreaterThan(l.x);
      } else expect(r.y).toBeGreaterThan(l.y);
      await expect(page.getByTestId('trash-review')).toHaveCount(0);
      if (process.env.OV_SHOT)
        await page.screenshot({
          path: 'docs/images/overview-147/' + process.env.OV_SHOT + width + '.png',
        });
      await savings.locator('summary').first().click();
      const item = savings.getByRole('checkbox').first();
      const checked = await item.isChecked();
      await item.click();
      expect(await item.isChecked()).toBe(!checked);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1);
      await item.click();
      if (process.env.OV_SHOT)
        await savings.screenshot({ path: 'docs/images/overview-147/details' + width + '.png' });
      if (width === 1440) {
        const disk = { totalBytes: 100e6, freeBytes: 98e6, usedBytes: 2e6, mount: '/' };
        await page.route('**/api/disk', (r) => r.fulfill({ json: disk }));
        await page.route('**/api/trash-snapshot', (r) =>
          r.fulfill({ json: { disk, trash: { status: 'measured', size: 0, reclaimable: 0 } } }),
        );
        await page.route('**/api/scans/latest', async (r) => {
          const res = await r.fetch();
          await r.fulfill({
            response: res,
            json: {
              ...(await res.json()),
              candidates: [],
              disk,
              partial: false,
              status: 'completed',
            },
          });
        });
        await page.reload();
        await expect(savings).toContainText('No eligible developer items');
        await expect(page.getByTestId('trash-card')).toHaveCount(0);
      }
      await ctx.close();
    }
  } finally {
    await d.close();
  }
});
