import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * (Runs after the other suites: they expect an empty first launch.)
 * Automated accessibility audit (axe-core, WCAG 2.1 A/AA rules) of every dashboard page in
 * English and Arabic, dark and light. Runs against the synthetic fixture dashboard only.
 * Serious and critical findings fail the test; the rest are attached to the report.
 */
const PAGES = [
  'overview',
  'scan',
  'explorer',
  'projects',
  'media',
  'applications',
  'duplicates',
  'cleanup',
  'history',
  'settings',
] as const;

test.describe.configure({ mode: 'serial' });

async function waitScanIdle(page: Page) {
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

test('a scan exists to audit', async ({ page }) => {
  await page.goto('/#/scan');
  await waitScanIdle(page);
  await page.getByTestId('start-scan').click();
  await expect(page.getByText(/Last scan completed/)).toBeVisible({ timeout: 30_000 });
  await waitScanIdle(page);
});

for (const locale of ['en', 'ar'] as const) {
  for (const theme of ['dark', 'light'] as const) {
    test(`every page passes axe in ${locale} / ${theme}`, async ({ page }) => {
      await page.addInitScript(
        ({ l, th }) => {
          localStorage.setItem('dsa-locale', l);
          localStorage.setItem('dsa-theme', th);
        },
        { l: locale, th: theme },
      );
      const report: string[] = [];
      for (const p of PAGES) {
        await page.goto(`/#/${p}`);
        await expect(page.locator('#main h1')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
        await page.waitForTimeout(300); // charts and lazy panels settle
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        for (const v of violations) {
          const line = `${p}: [${v.impact}] ${v.id} ×${v.nodes.length} — ${v.nodes
            .slice(0, 3)
            .map((n) => n.target.join(' '))
            .join(' | ')}`;
          report.push(line);
        }
      }
      await test.info().attach(`axe-${locale}-${theme}.txt`, {
        body: report.join('\n') || 'no findings',
        contentType: 'text/plain',
      });
      const blocking = report.filter((l) => /\[(serious|critical)\]/.test(l));
      expect(blocking, blocking.join('\n')).toEqual([]);
    });
  }
}
