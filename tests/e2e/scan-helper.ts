import { expect, type Page } from '@playwright/test';

/** Waits until no scan is running, so a scan started by one test never finishes inside the next. */
export async function waitScanIdle(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { csrfToken } = await (await fetch('/api/session')).json();
          const r = await fetch('/api/scans/active', { headers: { 'X-DSA-CSRF': csrfToken } });
          return (await r.json()).active;
        }),
      { timeout: 30_000 },
    )
    .toBeNull();
}

/**
 * Opens the Scan page in its Ready state (v0.5.1): after a scan the page shows its
 * results, and "New scan" leads back to the mode cards.
 */
export async function openScanReady(page: Page) {
  await page.goto('/#/scan');
  const ready = page.getByTestId('scan-ready');
  const results = page.getByTestId('scan-results');
  await expect(ready.or(results).first()).toBeVisible();
  const hasScan = await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    const r = await fetch('/api/scans/latest', { headers: { 'X-DSA-CSRF': csrfToken } });
    return r.ok;
  });
  if (hasScan) {
    await expect(results).toBeVisible();
    await page.getByTestId('scan-new').click();
  }
  await expect(ready).toBeVisible();
}

const MODE_NAME = {
  full: /^Smart Scan/,
  developer: /^Developer Scan/,
  media: /^Media Scan/,
  disk: /^Full Disk Scan/,
} as const;

export async function pickMode(page: Page, mode: keyof typeof MODE_NAME) {
  await page.getByRole('radio', { name: MODE_NAME[mode] }).check();
}

/** Opens the Advanced options of the Ready state. */
export async function openAdvanced(page: Page) {
  const adv = page.getByTestId('scan-advanced-options');
  if ((await adv.getAttribute('open')) === null) await adv.locator('summary').first().click();
  return adv;
}

/** Starts the scan chosen on the Ready state and waits for its results. */
export async function startAndFinish(page: Page) {
  await page.getByTestId('start-scan').click();
  await expect(page.getByTestId('scan-results')).toBeVisible({ timeout: 30_000 });
  await waitScanIdle(page);
}

/** Runs a scan of the given mode from the Scan page and waits for its results. */
export async function runScan(page: Page, mode?: keyof typeof MODE_NAME) {
  await openScanReady(page);
  if (mode) await pickMode(page, mode);
  await startAndFinish(page);
}

/** Opens the technical report under the results. */
export async function openReport(page: Page) {
  const report = page.getByTestId('scan-report');
  if (!(await report.isVisible().catch(() => false)))
    await page.getByTestId('scan-results-report').click();
  await expect(report).toBeVisible();
  return report;
}
