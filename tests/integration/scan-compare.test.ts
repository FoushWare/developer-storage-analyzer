import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { ScanComparison } from '@dsa/contracts';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

/** #60: scans saved to history can be compared by category and project. */
let fx: Fixture;
let app: App;

beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: '0.0.0-test' });
});
afterEach(async () => {
  await fx.cleanup();
});

async function scan(): Promise<string> {
  const { scanId, done } = await app.startScan({ roots: [fx.projects] });
  await done;
  return scanId;
}

describe('scan comparison (#60)', () => {
  it('saves a snapshot with each scan and reports growth between two scans', async () => {
    const first = await scan();
    await write(path.join(fx.projects, 'web-app', 'node_modules', 'big', 'index.js'), 500_000);
    const second = await scan();

    const h = await app.getHistory();
    expect(h.scans).toHaveLength(2);
    const snap = h.scans[0]!.snapshot!;
    expect(snap.measuredCategories).toContain('node');
    expect(snap.projects.length).toBeGreaterThan(0);
    // Snapshots never contain file contents or candidate lists.
    expect(JSON.stringify(snap)).not.toContain('do-not-read');

    const cmp = ScanComparison.parse(await app.compareScans(second, first));
    expect(cmp.before.scanId).toBe(first);
    expect(cmp.comparability).toBe('full');
    expect(cmp.totals.allocatedDelta).toBeGreaterThanOrEqual(500_000);
    const node = cmp.categories.find((c) => c.category === 'node')!;
    expect(node.change).toBe('grew');
    expect(node.allocatedDelta!).toBeGreaterThanOrEqual(500_000);
    const web = cmp.projects.find((p) => p.name === 'web-app')!;
    expect(web.change).toBe('grew');
  });

  it('returns null for unknown scan ids', async () => {
    const id = await scan();
    expect(await app.compareScans(id, 'missing')).toBeNull();
  });
});
