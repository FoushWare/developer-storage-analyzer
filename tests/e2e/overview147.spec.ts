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
      await page.getByTestId('explore-developer').click();
      await expect(savings).toBeVisible();
      const l = (await usage.boundingBox())!,
        r = (await savings.boundingBox())!;
      if (width === 1440) {
        expect((await page.getByTestId('explore-grid').boundingBox())!.y).toBeLessThan(650);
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
      if (!(await item.isChecked())) await item.click();
      await expect(savings.getByTestId('dev-review-global')).toBeVisible();
      if (process.env.OV_SHOT) {
        // A taller narrow viewport keeps the full panel above the fixed selection bar.
        if (width === 390) await page.setViewportSize({ width, height: 1200 });
        await savings.screenshot({ path: 'docs/images/overview-147/details' + width + '.png' });
        if (width === 390) await page.setViewportSize({ width, height: 900 });
      }
      if (width === 390) {
        await savings.getByTestId('dev-review-global').click();
        await expect(page).toHaveURL(/#\/cleanup$/);
        // Hash navigation can precede the lazy page mount. Wait for the actual
        // review before returning so we don't toggle the previous disclosure shut.
        await expect(savings).toHaveCount(0);
        await expect(
          page.getByRole('heading', { level: 1, name: 'التنظيف', exact: true }),
        ).toBeVisible();
        await page.goto('/#/overview');
        await page.getByTestId('explore-developer').click();
        await savings.locator('summary').first().click();
        await expect(item).toBeChecked();
      }
      if ((await item.isChecked()) !== checked) await item.click();
      if (width === 1440) {
        const disk = { totalBytes: 100e6, freeBytes: 98e6, usedBytes: 2e6, mount: '/' };
        await page.route('**/api/disk', (r) => r.fulfill({ json: disk }));
        await page.route('**/api/trash-snapshot', (r) =>
          r.fulfill({ json: { disk, trash: { status: 'measured', size: 0, reclaimable: 0 } } }),
        );
        let empty = false;
        let targeted = false;
        await page.route('**/api/scans/latest', async (r) => {
          const res = await r.fetch();
          const scan = await res.json();
          const dev = scan.candidates.find(
            (c: { category: string; eligible: boolean }) => c.category === 'node' && c.eligible,
          );
          const other = {
            ...dev,
            id: 'other-scope-fixture',
            category: 'browser-caches',
            displayName: 'Other scope fixture',
            path: '/fixture/other-cache',
          };
          await r.fulfill({
            response: res,
            json: {
              ...scan,
              candidates: empty ? [] : [dev, other],
              disk,
              ...(targeted ? { inventory: null, mode: 'developer' } : {}),
              partial: false,
              status: 'completed',
            },
          });
        });
        await page.reload();
        await page.getByTestId('explore-developer').click();
        // Select both fixture items through the actual UI, never executing a plan.
        await savings.locator('summary').first().click();
        await savings.getByRole('checkbox').first().check();
        await page.getByTestId('kpi-reclaimable').click();
        const otherCategory = page.locator(
          '[data-testid="savings-category"][data-category="browser-caches"]',
        );
        await otherCategory.getByTestId('savings-category-toggle').click();
        await otherCategory.getByRole('checkbox', { name: /Other scope fixture/ }).check();
        await page.goto('/#/overview');
        await page.getByTestId('explore-developer').click();
        await expect(savings.getByTestId('dev-selection-count')).toContainText(
          'Developer opportunities selected: 1 · Other items selected: 1',
        );
        await expect(savings.getByTestId('dev-review-global')).toContainText('all categories');
        await savings.getByTestId('dev-review-global').click();
        await expect(page).toHaveURL(/#\/cleanup$/);
        await expect(
          page.getByRole('button', { name: 'Deselect Other scope fixture' }),
        ).toBeVisible();
        await page.goto('/#/overview');
        empty = true;
        targeted = true;
        await page.reload();
        await page.getByTestId('explore-developer').click();
        await expect(savings.getByTestId('dev-empty')).toContainText('in scanned locations');
        await expect(savings.getByTestId('dev-coverage')).toContainText('Targeted scan only');
        targeted = false;
        await page.reload();
        await page.getByTestId('explore-developer').click();
        await expect(savings.getByTestId('dev-empty')).toContainText('No eligible developer items');
        await expect(page.getByTestId('trash-card')).toHaveCount(0);
      }
      await ctx.close();
    }
  } finally {
    await d.close();
  }
});
