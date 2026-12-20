import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { LIVE } from './live-fixture.ts';

/**
 * README screenshots of the final dashboard on the synthetic demo home (privacy mode on, fixed
 * demo disk, generated media and app icons; nothing from a real machine):
 *   pnpm build && SHOTS_PHASE=readme pnpm exec playwright test -c scripts/ux-shots/playwright.config.ts --trace off
 *   python3 scripts/readme-shots/encode.py scripts/ux-shots/.out/readme docs/images/readme
 */
const OUT = path.resolve('scripts/ux-shots/.out/readme');

async function prepare(page: Page, locale: 'en' | 'ar', theme: 'dark' | 'light') {
  await page.addInitScript(
    ({ l, th }: { l: string; th: string }) => {
      localStorage.setItem('dsa-locale', l);
      localStorage.setItem('dsa-theme', th);
      sessionStorage.removeItem('dsa-media-filters');
    },
    { l: locale, th: theme },
  );
}
/**
 * The dashboard as it looks on a Mac: the demo server runs on Linux, so the platform and the
 * read-only access check (Extended Storage Access off, protected folders not read) are
 * simulated in the browser. The scan results themselves are the real synthetic ones.
 */
async function asMac(page: Page) {
  await page.route('**/api/session', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), platform: 'darwin' } });
  });
  await page.route('**/api/access', async (route) => {
    const res = await route.fetch();
    const real = await res.json();
    await route.fulfill({
      json: {
        ...real,
        supported: true,
        access: 'denied',
        probes: [{ id: 'trash', status: 'denied' }],
        host: { name: 'Terminal', confidence: 'likely', alternatives: [] },
      },
    });
  });
}
async function shot(page: Page, name: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(900);
  await fs.mkdir(OUT, { recursive: true });
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}
/** Scrolls the content pane so an element sits near the top of the window. */
async function scrollTo(page: Page, testId: string) {
  await page.getByTestId(testId).evaluate((el) => {
    const pane = document.querySelector('.content-scroll')!;
    pane.scrollTop += el.getBoundingClientRect().top - 72;
  });
}

test('english, dark', async ({ page }) => {
  await prepare(page, 'en', 'dark');
  await asMac(page);
  await page.goto('/#/overview');
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-state', 'completed');
  await expect(page.getByTestId('extended-access')).toBeVisible();
  await page.mouse.move(2, 2);
  await shot(page, 'overview-en');
  await page.getByTestId('extended-access-switch').click();
  await expect(page.getByTestId('extended-access-dialog')).toBeVisible();
  await shot(page, 'extended-access-en');
  await page.getByTestId('xa-continue').click();
  await page.locator('[data-testid="inventory-map-list"] button').nth(2).click();
  await page.mouse.move(2, 2);
  await shot(page, 'storage-map-en');
  await page.goto('/#/overview');
  await scrollTo(page, 'media-overview');
  await shot(page, 'media-breakdown-en');
  await scrollTo(page, 'opportunities');
  await shot(page, 'opportunities-en');

  // Scan page: the results of the last scan, then the four scan modes.
  await page.goto('/#/scan');
  await expect(page.getByTestId('scan-results')).toBeVisible();
  await shot(page, 'scan-results-en');
  await page.getByTestId('scan-new').click();
  await expect(page.getByTestId('scan-ready')).toBeVisible();
  await shot(page, 'scan-modes-en');
  // A running scan (simulated events, synthetic numbers): the focused progress view.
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
  await page.mouse.move(2, 2);
  await shot(page, 'scan-progress-en');
  await page.unroute('**/api/events**');
  await page.unroute('**/api/scans/active');
  await page.reload();

  // Explorer: the proportional map of all storage, then Potential savings broken down.
  await page.goto('/#/explorer');
  await page.getByTestId('sb-scope-all').click();
  await expect(page.getByTestId('sb-tile').first()).toBeVisible();
  await shot(page, 'explorer-en');
  await page.goto('/#/overview');
  await page.getByTestId('kpi-reclaimable').click();
  await expect(page.getByTestId('savings-breakdown')).toBeVisible();
  await shot(page, 'potential-savings-en');
  const cat = page.getByTestId('savings-category').first();
  await cat.getByTestId('savings-category-toggle').click();
  await cat.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 0));
  await scrollTo(page, 'savings-categories');
  await page.mouse.move(2, 2);
  await shot(page, 'savings-category-en');
  await page.goto('/#/projects');
  await shot(page, 'projects-en');

  await page.goto('/#/media');
  await expect(page.getByTestId('media-card').first()).toBeVisible();
  await shot(page, 'media-gallery-en');
  await page
    .getByTestId('media-card')
    .filter({ hasText: /\.(jpg|png|heic)/i })
    .first()
    .getByRole('button')
    .first()
    .click();
  await shot(page, 'media-preview-en');
  await page.keyboard.press('Escape');

  await page.goto('/#/applications');
  await shot(page, 'applications-en');
  await page.goto('/#/duplicates');
  await shot(page, 'duplicates-en');

  await page.goto('/#/cleanup');
  await shot(page, 'cleanup-en');
  await page.getByTestId('open-review').click();
  const review = page.getByTestId('cleanup-review');
  await expect(review).toBeVisible();
  await shot(page, 'cleanup-review-en');
  await page.keyboard.press('Escape');

  await page.goto('/#/history');
  await shot(page, 'history-en');
  // The fixture keeps automatic scans off so screenshots stay still; show the shipped default
  // (on) by adjusting only the settings this page reads, without saving anything.
  await page.route('**/api/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, autoScanOnLaunch: true } });
  });
  await page.goto('/#/settings');
  await page.reload();
  await page.getByRole('checkbox', { name: /Scan automatically on launch/ }).waitFor();
  await shot(page, 'settings-en');
});

test('english, light', async ({ page }) => {
  await prepare(page, 'en', 'light');
  await asMac(page);
  await page.goto('/#/overview');
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-state', 'completed');
  await shot(page, 'overview-light-en');
});

test('arabic, dark', async ({ page }) => {
  await prepare(page, 'ar', 'dark');
  await asMac(page);
  await page.goto('/#/overview');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.mouse.move(2, 2);
  await shot(page, 'overview-ar');
  await page.goto('/#/media');
  await expect(page.getByTestId('media-card').first()).toBeVisible();
  await shot(page, 'media-ar');
  await page.goto('/#/overview');
  await page.getByTestId('kpi-reclaimable').click();
  await expect(page.getByTestId('savings-breakdown')).toBeVisible();
  await page.mouse.move(2, 2);
  await shot(page, 'potential-savings-ar');
});

test('arabic, light', async ({ page }) => {
  await prepare(page, 'ar', 'light');
  await asMac(page);
  await page.goto('/#/explorer');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByTestId('sb-scope-all').click();
  await expect(page.getByTestId('sb-tile').first()).toBeVisible();
  await shot(page, 'explorer-light-ar');
  await page.goto('/#/overview');
  await expect(page.getByTestId('extended-access')).toBeVisible();
  await page.mouse.move(2, 2);
  await shot(page, 'overview-light-ar');
});
