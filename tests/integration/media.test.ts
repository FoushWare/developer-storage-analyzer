import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { startServer, parseRange, type RunningServer } from '@dsa/server';
import { canOpenWithDefaultApp, mediaKindOf, previewTypeOf, type ScanResult } from '@dsa/contracts';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  write,
  type Fixture,
} from '../helpers/fixtures.ts';

/** A valid 1×1 PNG, padded after IEND so it passes the size threshold (browsers ignore the tail). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const KB = 1000;
const pad = (b: Buffer, size: number) => Buffer.concat([b, Buffer.alloc(size - b.length, 0)]);

let fx: Fixture;
let app: App;
const runner = fakeRunner({ open: () => ({}), 'xdg-open': () => ({}) });

async function populateMedia(f: Fixture) {
  const h = (...s: string[]) => path.join(f.home, ...s);
  for (const d of ['Pictures/Trip', 'Desktop', 'Movies', 'Music', 'Documents', 'Downloads'])
    await fs.mkdir(h(d), { recursive: true });
  await fs.writeFile(h('Pictures', 'Trip', 'IMG_0001.jpg'), pad(PNG, 300 * KB));
  await fs.writeFile(h('Pictures', 'Trip', 'small.jpg'), pad(PNG, 50 * KB)); // below the minimum
  await fs.writeFile(h('Desktop', 'Screenshot 2026-12-01 at 10.00.00.png'), pad(PNG, 200 * KB));
  await write(h('Desktop', 'Screen Recording 2026-12-01 at 10.00.00.mov'), 400 * KB);
  await write(h('Movies', 'clip.mp4'), 900 * KB);
  await write(h('Music', 'memo.m4a'), 150 * KB);
  await write(h('Documents', 'report.pdf'), 250 * KB);
  await write(h('Documents', 'page.svg'), 300 * KB); // kind other, below the 100 MB "other" floor
  await write(h('Downloads', 'tool.dmg'), 12_000 * KB);
  await write(h('Downloads', 'notes.zip'), 500 * KB); // archive below the 10 MB floor
  // Hard link: removing one link frees nothing, so neither link is listed.
  await write(h('Movies', 'linked.mp4'), 800 * KB);
  await fs.link(h('Movies', 'linked.mp4'), h('Desktop', 'linked copy.mp4'));
  // Symlink to a file outside the media folders: never followed.
  await write(path.join(f.root, 'outside', 'secret.mp4'), 900 * KB);
  await fs.symlink(path.join(f.root, 'outside', 'secret.mp4'), h('Movies', 'link.mp4'));
  // Hidden folder, library bundle and an excluded folder are skipped.
  await write(h('Movies', '.cache', 'hidden.mp4'), 900 * KB);
  await write(h('Pictures', 'Photos Library.photoslibrary', 'originals', 'a.heic'), 900 * KB);
  await write(h('Movies', 'Private', 'excluded.mp4'), 900 * KB);
  // Library is never a media location.
  await write(h('Library', 'Caches', 'video.mp4'), 900 * KB);
}

async function scan(req: Parameters<App['startScan']>[0]): Promise<ScanResult> {
  const { done } = await app.startScan(req);
  return done;
}

beforeAll(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  await populateMedia(fx);
  app = new App({ platform: fx.platform, runner, toolVersion: '0.0.0-test' });
  await app.updateSettings({
    mediaMinBytes: 100_000,
    exclusions: [path.join(fx.home, 'Movies', 'Private')],
    mediaRoots: ['Downloads', 'Desktop', 'Documents', 'Movies', 'Pictures', 'Music'].map((d) =>
      path.join(fx.home, d),
    ),
  });
});

afterAll(async () => {
  await fx?.cleanup();
});

describe('media kinds', () => {
  it('classifies by name only', () => {
    expect(mediaKindOf('IMG_1.HEIC')).toBe('image');
    expect(mediaKindOf('Screenshot 2026-01-01 at 09.00.00.png')).toBe('screenshot');
    expect(mediaKindOf('Screen Recording 2026-01-01 at 09.00.00.mov')).toBe('screen-recording');
    expect(mediaKindOf('a.MOV')).toBe('video');
    expect(mediaKindOf('song.flac')).toBe('audio');
    expect(mediaKindOf('deck.key')).toBe('document');
    expect(mediaKindOf('x.tar.gz')).toBe('archive');
    expect(mediaKindOf('Xcode.xip')).toBe('installer');
    expect(mediaKindOf('DSC_1.NEF')).toBe('image');
    expect(mediaKindOf('disk.vmdk')).toBe('other');
  });
  it('previews passive media only and never opens installers or active content', () => {
    expect(previewTypeOf('jpg')).toBe('image');
    expect(previewTypeOf('mov')).toBe('video');
    expect(previewTypeOf('m4a')).toBe('audio');
    for (const e of ['svg', 'html', 'pdf', 'nef', 'dmg', 'js']) expect(previewTypeOf(e)).toBeNull();
    expect(canOpenWithDefaultApp('document', 'pdf')).toBe(true);
    expect(canOpenWithDefaultApp('installer', 'dmg')).toBe(false);
    expect(canOpenWithDefaultApp('archive', 'zip')).toBe(false);
    expect(canOpenWithDefaultApp('other', 'vmdk')).toBe(false);
    expect(canOpenWithDefaultApp('document', 'docm')).toBe(false);
  });
});

describe('scan modes', () => {
  let media: ScanResult;
  beforeAll(async () => {
    media = await scan({ mode: 'media' });
  });

  it('a developer scan never lists personal files, even when the scanner is enabled', async () => {
    await app.updateSettings({ enabledScanners: ['large-files'] });
    const r = await scan({ mode: 'developer' });
    await app.updateSettings({ enabledScanners: [] });
    expect(r.mode).toBe('developer');
    expect(r.candidates.some((c) => c.personalData)).toBe(false);
    expect(r.scanners.find((s) => s.id === 'large-files')).toMatchObject({
      status: 'disabled',
      message: 'Not part of this scan mode',
    });
    expect(r.mediaRoots).toEqual([]);
  });

  it('a media scan lists only the authorised media locations, no projects', () => {
    expect(media.mode).toBe('media');
    expect(media.projects).toEqual([]);
    expect(media.candidates.every((c) => c.personalData)).toBe(true);
    expect(media.mediaRoots).toHaveLength(6);
    const byName = Object.fromEntries(media.candidates.map((c) => [c.displayName, c]));
    expect(Object.keys(byName).sort()).toEqual(
      [
        'IMG_0001.jpg',
        'Screenshot 2026-12-01 at 10.00.00.png',
        'Screen Recording 2026-12-01 at 10.00.00.mov',
        'clip.mp4',
        'memo.m4a',
        'report.pdf',
        'tool.dmg',
      ].sort(),
    );
    expect(byName['IMG_0001.jpg']!.media).toEqual({ kind: 'image', extension: 'jpg' });
    expect(byName['Screenshot 2026-12-01 at 10.00.00.png']!.media?.kind).toBe('screenshot');
    expect(byName['Screen Recording 2026-12-01 at 10.00.00.mov']!.media?.kind).toBe(
      'screen-recording',
    );
    expect(byName['tool.dmg']!.media?.kind).toBe('installer');
  });

  it('personal media is high risk, Trash only and never preselected or recommended', () => {
    for (const c of media.candidates) {
      expect(c.risk).toBe('high');
      expect(c.selectedByDefault).toBe(false);
      expect(c.recommendation.recommended).toBe(false);
      expect(['trash', 'none']).toContain(c.cleanup.method);
    }
  });

  it('skips hard links, symlinks, hidden folders, bundles, exclusions and Library', () => {
    const names = media.candidates.map((c) => c.displayName);
    for (const n of [
      'linked.mp4',
      'linked copy.mp4',
      'link.mp4',
      'secret.mp4',
      'hidden.mp4',
      'a.heic',
      'excluded.mp4',
      'video.mp4',
    ])
      expect(names).not.toContain(n);
    expect(media.warnings.some((w) => /hard-linked file/.test(w.message))).toBe(true);
  });

  it('uses metadata sizes and keeps personal bytes out of developer totals', () => {
    const clip = media.candidates.find((c) => c.displayName === 'clip.mp4')!;
    expect(clip.sizes.logicalBytes).toBe(900 * KB);
    expect(clip.sizes.accuracy).toBe('exact');
    expect(media.totals.candidateCount).toBe(0);
    expect(media.totals.personal.count).toBe(media.candidates.length);
  });

  it('overlapping media locations count each file once', async () => {
    const r = await scan({
      mode: 'media',
      mediaRoots: [path.join(fx.home, 'Pictures'), path.join(fx.home, 'Pictures', 'Trip')],
    });
    expect(r.mediaRoots).toEqual([path.join(fx.home, 'Pictures')]);
    expect(r.candidates.filter((c) => c.displayName === 'IMG_0001.jpg')).toHaveLength(1);
  });

  it('a full scan combines developer storage and media without double counting', async () => {
    const r = await scan({ mode: 'full' });
    expect(r.mode).toBe('full');
    expect(r.candidates.some((c) => c.category === 'node')).toBe(true);
    expect(r.candidates.some((c) => c.media?.kind === 'video')).toBe(true);
    const paths = r.candidates.map((c) => c.path).filter(Boolean);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('refuses broad or protected media locations', async () => {
    for (const bad of [fx.home, path.join(fx.home, 'Library'), path.join(fx.home, '.ssh'), '/'])
      await expect(app.updateSettings({ mediaRoots: [bad] })).rejects.toThrow();
    await expect(scan({ mode: 'media', mediaRoots: [fx.home] })).rejects.toThrow(/Too broad/);
    const check = await app.checkMediaRoots([path.join(fx.home, 'Library', 'Caches')]);
    expect(check.roots[0]!.status).toBe('blocked');
  });

  it('the read-only duplicate search accepts media folders but not the root or Library', async () => {
    const pics = path.join(fx.home, 'Pictures');
    await fs.copyFile(path.join(pics, 'Trip', 'IMG_0001.jpg'), path.join(pics, 'copy.jpg'));
    const r = await app.findDuplicates({ roots: [pics], minBytes: 100 * KB });
    expect(r.groups.some((g) => g.files.some((f) => f.path.endsWith('copy.jpg')))).toBe(true);
    await expect(app.findDuplicates({ roots: ['/'], minBytes: 100 * KB })).rejects.toThrow(
      /system location/,
    );
    await expect(
      app.findDuplicates({ roots: [path.join(fx.home, 'Library')], minBytes: 100 * KB }),
    ).rejects.toThrow(/system location/);
    await fs.rm(path.join(pics, 'copy.jpg'));
  });

  it('cancelling a media scan keeps it partial and cancelled', async () => {
    const { done } = await app.startScan({ mode: 'media' });
    app.cancelScan();
    const r = await done;
    expect(['cancelled', 'completed']).toContain(r.status);
    if (r.status === 'cancelled') expect(r.partial).toBe(true);
  });

  it('personal media cannot be planned for permanent deletion', async () => {
    const r = await scan({ mode: 'media' });
    const clip = r.candidates.find((c) => c.displayName === 'clip.mp4')!;
    const plan = await app.createPlan({
      scanId: r.scanId,
      candidateIds: [clip.id],
      mode: 'permanent',
    });
    expect(plan.actions).toHaveLength(0);
    expect(plan.rejected[0]!.candidateId).toBe(clip.id);
    const trash = await app.createPlan({
      scanId: r.scanId,
      candidateIds: [clip.id],
      mode: 'trash',
    });
    expect(trash.actions.map((a) => a.method)).toEqual(['trash']);
    expect(trash.requiresHighRiskAcknowledgement).toBe(true);
  });
});

// ---------------------------------------------------------------- media endpoints

interface Res {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}
function req(
  port: number,
  p: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        host: '127.0.0.1',
        port,
        path: p,
        method: opts.method ?? 'GET',
        headers: { host: `127.0.0.1:${port}`, ...opts.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    r.on('error', reject);
    if (opts.body) r.write(opts.body);
    r.end();
  });
}

describe('media preview and open endpoints', () => {
  let server: RunningServer;
  let cookie = '';
  let csrf = '';
  let result: ScanResult;
  const id = (name: string) => result.candidates.find((c) => c.displayName === name)!.id;
  const content = (cid: string, extra: Record<string, string> = {}, token = csrf) =>
    req(server.port, `/api/media/content?id=${cid}&csrf=${encodeURIComponent(token)}`, {
      headers: { cookie, ...extra },
    });

  beforeAll(async () => {
    server = await startServer({ app, port: 0, assetsDir: null, runner });
    const launch = new URL(server.createLaunchUrl());
    const auth = await req(server.port, launch.pathname);
    cookie = String(auth.headers['set-cookie']?.[0] ?? '').split(';')[0]!;
    csrf = JSON.parse(
      (await req(server.port, '/api/session', { headers: { cookie } })).body.toString(),
    ).csrfToken;
    result = await scan({ mode: 'media' });
  });
  afterAll(async () => {
    await server?.close();
  });

  it('streams an image of the latest scan with locked-down headers', async () => {
    const r = await content(id('IMG_0001.jpg'));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('image/jpeg');
    expect(r.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['accept-ranges']).toBe('bytes');
    expect(r.body.length).toBe(300 * KB);
    expect(r.body.subarray(0, 8).equals(PNG.subarray(0, 8))).toBe(true);
  });

  it('serves byte ranges for video seeking and rejects bad ranges', async () => {
    const r = await content(id('clip.mp4'), { range: 'bytes=100-199' });
    expect(r.status).toBe(206);
    expect(r.headers['content-range']).toBe(`bytes 100-199/${900 * KB}`);
    expect(r.body.length).toBe(100);
    expect((await content(id('clip.mp4'), { range: 'bytes=999999999-' })).status).toBe(416);
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=5-', 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange('items=0-1', 10)).toBe('invalid');
    expect(parseRange('bytes=0-1,4-5', 10)).toBe('invalid');
  });

  it('needs the session and the CSRF token', async () => {
    const cid = id('IMG_0001.jpg');
    expect((await req(server.port, `/api/media/content?id=${cid}&csrf=${csrf}`)).status).toBe(401);
    expect((await content(cid, {}, 'wrong')).status).toBe(403);
  });

  it('accepts candidate ids only, never paths', async () => {
    expect((await content('../../etc/passwd')).status).toBe(400);
    expect(
      (await content(encodeURIComponent(path.join(fx.home, 'Movies', 'clip.mp4')))).status,
    ).toBe(400);
    expect((await content('0123456789abcdef')).status).toBe(404);
    // A developer candidate (not personal media) is not served either.
    const full = await scan({ mode: 'full' });
    const dev = full.candidates.find((c) => !c.personalData && c.kind === 'directory')!;
    expect((await content(dev.id)).status).toBe(404);
    result = await scan({ mode: 'media' });
  });

  it('refuses formats that are not passive media', async () => {
    expect((await content(id('report.pdf'))).status).toBe(415);
    expect((await content(id('tool.dmg'))).status).toBe(415);
  });

  it('re-checks the file: a file swapped for a link is refused', async () => {
    const target = path.join(fx.home, 'Music', 'memo.m4a');
    const cid = id('memo.m4a');
    expect((await content(cid)).status).toBe(200);
    await fs.rename(target, `${target}.bak`);
    await fs.symlink(path.join(fx.root, 'outside', 'secret.mp4'), target);
    try {
      const r = await content(cid);
      expect(r.status).toBe(409);
      expect(r.body.toString()).not.toContain('secret');
    } finally {
      await fs.rm(target);
      await fs.rename(`${target}.bak`, target);
    }
    await fs.rm(target);
    expect((await content(cid)).status).toBe(404);
    await write(target, 150 * KB);
  });

  it('opens documents and media with the default app, never installers', async () => {
    const post = (cid: string) =>
      req(server.port, '/api/media/open', {
        method: 'POST',
        headers: { cookie, 'x-dsa-csrf': csrf, 'content-type': 'application/json' },
        body: JSON.stringify({ id: cid }),
      });
    runner.calls.length = 0;
    const ok = await post(id('report.pdf'));
    expect(ok.status).toBe(200);
    expect(runner.calls.at(-1)!.args).toEqual([path.join(fx.home, 'Documents', 'report.pdf')]);
    const refused = await post(id('tool.dmg'));
    expect(refused.status).toBe(403);
    expect(runner.calls).toHaveLength(1);
    expect((await post('nope')).status).toBe(400);
  });

  it('reveals media files from external media locations of the scan', async () => {
    expect(await app.isRevealablePath(path.join(fx.home, 'Movies', 'clip.mp4'))).toBe(true);
    expect(await app.isRevealablePath(path.join(fx.root, 'outside', 'secret.mp4'))).toBe(false);
  });
});
