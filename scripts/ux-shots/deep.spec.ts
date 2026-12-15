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
