import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { startServer, type RunningServer } from '@dsa/server';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

interface Res {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function req(
  port: number,
  p: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {},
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
            body: Buffer.concat(chunks).toString(),
          }),
        );
      },
    );
    r.on('error', reject);
    if (opts.body) r.write(opts.body);
    r.end();
  });
}

let fx: Fixture;
let server: RunningServer;
let assets: string;
let cookie = '';
let csrf = '';
const runner = fakeRunner({ open: () => ({}) });

beforeAll(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  assets = path.join(fx.root, 'assets');
  await fs.mkdir(path.join(assets, 'assets'), { recursive: true });
  await fs.writeFile(path.join(assets, 'index.html'), '<!doctype html><div id="root"></div>');
  await fs.writeFile(path.join(assets, 'assets', 'app.js'), 'console.log(1)');
  await fs.writeFile(path.join(fx.root, 'secret.txt'), 'outside-assets');
  const app = new App({ platform: fx.platform, runner, toolVersion: '0.0.0-test' });
  server = await startServer({ app, port: 0, assetsDir: assets, runner });
  const launch = new URL(server.createLaunchUrl());
  const auth = await req(server.port, launch.pathname);
  expect(auth.status).toBe(302);
  const setCookie = auth.headers['set-cookie']?.[0] ?? '';
  expect(setCookie).toMatch(/HttpOnly/);
  expect(setCookie).toMatch(/SameSite=Strict/);
  cookie = setCookie.split(';')[0]!;
  const s = await req(server.port, '/api/session', { headers: { cookie } });
  csrf = (JSON.parse(s.body) as { csrfToken: string }).csrfToken;
});

afterAll(async () => {
  await server?.close();
  await fx?.cleanup();
});

const authed = (extra: Record<string, string> = {}) => ({ cookie, 'x-dsa-csrf': csrf, ...extra });

