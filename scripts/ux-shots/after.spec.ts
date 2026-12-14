import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Storage UX redesign screenshots (#107): the twelve views of the brief, in English and
 * Arabic (right to left), on the synthetic demo home with privacy mode on.
 */
const OUT = path.resolve('scripts/ux-shots/.out/after');

for (const locale of ['en', 'ar'] as const) {
  test.describe(`after (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((l) => {
        localStorage.setItem('dsa-locale', l);
        sessionStorage.removeItem('dsa-media-filters');
      }, locale);
    });
    const shot = async (page: Page, name: string, opts: { full?: boolean; el?: Locator } = {}) => {
      await page.waitForTimeout(600);
      await fs.mkdir(OUT, { recursive: true });
      const file = path.join(OUT, `${name}-${locale}.png`);
      if (opts.el) await opts.el.screenshot({ path: file });
      else await page.screenshot({ path: file, fullPage: opts.full ?? false });
    };
    const media = async (page: Page) => {
      await page.goto('/#/media');
      await expect(page.getByTestId('media-card').first()).toBeVisible();
    };
    /** Opens the largest file of a kind (by the kind's icon, so it works in both languages). */
    const details = async (page: Page, icon: string) => {
      await page.getByTestId('media-kinds').getByRole('button').filter({ hasText: icon }).click();
      await page.getByTestId('media-card').first().getByRole('button').first().click();
      const d = page.getByTestId('media-details');
      await expect(d).toBeVisible();
      return d;
    };

    test('overview, map and category navigation', async ({ page }) => {
      await page.goto('/#/overview');
      await expect(page.getByTestId('storage-figures')).toBeVisible();
      await shot(page, '01-storage-overview');
      // A taller window so the whole map card sits above the selection bar.
      await page.setViewportSize({ width: 1440, height: 1500 });
      const map = page.getByTestId('storage-map');
      const card = page.locator('section').filter({ has: map });
      await card.scrollIntoViewIfNeeded();
      await shot(page, '02-storage-map', { el: card });
      // Drill into the biggest family, then hover nothing: breadcrumbs and synced list.
      await map.getByTestId('map-list').getByRole('button').first().click();
      await page.waitForTimeout(400);
      await shot(page, '03-category-navigation', { el: card });
    });

    test('media grid, large files list and previews', async ({ page }) => {
      await media(page);
      await shot(page, '04-media-grid');
      await page.locator('[role=search] select').first().selectOption(String(50_000_000));
      await page.locator('[role=group] button').nth(1).click();
      await expect(page.getByTestId('media-list')).toBeVisible();
      await shot(page, '05-large-files-list');
      await page.locator('[role=group] button').nth(0).click();
      await page.locator('[role=search] select').first().selectOption('0');
      // The largest photo the browser can decode (RAW and HEIC show an icon instead).
      await page.locator('[role=search] select').nth(1).selectOption('jpg');
      await page.getByRole('searchbox').fill('IMG_4021');
      const img = await details(page, '▣');
      await expect
        .poll(() => img.locator('img').evaluate((e: HTMLImageElement) => e.naturalWidth))
        .toBeGreaterThan(0);
      await shot(page, '06-image-preview');
      await page.keyboard.press('Escape');
      await page.locator('[role=search] select').nth(1).selectOption('');
      await page.getByRole('searchbox').fill('');
      const vid = await details(page, '▶');
      await expect
        .poll(() => vid.locator('video').evaluate((e: HTMLVideoElement) => e.readyState))
        .toBeGreaterThanOrEqual(1);
      await vid.locator('video').evaluate(async (e: HTMLVideoElement) => {
        e.currentTime = 2;
        await new Promise((r) => e.addEventListener('seeked', r, { once: true }));
      });
      await shot(page, '07-video-preview');
      await page.keyboard.press('Escape');
    });

    test('selection bar and cleanup review', async ({ page }) => {
      await media(page);
      for (const name of ['Product teaser v3', 'Holiday drone', 'IMG_4021']) {
        await page.getByRole('searchbox').fill(name);
        await page.getByTestId('media-card').first().getByRole('checkbox').check();
      }
      await page.getByRole('searchbox').fill('');
      const bar = page.getByTestId('selection-bar');
      await expect(bar).toBeVisible();
      await shot(page, '08-selection-bar');
      await bar.getByRole('button').filter({ hasText: /…$/ }).click();
      const review = page.getByTestId('cleanup-review');
      await expect(review.getByTestId('review-confirm')).toHaveText(/[1-9]/, { timeout: 15_000 });
      // Personal files are high risk: the review asks for an explicit acknowledgement.
      const ack = review.locator('label').filter({ has: page.locator('input[type=checkbox]') });
      if (await ack.count()) await ack.first().locator('input').check();
      await expect(review.getByTestId('review-confirm')).toBeEnabled();
      await shot(page, '09-cleanup-review');
      // Permanent deletion is for developer items only: personal files stay Trash-only.
      await page.keyboard.press('Escape');
      await bar
        .getByRole('button')
        .filter({ hasText: /^(Clear|مسح)$/ })
        .click();
      await page.goto('/#/explorer');
      const boxes = page.locator('table.data input[type=checkbox]:not([disabled])');
      await expect(boxes.first()).toBeVisible();
      for (let i = 0; i < 3; i++) if (!(await boxes.nth(i).isChecked())) await boxes.nth(i).check();
      await page.getByTestId('selection-bar').getByRole('button').filter({ hasText: /…$/ }).click();
      await review.locator('input[type=radio]').nth(1).check();
      const typed = review.getByTestId('permanent-confirm').getByRole('textbox');
      await expect(typed).toBeVisible({ timeout: 15_000 });
      await typed.fill('DELE');
      await shot(page, '10-permanent-deletion');
      await page.keyboard.press('Escape');
    });

    test('scan modes', async ({ page }) => {
      await page.goto('/#/scan');
      await page.getByTestId('scan-modes').locator('input[type=radio]').nth(1).check();
      await expect(page.getByTestId('media-locations')).toBeVisible();
      await shot(page, '11-scan-modes');
    });
  });
}
