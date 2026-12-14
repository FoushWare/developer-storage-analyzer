import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * Full user journey on the synthetic demo home, recorded as video (#107):
 * Launch → Scan → Storage map → Media discovery → File preview → Selection → Cleanup
 * review → Results. The only real change is a permanent deletion of one synthetic
 * developer folder inside the temporary demo home. Run with SHOTS_PHASE=journey
 * (and SHOTS_THEME=light for the light theme).
 */
const OUT = path.resolve('scripts/ux-shots/.out/journey');
const theme = process.env.SHOTS_THEME === 'light' ? 'light' : 'dark';
test.use({
  colorScheme: theme,
  video: { mode: 'on', size: { width: 1440, height: 900 } },
});

for (const locale of ['en', 'ar'] as const) {
  test(`journey ${locale} ${theme}`, async ({ page }, info) => {
    await page.addInitScript(
      ({ l, th }: { l: string; th: string }) => {
        localStorage.setItem('dsa-locale', l);
        localStorage.setItem('dsa-theme', th);
        sessionStorage.removeItem('dsa-media-filters');
      },
      { l: String(locale), th: String(theme) },
    );
    let step = 0;
    const shot = async (name: string) => {
      await page.waitForTimeout(700);
      await fs.mkdir(OUT, { recursive: true });
      step++;
      await page.screenshot({
        path: path.join(OUT, `${String(step).padStart(2, '0')}-${name}-${locale}-${theme}.png`),
      });
    };
    const pause = (ms = 900) => page.waitForTimeout(ms);

    // Launch
    await page.goto('/#/overview');
    await expect(page.getByTestId('storage-figures')).toBeVisible();
    await shot('launch');
    // Scan (Full mode)
    await page.goto('/#/scan');
    await page.getByTestId('scan-modes').locator('input[type=radio]').nth(2).check();
    await pause();
    await page.getByTestId('start-scan').click();
    await expect(page.getByTestId('start-scan')).toBeVisible({ timeout: 120_000 });
    await shot('scan');
    // Storage map and category navigation
    await page.goto('/#/overview');
    const map = page.getByTestId('storage-map');
    await map.scrollIntoViewIfNeeded();
    await shot('storage-map');
    await map.getByTestId('map-list').getByRole('button').first().click();
    await shot('category');
    // Media discovery
    await page.goto('/#/media');
    await expect(page.getByTestId('media-card').first()).toBeVisible();
    await shot('media-grid');
    const kinds = page.getByTestId('media-kinds').getByRole('button');
    // Image preview
    await kinds.filter({ hasText: '▣' }).click();
    await page.locator('[role=search] select').nth(1).selectOption('jpg');
    await page.getByTestId('media-card').first().getByRole('button').first().click();
    await expect(page.getByTestId('media-details').locator('img')).toBeVisible();
    await shot('image-preview');
    await page.keyboard.press('Escape');
    await page.locator('[role=search] select').nth(1).selectOption('');
    // Video preview
    await kinds.filter({ hasText: '▶' }).click();
    await page.getByTestId('media-card').first().getByRole('button').first().click();
    const video = page.getByTestId('media-details').locator('video');
    await expect(video).toBeVisible();
    await video.evaluate((v: HTMLVideoElement) => v.play().catch(() => undefined));
    await pause(2500);
    await shot('video-preview');
    await page.keyboard.press('Escape');
    // Audio preview
    await kinds.filter({ hasText: '♪' }).click();
    await page.getByTestId('media-card').first().getByRole('button').first().click();
    await expect(page.getByTestId('media-details').locator('audio')).toBeVisible();
    await shot('audio-preview');
    await page.keyboard.press('Escape');
    // List view, sort and duplicates
    await kinds.first().click();
    await page.locator('[role=group] button').nth(1).click();
    await page.locator('[role=search] select').last().selectOption('newest');
    await shot('media-list');
    await page.locator('[role=group] button').nth(0).click();
    // Selection: one personal file, then the developer items on the Explorer
    await page.getByTestId('media-card').first().getByRole('checkbox').check();
    await shot('selection');
    await page
      .getByTestId('selection-bar')
      .getByRole('button')
      .filter({ hasText: /^(Clear|مسح)$/ })
      .click();
    // Only one synthetic project folder is cleaned: clear the recommended preselection first,
    // so no tool-managed cache (which would run its own native command) is ever included.
    await page.goto('/#/explorer');
    const bar = page.getByTestId('selection-bar');
    if (await bar.count())
      await bar
        .getByRole('button')
        .filter({ hasText: /^(Clear|مسح)$/ })
        .click();
    const boxes = page.locator('table.data input[type=checkbox]:not([disabled])');
    await expect(boxes.first()).toBeVisible();
    await page.getByRole('searchbox').first().fill('node_modules');
    await pause();
    const first = page.locator('table.data input[type=checkbox]:not([disabled])').first();
    if (!(await first.isChecked())) await first.check();
    await page.getByRole('searchbox').first().fill('');
    await page.reload();
    await expect(page.getByTestId('selection-bar')).toBeVisible();
    // Exactly one item, a project's node_modules inside the temporary demo home.
    await expect(page.getByTestId('selection-bar')).toContainText(/^(1 item|عنصر واحد)/);
    // Cleanup review → typed DELETE → result (synthetic fixture only)
    await page.goto('/#/cleanup');
    await page.getByTestId('open-review').click();
    const review = page.getByTestId('cleanup-review');
    await expect(review.getByTestId('review-confirm')).toBeEnabled({ timeout: 15_000 });
    await shot('review');
    await review
      .getByRole('button')
      .filter({ hasText: /Dry run|تشغيل تجريبي/ })
      .click();
    await expect(review.getByTestId('review-dry-run')).toBeVisible({ timeout: 30_000 });
    await shot('dry-run');
    await review.locator('input[type=radio]').nth(1).check();
    const typed = review.getByTestId('permanent-confirm').getByRole('textbox');
    await expect(typed).toBeVisible({ timeout: 15_000 });
    const ack = review.locator('label').filter({ has: page.locator('input[type=checkbox]') });
    if (await ack.count()) await ack.first().locator('input').check();
    await typed.pressSequentially('DELETE', { delay: 120 });
    await shot('typed-delete');
    await review.getByTestId('review-confirm').click();
    await expect(review).toBeHidden({ timeout: 60_000 });
    await shot('results');
    await pause(1500);
    const v = page.video();
    await page.close();
    if (v) {
      await fs.mkdir(OUT, { recursive: true });
      await v.saveAs(path.join(OUT, `journey-${locale}-${theme}.webm`));
    }
    info.annotations.push({ type: 'video', description: `journey-${locale}-${theme}.webm` });
  });
}