describe('dashboard server security', () => {
  it('binds to loopback only', () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('launch tokens are single-use and unknown tokens are refused', async () => {
    const launch = new URL(server.createLaunchUrl());
    expect((await req(server.port, launch.pathname)).status).toBe(302);
    expect((await req(server.port, launch.pathname)).status).toBe(403);
    expect((await req(server.port, '/auth/not-a-real-token')).status).toBe(403);
  });

  it('rejects API calls without a session', async () => {
    expect((await req(server.port, '/api/session')).status).toBe(401);
    expect(
      (
        await req(server.port, '/api/settings', {
          headers: { cookie: 'dsa_session=forged', 'x-dsa-csrf': csrf },
        })
      ).status,
    ).toBe(401);
  });

  it('requires the CSRF header on every API route but session', async () => {
    expect((await req(server.port, '/api/settings', { headers: { cookie } })).status).toBe(403);
    expect(
      (await req(server.port, '/api/settings', { headers: { cookie, 'x-dsa-csrf': 'wrong' } }))
        .status,
    ).toBe(403);
    expect((await req(server.port, '/api/settings', { headers: authed() })).status).toBe(200);
    expect((await req(server.port, '/api/events', { headers: { cookie } })).status).toBe(403);
  });

  it('rejects foreign Host headers (DNS rebinding)', async () => {
    for (const host of [
      'evil.example',
      `evil.example:${server.port}`,
      `127.0.0.1:${server.port + 1}`,
    ]) {
      expect((await req(server.port, '/api/settings', { headers: authed({ host }) })).status).toBe(
        421,
      );
    }
    expect(
      (
        await req(server.port, '/api/settings', {
          headers: authed({ host: `localhost:${server.port}` }),
        })
      ).status,
    ).toBe(200);
  });

  it('rejects foreign Origins and cross-site fetches', async () => {
    expect(
      (
        await req(server.port, '/api/settings', {
          headers: authed({ origin: 'https://evil.example' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (await req(server.port, '/api/settings', { headers: authed({ origin: 'null' }) })).status,
    ).toBe(403);
    expect(
      (
        await req(server.port, '/api/settings', {
          headers: authed({ 'sec-fetch-site': 'cross-site' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(server.port, '/api/settings', {
          headers: authed({ 'sec-fetch-site': 'same-site' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await req(server.port, '/api/settings', {
          headers: authed({
            origin: `http://127.0.0.1:${server.port}`,
            'sec-fetch-site': 'same-origin',
          }),
        })
      ).status,
    ).toBe(200);
  });

  it('never sends CORS headers and always sends the security headers', async () => {
    const r = await req(server.port, '/api/settings', {
      headers: authed({ origin: `http://127.0.0.1:${server.port}` }),
    });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('rejects non-JSON bodies, oversized bodies and malformed input', async () => {
    const put = (body: string, type = 'application/json') =>
      req(server.port, '/api/settings', {
        method: 'PUT',
        headers: authed({ 'content-type': type }),
        body,
      });
    expect((await put('{}', 'text/plain')).status).toBe(415);
    expect((await put('{not json')).status).toBe(400);
    expect((await put(JSON.stringify({ concurrency: 9999 }))).status).toBe(400);
    expect((await put(JSON.stringify({ pad: 'x'.repeat(300 * 1024) }))).status).toBe(413);
  });

  it('only reveals paths that came from the latest scan', async () => {
    const reveal = (p: string) =>
      req(server.port, '/api/reveal', {
        method: 'POST',
        headers: authed({ 'content-type': 'application/json' }),
        body: JSON.stringify({ path: p }),
      });
    expect((await reveal('/etc/passwd')).status).toBe(403);
    expect((await reveal('relative/path')).status).toBe(400);
    expect((await reveal(`${fx.home}/../../etc`)).status).toBe(400);
    expect(runner.calls.filter((c) => c.file.endsWith('open'))).toHaveLength(0);
  });

  it('reveals an existing explorer path read-only, with argv only', async () => {
    const reveal = (p: string) =>
      req(server.port, '/api/reveal', {
        method: 'POST',
        headers: authed({ 'content-type': 'application/json' }),
        body: JSON.stringify({ path: p }),
      });
    const file = path.join(fx.projects, 'web-app', 'package.json');
    const before = runner.calls.length;
    const ok = await reveal(file);
    expect(ok.status).toBe(200);
    expect(runner.calls.slice(before)).toEqual([{ file: '/usr/bin/open', args: ['-R', file] }]);
    // Missing items, non-canonical spellings and credential stores run nothing.
    expect((await reveal(path.join(fx.projects, 'web-app', 'gone.txt'))).status).toBe(404);
    expect((await reveal(`${path.join(fx.projects, 'web-app')}//package.json`)).status).toBe(400);
    expect((await reveal(path.join(fx.home, '.ssh', 'id_rsa'))).status).toBe(403);
    expect(runner.calls).toHaveLength(before + 1);
    // The file itself is untouched.
    expect((await fs.stat(file)).isFile()).toBe(true);
  });

  it('cross-origin pages cannot trigger scans or cleanup, even with a valid cookie', async () => {
    const body = JSON.stringify({ planId: 'p', planHash: 'h', dryRun: false });
    const evil: Array<Record<string, string>> = [
      { origin: 'https://evil.example', 'content-type': 'application/json' },
      { origin: 'https://evil.example', 'content-type': 'text/plain' },
      { 'sec-fetch-site': 'cross-site', 'content-type': 'text/plain' },
    ];
    for (const h of evil) {
      // Simple (CORS-preflight-free) form/fetch requests carry the cookie but not the CSRF header.
      const r1 = await req(server.port, '/api/executions', {
        method: 'POST',
        headers: { cookie, ...h },
        body,
      });
      expect(r1.status).toBeGreaterThanOrEqual(400);
      expect(r1.status).toBeLessThan(500);
      const r2 = await req(server.port, '/api/scans', {
        method: 'POST',
        headers: { cookie, ...h },
        body: '{}',
      });
      expect([401, 403, 415, 421]).toContain(r2.status);
    }
    // same-site requests without the CSRF header are refused too
    const r3 = await req(server.port, '/api/executions', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body,
    });
    expect(r3.status).toBe(403);
    // preflight: no CORS approval is ever given
    const pre = await req(server.port, '/api/executions', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
    });
    expect(pre.status).toBe(403);
    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('refuses to execute a plan that was never created', async () => {
    const r = await req(server.port, '/api/executions', {
      method: 'POST',
      headers: authed({ 'content-type': 'application/json' }),
      body: JSON.stringify({
        planId: 'nope',
        planHash: 'a'.repeat(64),
        dryRun: false,
        acknowledgeHighRisk: true,
        acknowledgePermanent: true,
      }),
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
  });

  it('static files cannot escape the assets directory', async () => {
    for (const p of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/%00index.html',
    ]) {
      const r = await req(server.port, p);
      expect(r.body).not.toContain('outside-assets');
    }
    const ok = await req(server.port, '/assets/app.js');
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toContain('javascript');
    expect((await req(server.port, '/', { method: 'POST' })).status).toBe(405);
  });

  it('error responses do not leak stack traces or absolute paths', async () => {
    const r = await req(server.port, '/api/plans', {
      method: 'POST',
      headers: authed({ 'content-type': 'application/json' }),
      body: JSON.stringify({ scanId: 'missing', candidateIds: ['0123456789abcdef'] }),
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body).not.toMatch(/at .*\.ts:\d+/);
    expect(r.body).not.toContain(fx.root);
  });
});

describe('file explorer and privacy routes', () => {
  it('lists directories only with a session and CSRF token', async () => {
    const q = `/api/fs/list?path=${encodeURIComponent(fx.home)}`;
    expect((await req(server.port, q)).status).toBe(401);
    expect((await req(server.port, q, { headers: { cookie } })).status).toBe(403);
    const ok = await req(server.port, q, { headers: authed() });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body).path).toBe(fx.home);
  });

  it('refuses to list or measure outside the approved roots', async () => {
    const out = await req(server.port, `/api/fs/list?path=${encodeURIComponent('/etc')}`, {
      headers: authed(),
    });
    expect(out.status).toBe(403);
    const m = await req(server.port, '/api/fs/measure', {
      method: 'POST',
      headers: authed({ 'content-type': 'application/json' }),
      body: JSON.stringify({ path: '/etc' }),
    });
    expect(m.status).toBe(403);
  });

  it('redacted exports contain no home path', async () => {
    await req(server.port, '/api/scans', {
      method: 'POST',
      headers: authed({ 'content-type': 'application/json' }),
      body: JSON.stringify({ roots: [fx.projects] }),
    });
    for (let i = 0; i < 50; i++) {
      const s = await req(server.port, '/api/scans/latest', { headers: authed() });
      if (s.status === 200) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const plain = await req(server.port, '/api/history/export', { headers: authed() });
    expect(plain.body).toContain(fx.home);
    const red = await req(server.port, '/api/history/export?redact=1', { headers: authed() });
    expect(red.status).toBe(200);
    expect(red.body).not.toContain(fx.home);
    expect(JSON.parse(red.body).redacted).toBe(true);
  });
});
