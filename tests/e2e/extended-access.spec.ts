import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { write } from '../helpers/fixtures.ts';
import { startDashboard, type Dashboard } from './launch-helper.ts';

/**
 * Extended Storage Access (macOS): a compact switch in the coverage card, an optional setup
 * dialog, and a switch that shows "on" only after the read-only access check confirms it.
 * The test server runs on Linux, so the platform and the access check are simulated in the
 * browser; saving the setting goes to the real server.
 */
test.describe.configure({ mode: 'serial' });

let d: Dashboard;
test.beforeAll(async () => {
  d = await startDashboard([], async (fx) => {
    await write(path.join(fx.home, 'Movies', 'trip.mp4'), 2_000_000);
  });
});
test.afterAll(async () => d?.close());

type Access = 'granted' | 'partial' | 'denied';
/**
 * Closes a test page. Mocked routes may still be fetching when a test ends; closing the
 * context then disposed their responses and failed the test ("Response has been
 * disposed", the Scan page test that failed on master). Drop them first. (Fix from #132.)
 */
async function done(page: Page) {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.context().close();
}
async function open(browser: Browser, access: { value: Access }, url = '/'): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: d.base,
    storageState: d.storageState,
    viewport: { width: 1360, height: 900 },
  });
  const page = await ctx.newPage();
  await page.route('**/api/session', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), platform: 'darwin' } });
  });
  await page.route('**/api/scans/latest', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body?.inventory)
      body.inventory.unscannedCount = { ...body.inventory.unscannedCount, 'permission-denied': 7 };
    await route.fulfill({ response: res, json: body });
  });
  await page.route('**/api/access', async (route) => {
    const res = await route.fetch(); // the real (Linux) answer, for the "enabled" setting
    const real = await res.json();
    await route.fulfill({
      json: {
        ...real,
        supported: true,
        access: access.value,
        probes: [{ id: 'trash', status: access.value === 'granted' ? 'accessible' : 'denied' }],
        host: { name: 'Terminal', confidence: 'likely', alternatives: [] },
      },
    });
  });
  await page.goto(url);
  return page;
}

test('the Overview shows a compact status and a switch, never a permission panel', async ({
  browser,
}) => {
  const page = await open(browser, { value: 'denied' });
  const cov = page.getByTestId('storage-coverage');
  await expect(cov.getByTestId('coverage-access')).toBeVisible({ timeout: 30_000 });
  await expect(cov.getByTestId('coverage-limited')).toHaveText(/Limited access to some folders/);
  await expect(page.getByTestId('fda-guide')).toHaveCount(0);
  const sw = page.getByTestId('extended-access-switch');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('extended-access')).toHaveAttribute('data-state', 'off');
  // Coverage figures stay visible.
  for (const id of ['coverage-discovered', 'coverage-ratio', 'coverage-partial'])
    await expect(cov.getByTestId(id)).toBeVisible();
  // The details (unattributed storage, Trash, skipped folders) are on the Scan page.
  await expect(page.getByTestId('coverage-unresolved')).toHaveCount(0);
  await done(page);
});

