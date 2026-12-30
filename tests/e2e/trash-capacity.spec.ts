import { test, expect } from '@playwright/test';
import { startDashboard, type Dashboard } from './launch-helper.ts';
import { waitScanIdle } from './scan-helper.ts';

let d: Dashboard;
test.beforeAll(async () => {
  d = await startDashboard();
});
test.afterAll(async () => d?.close());
for (const [locale, theme, width] of [
  ['en', 'light', 1440],
  ['ar', 'light', 320],
  ['ar', 'dark', 390],
  ['en', 'dark', 390],
  ['ar', 'light', 1440],
] as const) {
  test('Trash capacity ' + locale + ' ' + theme + ' ' + width, async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: d.base,
      storageState: d.storageState,
      viewport: { width, height: 920 },
      reducedMotion: width === 1440 && locale === 'en' ? 'no-preference' : 'reduce',
    });
    try {
      await ctx.addInitScript(
        ([l, t]) => {
          localStorage.setItem('dsa-locale', l!);
          localStorage.setItem('dsa-theme', t!);
        },
        [locale, theme],
      );
      const page = await ctx.newPage();
      let launches = 0;
      let status = 'measured';
      let free = 10e9;
      await page.route('**/api/after-cleanup', async (route) => {
        launches++;
        await route.fulfill({ json: { opened: false } });
      });
      await page.route('**/api/trash-snapshot', async (route) => {
        const size = free === 10e9 ? 3e9 : 0;
        await route.fulfill({
          json: {
            disk: { totalBytes: 100e9, freeBytes: free, usedBytes: 100e9 - free, mount: '/' },
            trash: { status, size: status === 'measured' ? size : null, reclaimable: size },
          },
        });
      });
      await page.goto('/#/overview');
      await waitScanIdle(page);
      const card = page.getByTestId('trash-card');
      const step = card.getByTestId('guide-1');
      if (width === 1440 && locale === 'en') {
        await expect(step).toContainText('Review before you act', { timeout: 15000 });
        if (process.env.DSA_SHOTS)
          await card.screenshot({ path: process.env.DSA_SHOTS + '/orbit.png' });
        await expect(step).toHaveAttribute('aria-expanded', 'true', { timeout: 15000 });
        expect(launches).toBe(0);
        await expect(card.getByRole('button', { name: 'Preview Trash' })).toBeVisible();
      } else {
        await expect(step.locator('svg[viewBox="0 0 64 32"]')).toHaveCount(0);
        await step.click();
      }
      const future = card.getByTestId('capacity.future');
      await expect(future).not.toHaveText('—', { timeout: 30000 });
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await expect(card.getByTestId('capacity.now')).toContainText(/10|١٠/);
      await expect(future).toContainText(/13|١٣/);
      expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect((await card.boundingBox())!.width).toBeLessThanOrEqual(width);
      if (process.env.DSA_SHOTS)
        await card.screenshot({
          path: process.env.DSA_SHOTS + '/' + locale + '-' + theme + width + '.png',
        });
      const open = card.getByRole('button', { name: /Open Trash to empty|افتح السلة/ });
      await open.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect(launches).toBe(0);
      await open.click();
      await dialog.getByRole('button', { name: /^Open Trash$|^فتح السلة$/ }).click();
      await expect(card.getByRole('alert')).toBeVisible();
      expect(launches).toBe(1);
      const refresh = card.getByRole('button', { name: /Refresh free|تحديث المساحة/ });
      status = 'partial';
      await refresh.click();
      await expect(future).toHaveText('—');
      status = 'measured';
      free = 13e9;
      await refresh.click();
      await expect(card.getByTestId('capacity.now')).toContainText(/13|١٣/);
      await expect(future).toContainText(/13|١٣/);
    } finally {
      await ctx.close();
    }
  });
}
test('default access avoids measuring protected Trash and unsupported hosts hide Finder', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ baseURL: d.base, storageState: d.storageState });
  try {
    const page = await ctx.newPage();
    await page.route('**/api/session', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), platform: 'linux' } });
    });
    const snapshot = page.waitForResponse((r) => r.url().endsWith('/api/trash-snapshot'));
    await page.goto('/#/overview');
    expect((await (await snapshot).json()).trash.status).toBe('unavailable');
    const card = page.getByTestId('trash-card');
    await expect(card.getByTestId('capacity.future')).toHaveText('—');
    await expect(card.getByRole('button', { name: /Open Trash/ })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test('manual review pauses flight, measured changes reopen Trash, later persists', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ baseURL: d.base, storageState: d.storageState });
  try {
    const page = await ctx.newPage();
    let size = 3e9;
    let opened = 0;
    await page.route('**/api/trash-snapshot', (route) =>
      route.fulfill({
        json: {
          disk: { totalBytes: 100e9, freeBytes: 10e9, usedBytes: 90e9, mount: '/' },
          trash: { status: 'measured', size, reclaimable: size },
        },
      }),
    );
    await page.route('**/api/after-cleanup', (route) => {
      opened++;
      return route.fulfill({ json: { opened: true } });
    });
    await page.goto('/#/overview');
    await waitScanIdle(page);
    const step = page.getByTestId('guide-1');
    const plane = step.locator('svg[viewBox="0 0 64 32"]').locator('..');
    await expect(plane).toHaveAttribute('style', /rotate/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(plane).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(plane).toHaveAttribute('style', /rotate/);
    await step.focus();
    await page.keyboard.press('Enter');
    const preview = page.getByRole('button', { name: 'Preview Trash' });
    await preview.click();
    await expect.poll(() => opened).toBe(1);
    await page.getByRole('button', { name: /Open Trash to empty/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const angle = await plane.getAttribute('style');
    await page.waitForTimeout(350);
    expect(await plane.getAttribute('style')).toBe(angle);
    await page.keyboard.press('Escape');
    expect(opened).toBe(1);
    size = 0;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(step).toContainText('Trash is empty');
    await expect(plane).toHaveCount(0);
    size = 2e9;
    await page.getByRole('button', { name: /Refresh free/ }).click();
    await expect(step).toContainText('2.0 GB');
    await expect(page.getByTestId('capacity.now')).toContainText('10.0 GB');
    await expect(page.getByTestId('capacity.future')).toContainText('12.0 GB');
    await expect(step).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Hide hints' }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Enable hints' })).toBeVisible();
    await expect(plane).toHaveCount(0);
    await page.getByTestId('guide-2').click();
    await expect(page).toHaveURL(/explorer/);
  } finally {
    await ctx.close();
  }
});
