import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ar } from '../../apps/dashboard/src/i18n/ar.ts';
import { en } from '../../apps/dashboard/src/i18n/en.ts';

/** Raw PNGs; `scripts/readme-shots/encode.py` turns them into the README WebPs. */
const OUT = path.resolve('scripts/readme-shots/.out');

for (const locale of ['en', 'ar'] as const) {
  const L = (k: keyof typeof en) =>
    String((locale === 'ar' ? (ar as Record<string, unknown>) : en)[k]);
  test.describe(`README screenshots (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((l) => localStorage.setItem('dsa-locale', l), locale);
    });
    const shot = async (page: Page, name: string, top?: ReturnType<Page['locator']>) => {
      if (top) await top.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      else await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
      await fs.mkdir(OUT, { recursive: true });
      await page.screenshot({ path: path.join(OUT, `${name}-${locale}.png`) });
    };

    test('overview', async ({ page }) => {
      await page.goto('/#/overview');
      await expect(page.getByRole('heading', { level: 1, name: L('nav.overview') })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await shot(page, '00-overview');
    });

    test('applications', async ({ page }) => {
      await page.goto('/#/applications');
      const table = page.getByRole('table', { name: L('apps.tableLabel') });
      await expect(table).toBeVisible();
      await page.locator('main select').nth(1).selectOption('last-used');
      // Server reasons are English-only for now, so details are shown in the English shot.
      if (locale === 'en') await table.getByRole('button', { name: 'Pixel Studio' }).click();
      await shot(page, '01-applications');
    });

    test('history', async ({ page }) => {
      await page.goto('/#/history');
      const trends = page.getByRole('region', { name: L('trends.title') });
      await trends.getByRole('group').getByRole('button').nth(3).click();
      await expect(trends.getByRole('img').first()).toBeVisible();
      await shot(page, '02-trends', trends);
      const cmp = page.getByRole('region', { name: L('compare.title') });
      const earlier = cmp.getByLabel(L('compare.earlier'));
      await earlier.selectOption({ index: (await earlier.locator('option').count()) - 1 });
      await cmp.getByRole('button', { name: L('compare.run'), exact: true }).click();
      await expect(cmp.getByTestId('scan-compare')).toBeVisible();
      await shot(page, '03-compare', cmp);
    });

    test('duplicates', async ({ page }) => {
      await page.goto('/#/duplicates');
      await page.getByLabel(L('dup.smallest')).selectOption('1000000');
      await page.getByRole('button', { name: L('dup.find') }).click();
      const table = page.getByRole('table', { name: L('dup.table') });
      await expect(table).toBeVisible({ timeout: 60_000 });
      await table.locator('summary').first().click();
      await shot(page, '04-duplicates');
    });

    test('browser caches', async ({ page }) => {
      await page.goto('/#/settings');
      // check() never unticks, so the second language run keeps it on.
      await page
        .getByRole('checkbox', {
          name: new RegExp(locale === 'ar' ? 'ذاكرة المتصفحات' : 'Browser caches'),
        })
        .check();
      await page.getByRole('button', { name: L('settings.save') }).click();
      await page.goto('/#/scan');
      await page.getByRole('button', { name: L('scanPage.start') }).click();
      await page.waitForTimeout(500);
      await expect(page.getByRole('button', { name: L('scanPage.start') })).toBeEnabled({
        timeout: 60_000,
      });
      await page.goto('/#/explorer');
      await page.getByLabel(L('col.category'), { exact: true }).selectOption('browser-caches');
      await page.waitForTimeout(500);
      await shot(page, '06-browser-caches');
    });

    test('explorer', async ({ page }) => {
      await page.goto('/#/explorer');
      await expect(page.getByRole('heading', { level: 1, name: L('nav.explorer') })).toBeVisible();
      await page.waitForTimeout(500);
      await shot(page, '05-explorer');
    });
  });
}
