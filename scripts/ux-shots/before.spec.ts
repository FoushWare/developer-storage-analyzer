import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/** Baseline (0.3.0) screenshots of the pages the redesign changes. */
const OUT = path.resolve('scripts/ux-shots/.out/before');

for (const locale of ['en', 'ar'] as const) {
  test.describe(`before (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((l) => localStorage.setItem('dsa-locale', l), locale);
    });
    const shot = async (page: Page, name: string, full = false) => {
      await page.waitForTimeout(500);
      await fs.mkdir(OUT, { recursive: true });
      await page.screenshot({ path: path.join(OUT, `${name}-${locale}.png`), fullPage: full });
    };
    test('pages', async ({ page }) => {
      for (const [route, name] of <Array<[string, string]>>[
        ['overview', '01-overview'],
        ['explorer', '02-explorer'],
        ['personal', '03-personal'],
        ['scan', '04-scan'],
        ['duplicates', '05-duplicates'],
      ]) {
        await page.goto(`/#/${route}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await shot(page, name, true);
      }
      // Cleanup with permanent deletion: the typed confirmation sits at the end of the page.
      await page.goto('/#/cleanup');
      await page.locator('input[type=radio]').nth(1).check();
      await page.locator('main button.btn-primary').first().click();
      await page.waitForTimeout(800);
      await shot(page, '06-cleanup-inline-confirm', true);
    });
  });
}
