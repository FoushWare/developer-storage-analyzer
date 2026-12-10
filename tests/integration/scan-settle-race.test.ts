import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@dsa/app';
import { JsonStore } from '@dsa/core';
import { startServer, type RunningServer } from '@dsa/server';
import {
  createFixture,
  fakeRunner,
  populateStandardFixture,
  type Fixture,
} from '../helpers/fixtures.ts';

/**
 * #52: a page that connects while a finished scan is still saving its result must not
 * be told the scan is in progress (its "finished" event was already sent), and must
 * learn when the scan has settled.
 */

function request(
  port: number,
  p: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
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

/** Opens the event stream and collects its events until closed. */
function openEvents(port: number, p: string, cookie: string) {
  const events: Array<{ event: string; data: unknown }> = [];
  const waiters: Array<() => void> = [];
  let buf = '';
  const r = http.request(
    { host: '127.0.0.1', port, path: p, headers: { host: `127.0.0.1:${port}`, cookie } },
    (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buf += chunk;
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) });
          waiters.splice(0).forEach((w) => w());
        }
      });
    },
  );
  r.on('error', () => undefined);
  r.end();
  return {
    events,
    async waitFor(name: string, match: (data: unknown) => boolean = () => true, timeoutMs = 5000) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        const hit = events.find((e) => e.event === name && match(e.data));
        if (hit) return hit;
        if (Date.now() > end) throw new Error(`no ${name} event`);
        await new Promise<void>((res) => {
          waiters.push(res);
          setTimeout(res, 50);
        });
      }
    },
    close: () => r.destroy(),
  };
}

let fx: Fixture;
let app: App;
let server: RunningServer;
let cookie = '';
let csrf = '';

beforeEach(async () => {
  fx = await createFixture();
  await populateStandardFixture(fx);
  const runner = fakeRunner({});
  app = new App({ platform: fx.platform, runner, toolVersion: '0.0.0-test' });
  server = await startServer({ app, port: 0, assetsDir: null, runner });
  const auth = await request(server.port, new URL(server.createLaunchUrl()).pathname);
  cookie = (auth.headers['set-cookie']?.[0] ?? '').split(';')[0]!;
  const s = await request(server.port, '/api/session', { headers: { cookie } });
  csrf = (JSON.parse(s.body) as { csrfToken: string }).csrfToken;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await server.close();
  await fx.cleanup();
});

/** Holds the save of the scan result until released: the window in which #52 happened. */
function holdResultSave() {
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  let reached!: () => void;
  const saving = new Promise<void>((r) => (reached = r));
  const original = JsonStore.prototype.save;
  vi.spyOn(JsonStore.prototype, 'save').mockImplementation(async function (
    this: JsonStore<never>,
    value: unknown,
  ) {
    if ((this as unknown as { file: string }).file.endsWith('last-scan.json')) {
      reached();
      await released;
    }
    return original.call(this, value as never);
  } as (value: unknown) => Promise<void>);
  return { saving, release };
}

describe('progress panel after a reload during the save window (#52)', () => {
  it('reports no scan in progress while the result saves, then announces it is settled', async () => {
    const hold = holdResultSave();
    const headers = { cookie, 'x-dsa-csrf': csrf, 'content-type': 'application/json' };
    const started = await request(server.port, '/api/scans/auto', {
      method: 'POST',
      headers,
      body: '{}',
    });
    const { scanId } = JSON.parse(started.body) as { scanId: string };
    expect(scanId).toBeTruthy();
    await hold.saving;

    // The process is still busy (a new scan would wait), but scanning is over.
    expect(app.activeScan).toMatchObject({ scanId, finishing: true });
    const active = await request(server.port, '/api/scans/active', { headers });
    expect(JSON.parse(active.body)).toEqual({ active: null });
    const again = await request(server.port, '/api/scans/auto', {
      method: 'POST',
      headers,
      body: '{}',
    });
    expect(JSON.parse(again.body)).toMatchObject({ state: 'already-ran', scanId });
    const latest = await request(server.port, '/api/scans/latest', { headers });
    expect(JSON.parse(latest.body)).toMatchObject({ scanId });

    // A page that (re)connects now is told nothing is running...
    const sse = openEvents(server.port, `/api/events?csrf=${encodeURIComponent(csrf)}`, cookie);
    try {
      const hello = await sse.waitFor('hello');
      expect(hello.data).toEqual({ activeScan: null });
      // ...and still hears when the result and history entry are saved.
      hold.release();
      const settled = await sse.waitFor('scan-settled');
      expect(settled.data).toEqual({ scanId });
      expect(app.activeScan).toBeNull();
      expect((await app.getHistory()).scans.map((s) => s.scanId)).toContain(scanId);
    } finally {
      hold.release();
      sse.close();
    }
  });

  it('still shows a scan as running to a page that connects while it scans', async () => {
    const hold = holdResultSave();
    const headers = { cookie, 'x-dsa-csrf': csrf, 'content-type': 'application/json' };
    const sse = openEvents(server.port, `/api/events?csrf=${encodeURIComponent(csrf)}`, cookie);
    try {
      await sse.waitFor('hello');
      const started = await request(server.port, '/api/scans/auto', {
        method: 'POST',
        headers,
        body: '{}',
      });
      const { scanId } = JSON.parse(started.body) as { scanId: string };
      // Every subscriber that was connected while scanning gets the finished event.
      await hold.saving;
      await sse.waitFor('scan', (d) => (d as { type: string }).type === 'scan-finished');
      hold.release();
      expect((await sse.waitFor('scan-settled')).data).toEqual({ scanId });
    } finally {
      hold.release();
      sse.close();
    }
  });
});
