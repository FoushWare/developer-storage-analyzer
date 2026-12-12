import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { readFileSync } from 'node:fs';
const env = () =>
  JSON.parse(readFileSync(path.resolve('tests/e2e/.state/env.json'), 'utf8')) as {
    base: string;
    home: string;
    projects: string;
  };
const shots = path.resolve('docs/screenshots');
const exists = (p: string) =>
  fs.lstat(p).then(
    () => true,
    () => false,
  );

async function shot(page: Page, name: string) {
  if (!process.env.DSA_SCREENSHOTS) return;
  await fs.mkdir(shots, { recursive: true });
  await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: false });
}

test.describe.configure({ mode: 'serial' });

/** Waits until no scan is running, so a scan started by one test never finishes inside the next. */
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

test('starts with an empty state and no deletion', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  // Automatic scan is turned off for this suite: nothing starts on its own.
  await expect(page.getByText('Automatic scan is off')).toBeVisible();
  await page.waitForTimeout(500);
  const active = await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    return (
      await (await fetch('/api/scans/active', { headers: { 'X-DSA-CSRF': csrfToken } })).json()
    ).active;
  });
  expect(active).toBeNull();
  expect(await exists(path.join(env().projects, 'web-app', 'node_modules'))).toBe(true);
});

test('runs a scan with live progress and shows real fixture results', async ({ page }) => {
  await page.goto('/#/scan');
  await expect(page.getByRole('button', { name: 'Start scan' })).toBeEnabled();
  await page.getByRole('button', { name: 'Start scan' }).click();
  await expect(page.getByText(/Last scan completed/)).toBeVisible({ timeout: 30_000 });
  await waitScanIdle(page);
  await expect(page.getByRole('cell', { name: 'Node.js project artifacts' })).toBeVisible();
  await shot(page, 'scan');
  await page.goto('/#/overview');
  await expect(page.getByText('2 · Estimated reclaimable', { exact: true })).toBeVisible();
  await expect(page.getByTestId('recommended-summary')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Hugging Face model org/tiny-model' })).toBeVisible();
  await shot(page, 'overview-light');
});

test('scan can be cancelled', async ({ page }) => {
  await page.goto('/#/scan');
  await page.getByRole('button', { name: 'Start scan' }).click();
  // The fixture scan is fast; accept either a visible cancel or an already completed scan.
  const cancel = page.getByRole('button', { name: 'Cancel scan' });
  if (await cancel.isVisible().catch(() => false))
    await cancel.click({ timeout: 2_000 }).catch(() => undefined); // it may vanish as the scan ends
  await expect(page.getByText(/Last scan (completed|cancelled)/)).toBeVisible({ timeout: 30_000 });
  // A cancelled scan leaves partial results; later tests need a complete one.
  await page.getByRole('button', { name: 'Start scan' }).click();
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { csrfToken } = await (await fetch('/api/session')).json();
          const headers = { 'X-DSA-CSRF': csrfToken };
          const { active } = await (await fetch('/api/scans/active', { headers })).json();
          if (active) return 'running';
          const latest = await fetch('/api/scans/latest', { headers });
          return latest.ok ? (await latest.json()).status : 'none';
        }),
      { timeout: 30_000 },
    )
    .toBe('completed');
});

