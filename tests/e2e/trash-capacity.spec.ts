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
  ['ar', 'dark', 390],
  ['en', 'dark', 390],
  ['ar', 'light', 1440],
] as const) {
  test('Trash capacity ' + locale + ' ' + theme + ' ' + width, async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: d.base,
      storageState: d.storageState,
      viewport: { width, height: 920 },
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
      const future = card.getByTestId('capacity.future');
      await expect(future).not.toHaveText('—', { timeout: 30000 });
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await expect(card.getByTestId('capacity.now')).toContainText(/10|١٠/);
      await expect(future).toContainText(/13|١٣/);
      expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect((await card.boundingBox())!.width).toBeLessThanOrEqual(width);
      if (process.env.DSA_SHOTS)
        await card.screenshot({
          path: process.env.DSA_SHOTS + '/' + locale + '-' + theme + '.png',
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
