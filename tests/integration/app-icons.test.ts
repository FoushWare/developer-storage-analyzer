import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appIconPng, pngFromIcns } from '@dsa/scanners';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';
import { icns, tinyPng } from '../helpers/icns.ts';

/** Real app icons: a PNG cut from the bundle's icns file, read-only and bounded. */

const plist = (icon: string | null) =>
  `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>com.example.app</string>${icon === null ? '' : `<key>CFBundleIconFile</key><string>${icon}</string>`}</dict></plist>`;

let fx: Fixture;
beforeEach(async () => {
  fx = await createFixture();
});
afterEach(async () => fx.cleanup());

async function app(name: string, icon: string | null, file?: [string, Buffer | string]) {
  const p = path.join(fx.root, 'Applications', `${name}.app`);
  await write(path.join(p, 'Contents', 'Info.plist'), plist(icon));
  if (file) await write(path.join(p, 'Contents', 'Resources', file[0]), file[1]);
  return p;
}

describe('pngFromIcns', () => {
  it('returns the preferred PNG entry and ignores non-PNG data', () => {
    const png = tinyPng();
    const jp2 = Buffer.from('\0\0\0\fjP  \r\n\x87\n', 'latin1');
    expect(
      pngFromIcns(
        icns([
          ['ic07', jp2],
          ['ic08', png],
        ]),
      ),
    ).toEqual(png);
    expect(pngFromIcns(icns([['is32', Buffer.alloc(40)]]))).toBeNull();
  });
  it('never throws on damaged files', () => {
    expect(pngFromIcns(Buffer.from('not an icon'))).toBeNull();
    const bad = icns([['ic07', tinyPng()]]);
    bad.writeUInt32BE(0xffffff, 12); // entry longer than the file
    expect(pngFromIcns(bad)).toBeNull();
  });
});

describe('appIconPng', () => {
  it('cuts the PNG from the icon the bundle names (with or without .icns)', async () => {
    const png = tinyPng();
    const a = await app('A', 'AppIcon', ['AppIcon.icns', icns([['ic07', png]])]);
    expect(await appIconPng(a, fakeRunner({}))).toEqual(png);
    const b = await app('B', 'Icon.icns', ['Icon.icns', icns([['ic13', png]])]);
    expect(await appIconPng(b, fakeRunner({}))).toEqual(png);
  });

  it('falls back (null) without an icon name, asset-catalog-only apps or a missing file', async () => {
    expect(await appIconPng(await app('None', null), fakeRunner({}))).toBeNull();
    expect(
      await appIconPng(await app('Car', 'AppIcon', ['Assets.car', 'x']), fakeRunner({})),
    ).toBeNull();
  });

  it('refuses names that leave Resources and icon files that are links', async () => {
    const outside = path.join(fx.root, 'secret.icns');
    await fs.writeFile(outside, icns([['ic07', tinyPng()]]));
    expect(await appIconPng(await app('Up', '../../../secret'), fakeRunner({}))).toBeNull();
    expect(await appIconPng(await app('Abs', outside), fakeRunner({}))).toBeNull();
    const l = await app('Link', 'AppIcon');
    await fs.mkdir(path.join(l, 'Contents', 'Resources'), { recursive: true });
    await fs.symlink(outside, path.join(l, 'Contents', 'Resources', 'AppIcon.icns'));
    expect(await appIconPng(l, fakeRunner({}))).toBeNull();
  });
});