test('turning it on opens an optional setup; on only after the access check confirms', async ({
  browser,
}) => {
  const access = { value: 'denied' as Access };
  const page = await open(browser, access);
  await page.getByTestId('extended-access-switch').click();
  const dlg = page.getByTestId('extended-access-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Optional');
  await expect(dlg).toContainText('never makes anything eligible for cleanup');
  await expect(dlg.getByTestId('xa-check')).toHaveAttribute('data-access', 'denied');
  // The step-by-step permission instructions stay folded away until asked for.
  await expect(dlg.getByTestId('xa-host')).toBeHidden();
  await dlg.getByTestId('xa-steps').locator('summary').click();
  await expect(dlg.getByTestId('xa-host')).toContainText('Terminal');
  // System Settings opens only from this explicit link; no "Turn on" while access is denied.
  await expect(dlg.getByTestId('xa-open-settings')).toHaveAttribute(
    'href',
    /^x-apple\.systempreferences:/,
  );
  await expect(dlg.getByTestId('xa-turn-on')).toHaveCount(0);
  const axe = await new AxeBuilder({ page })
    .include('[data-testid="extended-access-dialog"]')
    .analyze();
  expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual(
    [],
  );

  // Continue without access: nothing changes, scanning works as before.
  await dlg.getByTestId('xa-continue').click();
  await expect(dlg).toBeHidden();
  await expect(page.getByTestId('extended-access')).toHaveAttribute('data-state', 'off');

  // The user allowed it in System Settings: Recheck confirms it in one clear step...
  await page.getByTestId('extended-access-switch').click();
  access.value = 'granted';
  await dlg.getByTestId('xa-recheck').click();
  await expect(dlg.getByTestId('xa-body')).toHaveAttribute('data-step', 'verified');
  await expect(dlg.getByTestId('xa-check')).toHaveAttribute('data-access', 'granted');
  await expect(dlg.getByTestId('xa-open-settings')).toHaveCount(0);
  await dlg.getByTestId('xa-turn-on').click();
  // ...then says it is on, with a prominent Scan now and a Later.
  await expect(dlg.getByTestId('xa-body')).toHaveAttribute('data-step', 'success');
  await expect(dlg.getByTestId('xa-check')).toHaveText('Extended Storage Access is on');
  await expect(dlg.getByTestId('xa-rescan')).toBeVisible();
  await expect(dlg.getByTestId('xa-rescan')).toHaveClass(/btn-primary/);
  await dlg.getByTestId('xa-later').click();
  await expect(dlg).toBeHidden();
  await expect(page.getByTestId('extended-access')).toHaveAttribute('data-state', 'on');
  await expect(page.getByTestId('extended-access-switch')).toHaveAttribute('aria-checked', 'true');
  const saved = await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    const r = await fetch('/api/settings', { headers: { 'X-DSA-CSRF': csrfToken } });
    return (await r.json()).extendedStorageAccess;
  });
  expect(saved).toBe(true);
  await done(page);
});

test('access lost (partial or revoked) never shows as fully on; turning off explains macOS', async ({
  browser,
}) => {
  const access = { value: 'partial' as Access };
  const page = await open(browser, access);
  await expect(page.getByTestId('extended-access')).toHaveAttribute('data-state', 'partial', {
    timeout: 30_000,
  });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.close();
  access.value = 'denied';
  const p2 = await open(browser, access);
  await expect(p2.getByTestId('extended-access')).toHaveAttribute('data-state', 'pending', {
    timeout: 30_000,
  });
  await p2.getByTestId('extended-access-switch').click();
  const off = p2.getByTestId('extended-access-off-dialog');
  await expect(off).toContainText('does not remove the macOS permission');
  await off.getByTestId('xa-turn-off').click();
  await expect(p2.getByTestId('extended-access')).toHaveAttribute('data-state', 'off');
  const saved = await p2.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    const r = await fetch('/api/settings', { headers: { 'X-DSA-CSRF': csrfToken } });
    return (await r.json()).extendedStorageAccess;
  });
  expect(saved).toBe(false);
  await done(p2);
});

test('the Scan page keeps the detailed guidance', async ({ browser }) => {
  const page = await open(browser, { value: 'denied' }, '/#/scan');
  // The results say the scan is partial and why; the details are one click away.
  await expect(page.getByTestId('results-coverage')).toHaveAttribute('data-complete', 'false', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('results-coverage')).toContainText('7 locations could not be read');
  await page.getByTestId('results-coverage-details').click();
  await expect(page.getByTestId('coverage-permissions')).toBeVisible();
  await expect(page.getByTestId('fda-guide')).toBeVisible();
  await done(page);
});

test('deep scan figures agree: KPI, coverage card and storage map show one total', async ({
  browser,
}) => {
  const page = await open(browser, { value: 'denied' });
  const kpi = page.getByTestId('kpi-discovered').locator('.t-figure');
  await expect(kpi).toBeVisible({ timeout: 30_000 });
  const total = (await kpi.innerText()).trim();
  await expect(page.getByTestId('coverage-discovered')).toContainText(total);
  await expect(page.getByTestId('inventory-map')).toBeVisible();
  await expect(page.getByTestId('inventory-map-total')).toHaveText(total);
  // The cleanup view is explicit and separate.
  await page.getByRole('button', { name: 'Cleanup items' }).click();
  await expect(page.getByTestId('storage-map')).toBeVisible();
  await expect(page.getByTestId('inventory-map')).toHaveCount(0);
  await page.getByRole('button', { name: 'All storage' }).click();
  await done(page);
});