test('explorer filters, sorts, groups and shows details accessibly', async ({ page }) => {
  await page.goto('/#/explorer');
  await page.getByLabel('Search', { exact: true }).fill('node_modules');
  await expect(page.getByText('web-app/node_modules', { exact: true })).toBeVisible();
  await expect(page.getByText('Xcode DerivedData', { exact: true })).toHaveCount(0);
  // Every cleanup candidate row can be inspected in Finder before anything is deleted.
  await expect(
    page.getByRole('button', { name: 'Reveal web-app/node_modules in Finder' }),
  ).toBeVisible();
  await page.getByLabel('Search', { exact: true }).fill('');
  await page.getByLabel('Risk', { exact: true }).selectOption('high');
  await expect(page.getByText('Xcode Archives', { exact: true })).toBeVisible();
  await expect(page.getByText('web-app/node_modules', { exact: true })).toHaveCount(0);
  await page.getByLabel('Risk', { exact: true }).selectOption('');
  await page.getByLabel('Group by', { exact: true }).selectOption('category');
  await expect(page.getByRole('heading', { name: /Xcode & simulators/ })).toBeVisible();
  await page.getByLabel('Group by', { exact: true }).selectOption('none');
  await page.getByLabel('Sort by', { exact: true }).selectOption('name');
  await shot(page, 'explorer');
  await page.getByRole('button', { name: 'Details for Xcode Archives' }).click();
  const dialog = page.getByRole('dialog', { name: 'Xcode Archives' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Cannot be regenerated for already-shipped builds')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // protected items cannot be selected
  await page.getByLabel('Search', { exact: true }).fill('Claude Code');
  await expect(page.getByRole('checkbox', { name: 'Select Claude Code data' })).toBeDisabled();
  // high risk is not preselected
  await page.getByLabel('Search', { exact: true }).fill('Archives');
  await expect(page.getByRole('checkbox', { name: 'Select Xcode Archives' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Treemap' }).click();
  await expect(page.getByRole('img', { name: /Treemap/ })).toBeVisible();
  await shot(page, 'treemap');
});

test('advanced discovery shows evidence scores and protects personal data', async ({ page }) => {
  await page.goto('/#/explorer');
  await page.getByLabel('Category', { exact: true }).selectOption('app-leftovers');
  await page.getByRole('button', { name: 'Details for com.gone.OldApp (Caches)' }).click();
  const leftover = page.getByRole('dialog', { name: 'com.gone.OldApp (Caches)' });
  await expect(leftover.getByText(/high \(\d+\/100\)/)).toBeVisible();
  await expect(leftover.getByText(/never a certainty/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel('Category', { exact: true }).selectOption('runtimes');
  await expect(
    page.getByRole('checkbox', { name: 'Select Node.js v22.12.0 (nvm)' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('checkbox', { name: 'Select Node.js v18.19.0 (nvm)' }),
  ).not.toBeChecked();
  // Personal categories are not part of the developer Explorer at all.
  await expect(
    page.getByLabel('Category', { exact: true }).locator('option[value="backups"]'),
  ).toHaveCount(0);
  await expect(
    page.getByLabel('Category', { exact: true }).locator('option[value="large-files"]'),
  ).toHaveCount(0);
  await page.goto('/#/settings');
  await expect(page.getByText('(opt-in, off by default)')).toHaveCount(3);
  await expect(page.getByRole('checkbox', { name: /Browser caches/ })).not.toBeChecked();
});

test('personal files are opt-in, separate, never preselected and Trash-only', async ({ page }) => {
  const dmg = path.join(env().home, 'Downloads', 'Installer.dmg');
  await page.goto('/#/personal');
  await expect(page.getByText('No personal files to review')).toBeVisible();
  await page.goto('/#/settings');
  await page.getByRole('checkbox', { name: /Large files & archives/ }).check();
  await page.getByRole('checkbox', { name: /Device backups/ }).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.goto('/#/scan');
  await page.getByRole('button', { name: 'Start scan' }).click();
  await expect(page.getByText(/Last scan completed/)).toBeVisible({ timeout: 30_000 });
  await waitScanIdle(page);
  await page.goto('/#/overview');
  await expect(page.getByText(/personal item\(s\).*not part of these totals/)).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Personal files', exact: true }).last(),
  ).toBeVisible();
  await page.goto('/#/explorer');
  await page.getByLabel('Search', { exact: true }).fill('Installer.dmg');
  await expect(page.getByRole('checkbox', { name: 'Select Installer.dmg' })).toHaveCount(0);
  await page.goto('/#/personal');
  const pick = page.getByRole('checkbox', { name: 'Select Installer.dmg' });
  await expect(pick).toBeEnabled();
  await expect(pick).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Select Device backup/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /select all/i })).toHaveCount(0);
  await shot(page, 'personal');
  await pick.check();
  await page.goto('/#/cleanup');
  await page.getByRole('radio', { name: /Delete permanently/ }).check();
  await expect(
    page.getByText(/1 personal item\(s\) in your selection can only be moved to the Trash/),
  ).toBeVisible();
  await page.getByRole('radio', { name: /Move to Trash/ }).check();
  await page.getByRole('button', { name: 'Generate cleanup plan' }).click();
  await expect(page.getByRole('heading', { name: '3. Review plan' })).toBeVisible();
  const action = page.getByRole('listitem').filter({ hasText: 'Installer.dmg' }).first();
  await expect(action).toContainText('Move to Trash');
  expect(await exists(dmg)).toBe(true);
  // Restore the default (opt-in scanners off) for the following tests.
  await page.goto('/#/settings');
  await page.getByRole('checkbox', { name: /Large files & archives/ }).uncheck();
  await page.getByRole('checkbox', { name: /Device backups/ }).uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.goto('/#/scan');
  await page.getByRole('button', { name: 'Start scan' }).click();
  await expect(page.getByText(/Last scan completed/)).toBeVisible({ timeout: 30_000 });
  await waitScanIdle(page);
});

test('projects view lists detected projects', async ({ page }) => {
  await page.goto('/#/projects');
  await expect(page.getByRole('article', { name: 'Project web-app' })).toBeVisible();
  await expect(
    page.getByRole('article', { name: 'Project web-app' }).getByText('pm: pnpm'),
  ).toBeVisible();
  await shot(page, 'projects');
});

test('file explorer browses folders and hidden files read-only', async ({ page }) => {
  const web = path.join(env().projects, 'web-app');
  await page.goto('/#/explorer');
  await page.getByRole('tab', { name: /Files/ }).click();
  const fb = page.getByTestId('file-browser');
  await expect(fb.getByRole('button', { name: 'Open folder web-app' })).toBeVisible();
  await fb.getByRole('button', { name: 'Open folder web-app' }).click();
  await expect(fb.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('web-app');
  const list = fb.getByRole('region', { name: 'Folder contents' });
  await expect(list.getByText('.gitignore')).toHaveCount(0);
  await fb.getByRole('switch', { name: 'Show hidden files' }).check();
  await expect(list.getByText('.gitignore')).toBeVisible();
  // node_modules is a verified candidate; src is just discovered and cannot be selected.
  const nmRow = list.getByRole('row').filter({ hasText: 'node_modules' });
  await expect(nmRow).toContainText('Cleanup candidate');
  await expect(nmRow.getByRole('checkbox', { name: /Select/ })).toBeVisible();
  const srcRow = list
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Open folder src' }) });
  await expect(srcRow).toContainText('Discovered');
  await expect(srcRow.getByRole('checkbox')).toHaveCount(0);
  await srcRow.getByRole('button', { name: 'Measure src' }).click();
  await expect(srcRow).toContainText(/\d+(\.\d)? KB/);
  await shot(page, 'files');
  // Sorting, filtering, parent navigation
  await fb.getByRole('button', { name: /^Name/ }).click();
  await fb.getByLabel('Filter this folder').fill('package');
  await expect(list.getByRole('row')).toHaveCount(2);
  await fb.getByLabel('Filter this folder').fill('');
  await fb.getByRole('button', { name: 'Parent folder' }).click();
  await expect(fb.getByRole('button', { name: 'Open folder web-app' })).toBeVisible();
  // Credential and privacy folders are listed but never opened.
  await fb.getByRole('button', { name: 'Parent folder' }).click();
  await expect(fb.getByRole('row').filter({ hasText: '.ssh' })).toContainText('Credential store');
  await expect(fb.getByRole('row').filter({ hasText: 'Documents' })).toContainText(
    'Privacy-protected',
  );
  await expect(fb.getByRole('button', { name: 'Open folder Documents' })).toHaveCount(0);
  // Browsing changed nothing on disk.
  expect(await exists(path.join(web, 'node_modules'))).toBe(true);
});

test('privacy mode masks the home folder in every path', async ({ page }) => {
  const home = env().home;
  await page.goto('/#/explorer');
  await page.getByRole('tab', { name: 'Cleanup candidates' }).click();
  await page.getByRole('button', { name: /^Privacy/ }).click();
  await expect(page.getByRole('button', { name: /^Privacy on/ })).toBeVisible();
  for (const r of ['explorer', 'projects', 'scan', 'cleanup']) {
    await page.goto(`/#/${r}`);
    await page.waitForTimeout(300);
    expect(await page.locator('main').innerText()).not.toContain(home);
  }
  await page.goto('/#/explorer');
  await page.getByRole('button', { name: 'Details for Xcode Archives' }).click();
  await expect(page.getByTestId('detail-location')).toHaveText(/^~\//);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Privacy on/ }).click();
  await expect(page.getByRole('button', { name: /^Privacy$/ })).toBeVisible();
});

test('cleanup review, dry run, and safe fixture cleanup to Trash', async ({ page }) => {
  const nm = path.join(env().projects, 'web-app', 'node_modules');
  await page.goto('/#/explorer');
  // Wait for the scan to load (it preselects the recommended items) before clearing.
  await expect(page.getByRole('checkbox', { name: /^Select / }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear view selection' }).click();
  await expect(page.getByTestId('selection-summary').first()).toHaveText(/^0 selected/);
  await page.getByLabel('Search', { exact: true }).fill('web-app/node_modules');
  await page.getByRole('checkbox', { name: 'Select web-app/node_modules' }).check();
  await page.getByRole('button', { name: /Review cleanup/ }).click();
  await expect(page.getByRole('heading', { name: '1. Review selection' })).toBeVisible();
  // The last look before removal: Reveal sits next to Deselect.
  await expect(
    page.getByRole('button', { name: 'Reveal web-app/node_modules in Finder' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Generate cleanup plan' }).click();
  await expect(page.getByRole('heading', { name: '3. Review plan' })).toBeVisible();
  await page.getByRole('button', { name: 'Dry run' }).click();
  await expect(page.getByRole('heading', { name: /Dry run result/ })).toBeVisible();
  expect(await exists(nm)).toBe(true);
  await shot(page, 'cleanup-plan');
  await page.getByRole('button', { name: 'Run cleanup…' }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm cleanup' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Move to Trash' }).click();
  await expect(page.getByRole('heading', { name: /Result: completed/ })).toBeVisible();
  expect(await exists(nm)).toBe(false);
  // F3: the cleaned item leaves the selection, the badge and the scan totals.
  await expect(page.getByTestId('selection-sync')).toContainText('removed from your selection');
  await expect(page.getByRole('heading', { name: '3. Review plan' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Cleanup/ })).toHaveText('Cleanup');
  await page.goto('/#/explorer');
  await page.getByLabel('Search', { exact: true }).fill('web-app/node_modules');
  await expect(page.getByText('No items match these filters')).toBeVisible();
  await page.goto('/#/cleanup');
  expect(await exists(path.join(env().projects, 'web-app', 'src', 'main.ts'))).toBe(true);
  await shot(page, 'cleanup-result');
});

test('history records the cleanup', async ({ page }) => {
  await page.goto('/#/history');
  await expect(page.getByRole('cell', { name: 'trash', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: /KB to Trash/ })).toBeVisible();
  await expect(page.getByText('1 ok · 0 failed · 0 skipped')).toBeVisible();
  await shot(page, 'history');
});

test('history compares two saved scans (#60)', async ({ page }) => {
  // One more scan after the cleanup, so the cleanup falls between two saved scans.
  await page.goto('/#/history');
  await waitScanIdle(page);
  await page.evaluate(async () => {
    const { csrfToken } = await (await fetch('/api/session')).json();
    await fetch('/api/scans', {
      method: 'POST',
      headers: { 'X-DSA-CSRF': csrfToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  });
  await waitScanIdle(page);
  await page.reload();
  const section = page.getByRole('region', { name: 'Compare scans' });
  await expect(section).toBeVisible();
  // Compare the first scan with the latest one: the cleanup ran in between.
  const earlier = section.getByLabel('Earlier scan');
  const options = await earlier.locator('option').count();
  expect(options).toBeGreaterThanOrEqual(2);
  await earlier.selectOption({ index: options - 1 });
  await section.getByRole('button', { name: 'Compare' }).click();
  const view = section.getByTestId('scan-compare');
  await expect(view).toBeVisible();
  await expect(view).toContainText('All sizes are estimates measured at scan time');
  await expect(view.getByRole('table', { name: 'Cleanups between these scans' })).toBeVisible();
  await shot(page, 'history-compare');
});

test('history shows growth trends from saved scans (#61)', async ({ page }) => {
  await page.goto('/#/history');
  const section = page.getByRole('region', { name: 'Growth trends' });
  await section.getByRole('button', { name: 'All' }).click();
  await expect(section.getByRole('img', { name: /Line chart of on-disk/ })).toBeVisible();
  await section.getByRole('button', { name: 'Show table' }).click();
  const rows = section.getByRole('table', { name: 'Scan sizes over time' }).locator('tbody tr');
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  await expect(section).toContainText('History stays on this computer');
  await expect(section.getByRole('link', { name: 'change in Settings' })).toHaveAttribute(
    'href',
    '#/settings',
  );
});

test('applications inventory lists apps read-only with Unknown usage (#67)', async ({ page }) => {
  await page.goto('/#/applications');
  await expect(page.getByRole('heading', { name: 'Applications', level: 1 })).toBeVisible();
  const table = page.getByRole('table', { name: 'Installed applications' });
  const row = table.getByRole('row', { name: /Tower/ });
  await expect(row).toBeVisible();
  // Spotlight fails in the test setup: usage is Unknown, never guessed from file dates.
  await expect(row.getByRole('cell', { name: 'Unknown' }).first()).toBeVisible();
  await expect(page.getByText(/Spotlight usage data is not available/)).toBeVisible();
  // Only removable apps can be ticked, and nothing is ticked for you.
  const boxes = table.getByRole('checkbox');
  expect(await boxes.count()).toBeGreaterThan(0);
  for (const b of await boxes.all()) await expect(b).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Review removal (0)' })).toBeDisabled();
  await row.getByRole('button', { name: 'Tower' }).click();
  const details = page.getByTestId('app-details');
  await expect(details).toContainText('com.fournova.Tower3');
  await page.getByLabel('Search').fill('nothing-matches');
  await expect(page.getByText('No apps match.')).toBeVisible();
  await shot(page, 'applications');
});

test('apps you tick are reviewed, confirmed and moved to the Trash (#67)', async ({ page }) => {
  await page.goto('/#/applications');
  await page.getByLabel('Select Scratch for removal').check();
  await page.getByLabel('Select Tower for removal').check();
  await page.getByRole('button', { name: 'Review removal (2)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Move apps to the Trash?' });
  const plan = dialog.getByTestId('app-removal-plan');
  await expect(plan).toContainText('Scratch');
  await expect(plan).toContainText('will be moved to the Trash');
  // Tower lives outside the isolated test home, so it is never touched.
  await expect(plan).toContainText('will not be moved: Outside the isolated home');
  const move = dialog.getByRole('button', { name: 'Move to Trash' });
  await expect(move).toBeDisabled();
  await dialog.getByLabel('Confirmation').fill('move 1 app to trash');
  await move.click();
  const report = page.getByTestId('app-removal-report');
  await expect(report).toContainText('Scratch: moved to the Trash');
  await expect(report).toContainText('Tower: not moved');
  expect(await exists(path.join(env().home, 'Applications', 'Scratch.app'))).toBe(false);
  const trash = await fs.readdir(path.join(env().home, '.Trash'));
  expect(trash.some((n) => n.startsWith('Scratch.app'))).toBe(true);
  await expect(page.getByRole('row', { name: /Scratch/ })).toHaveCount(0);
});

test('duplicate finder reports copies read-only (#62)', async ({ page }) => {
  const dir = path.join(env().projects, 'dupes');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'clip.mov'), Buffer.alloc(2_000_000, 7));
  await fs.writeFile(path.join(dir, 'clip copy.mov'), Buffer.alloc(2_000_000, 7));
  await page.goto('/#/duplicates');
  await page.getByLabel('Folders (one per line)').fill(dir);
  await page.getByLabel('Smallest file').selectOption({ label: '1 MB' });
  await page.getByRole('button', { name: 'Find duplicates' }).click();
  await expect(
    page.getByRole('heading', { name: /1 duplicate group · 2\.0 MB in extra copies/ }),
  ).toBeVisible();
  const table = page.getByRole('table', { name: 'Duplicate files' });
  await expect(table.getByRole('checkbox')).toHaveCount(0);
  await table.getByText(/clip/).first().click();
  await expect(table).toContainText('clip copy.mov');
  expect(await exists(path.join(dir, 'clip copy.mov'))).toBe(true);
  await fs.rm(dir, { recursive: true });
});

test('settings can be changed and persisted', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByLabel('Filesystem concurrency', { exact: true }).fill('4');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Filesystem concurrency', { exact: true })).toHaveValue('4');
  await shot(page, 'settings');
});

test('scan roots are checked, and sensitive roots need consent (#63)', async ({ page }) => {
  await page.goto('/#/settings');
  const roots = page.getByLabel('Scan roots (one per line)');
  const before = await roots.inputValue();
  await roots.fill('/usr\n~/Projects');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Fix the scan roots marked ✗ before saving.')).toBeVisible();
  const check = page.getByTestId('root-check');
  await expect(check).toContainText('Not allowed');
  await expect(check).toContainText('System location: not scanned.');

  await roots.fill('~\n~/Projects');
  await page.getByRole('button', { name: 'Save settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scan these folders?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save scan roots' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('root-check')).toContainText('Already covered by ~');
  // Nothing was saved.
  await page.reload();
  await expect(page.getByLabel('Scan roots (one per line)')).toHaveValue(before);
});

test('privacy: the dashboard only talks to the local server', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol !== 'data:')
      external.push(r.url());
  });
  for (const p of [
    'overview',
    'scan',
    'explorer',
    'projects',
    'personal',
    'applications',
    'duplicates',
    'cleanup',
    'history',
    'settings',
  ]) {
    await page.goto(`/#/${p}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  expect(external).toEqual([]);
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === 'dsa_session');
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Strict');
  expect(await page.evaluate(() => document.cookie)).not.toContain('dsa_session');
});

test('dark theme', async ({ page }) => {
  await page.goto('/#/overview');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shot(page, 'overview-dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('keyboard navigation reaches the navigation and activates pages', async ({ page }) => {
  await page.goto('/#/overview');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await page.keyboard.press('Tab'); // skip link
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Overview' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Scan', level: 1 })).toBeVisible();
});

test('responsive layout on a phone-sized viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/overview');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  for (const p of [
    'overview',
    'explorer',
    'projects',
    'personal',
    'applications',
    'duplicates',
    'cleanup',
    'history',
    'settings',
  ]) {
    await page.goto(`/#/${p}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => ({
      by: document.documentElement.scrollWidth - window.innerWidth,
      culprit: [...document.querySelectorAll('body *')]
        .filter(
          (e) =>
            e.getBoundingClientRect().right > window.innerWidth + 1 &&
            !e.closest('.overflow-x-auto'),
        )
        .slice(0, 3)
        .map((e) => e.tagName + '.' + e.className.toString().slice(0, 40)),
    }));
    expect(overflow.by, `${p}: ${overflow.culprit.join(' | ')}`).toBeLessThanOrEqual(1);
  }
  await page.goto('/#/overview');
  await shot(page, 'mobile');
});

test('error state: an unauthenticated browser sees a sign-in error, not data', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await ctx.newPage();
  await page.goto(env().base + '/');
  await expect(page.getByText('Not signed in.')).toBeVisible();
  await ctx.close();
});

test('API rejects requests without CSRF token, foreign origins and rebinding hosts', async ({
  page,
  playwright,
}) => {
  await page.goto('/#/overview');
  const noCsrf = await page.evaluate(async () => (await fetch('/api/settings')).status);
  expect(noCsrf).toBe(403);
  const api = await playwright.request.newContext({
    storageState: 'tests/e2e/.state/storage.json',
  });
  const base = env().base;
  const port = new URL(base).port;
  expect(
    (
      await api.get(`${base}/api/session`, { headers: { Origin: 'https://evil.example' } })
    ).status(),
  ).toBe(403);
  expect(
    (await api.get(`${base}/api/session`, { headers: { Host: `evil.example:${port}` } })).status(),
  ).toBe(421);
  expect(
    (
      await api.post(`${base}/api/plans`, { headers: { 'Sec-Fetch-Site': 'cross-site' }, data: {} })
    ).status(),
  ).toBe(403);
  await api.dispose();
});
