import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { runScan } from './scan-helper.ts';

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

test('a scan exists to audit', async ({ page }) => {
  // A Smart Scan, so the visual Explorer and the Trash scope have storage to show.
  await runScan(page, 'full');
});

/** v0.5.1 states that are not a page's first view: each is audited too. */
const STATES: Array<{ name: string; go: (page: Page) => Promise<void> }> = [
  {
    name: 'scan ready + advanced options',
    go: async (page) => {
      await page.goto('/#/scan');
      await page.getByTestId('scan-new').click();
      await page.getByTestId('scan-advanced-options').locator('summary').first().click();
    },
  },
  {
    name: 'scan technical report',
    go: async (page) => {
      await page.getByTestId('scan-back-results').click();
      await page.getByTestId('scan-results-report').click();
      await expect(page.getByTestId('scan-report')).toBeVisible();
    },
  },
  {
    name: 'explorer list + details',
    go: async (page) => {
      await page.goto('/#/explorer');
      await page.getByTestId('sb-scope-all').click();
      await page.getByTestId('sb-view-list').click();
      await page.getByTestId('sb-row').first().locator('button').first().click(); // into a category
      await page.getByTestId('sb-row-details').first().click();
      await expect(page.getByTestId('sb-details')).toBeVisible();
    },
  },
  {
    name: 'explorer trash',
    go: async (page) => {
      await page.keyboard.press('Escape'); // close the details drawer
      await expect(page.getByTestId('sb-details')).toBeHidden();
      await page.getByTestId('sb-scope-trash').click();
      await expect(page.getByTestId('storage-browser')).toBeVisible();
    },
  },
  {
    name: 'explorer potential savings breakdown',
    go: async (page) => {
      await page.goto('/#/overview');
      await page.getByTestId('kpi-reclaimable').click();
      await expect(page.getByTestId('savings-breakdown')).toBeVisible();
      // One category open: its items with selection, details and Reveal.
      await page.getByTestId('savings-category-toggle').first().click();
      await expect(page.getByTestId('savings-category-items')).toBeVisible();
    },
  },
];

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
      for (const st of STATES) {
        await st.go(page);
        await page.waitForTimeout(300);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        for (const v of violations)
          report.push(
            `${st.name}: [${v.impact}] ${v.id} ×${v.nodes.length} — ${v.nodes
              .slice(0, 3)
              .map((n) => n.target.join(' '))
              .join(' | ')}`,
          );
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
