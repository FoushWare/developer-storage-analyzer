import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_SCANNERS, renderScannerMatrix } from '@dsa/scanners';

const MATRIX = path.resolve('docs/scanners/README.md');

describe('documentation stays in sync with the code', () => {
  it('scanner support matrix matches scanner metadata', async () => {
    const expected = renderScannerMatrix(ALL_SCANNERS) + '\n';
    if (process.env.UPDATE_DOCS) await fs.writeFile(MATRIX, expected);
    expect(await fs.readFile(MATRIX, 'utf8')).toBe(expected);
  });

  it('README lists every scanner category', async () => {
    const readme = await fs.readFile(path.resolve('README.md'), 'utf8');
    for (const s of ALL_SCANNERS) expect(readme, s.name).toContain(s.name);
  });
});
