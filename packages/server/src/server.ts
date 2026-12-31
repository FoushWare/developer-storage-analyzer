import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { App, AppError } from '@dsa/app';
import {
  Approval,
  AppRemovalApproval,
  AppRemovalRequest,
  DuplicateRequest,
  BrowseRequest,
  canOpenWithDefaultApp,
  type MediaKind,
  PREVIEW_MIME,
  PlanRequest,
  redactPath,
  ScanRequest,
  SettingsPatch,
} from '@dsa/contracts';
import {
  trashSnapshot,
  createCommandRunner,
  normalizeAbsolute,
  type CommandRunner,
} from '@dsa/core';
import {
  checkRequestOrigin,
  CSRF_HEADER,
  parseCookies,
  RateLimiter,
  safeEqual,
  SECURITY_HEADERS,
  SESSION_COOKIE,
  token,
} from './security.ts';
import { openWithDefaultApp, revealPath, revealSupport } from './reveal.ts';

/** Headers for inline media: passive content only, nothing can run in its context. */
const MEDIA_HEADERS: Record<string, string> = {
  ...SECURITY_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Content-Disposition': 'inline',
  'Cache-Control': 'private, max-age=300',
  'Accept-Ranges': 'bytes',
};

/** Parse a single `bytes=start-end` range; null for none, 'invalid' when unsatisfiable. */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | null | 'invalid' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'invalid';
  let start: number;
  let end: number;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0) return 'invalid';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size)
    return 'invalid';
  return { start, end };
}

const MAX_BODY = 256 * 1024;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export interface ServerOptions {
  app: App;
  port: number;
  /** Directory containing the built dashboard (index.html). */
  assetsDir: string | null;
  /** For tests / reveal-in-Finder. */
  runner?: CommandRunner;
  /** Fall back to nearby / random ports when the requested port is busy. */
  portFallback?: boolean;
  /**
   * Recording preset (`dsa dashboard --presentation`): the dashboard uses the dark theme
   * and masks paths for this server's sessions. Saved settings are not changed.
   */
  presentation?: boolean;
}

export interface RunningServer {
  url: string;
  port: number;
  /** Creates a new single-use launch URL. */
  createLaunchUrl(): string;
  close(): Promise<void>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const type = req.headers['content-type'] ?? '';
  if (!type.toLowerCase().startsWith('application/json'))
    throw new HttpError(415, 'unsupported-media-type', 'Expected application/json');
  const declared = Number(req.headers['content-length'] ?? '0');
  if (declared > MAX_BODY) throw new HttpError(413, 'payload-too-large', 'Request body too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, 'payload-too-large', 'Request body too large');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid-json', 'Malformed JSON');
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success)
    throw new HttpError(
      400,
      'invalid-request',
      r.error.issues
        .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
        .join('; ')
        .slice(0, 500),
    );
  return r.data;
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const { app } = opts;
  const runner = opts.runner ?? createCommandRunner();
  const launchTokens = new Set<string>();
  let measuring: ReturnType<typeof trashSnapshot> | undefined;
  const sessions = new Map<string, { csrf: string; createdAt: number; afterUntil?: number }>();
  const sseClients = new Set<ServerResponse>();
  const limiter = new RateLimiter(600, 10_000);
  let port = opts.port;
  let executionController: AbortController | null = null;

  const broadcast = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) res.write(payload);
  };
  const onScan = (e: unknown) => broadcast('scan', e);
  const onCleanup = (e: unknown) => broadcast('cleanup', e);
  const onSettled = (e: unknown) => broadcast('scan-settled', e);
  app.events.on('scan', onScan);
  app.events.on('scan-settled', onSettled);
  app.events.on('cleanup', onCleanup);

  const send = (
    res: ServerResponse,
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ) => {
    const json = JSON.stringify(body);
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    });
    res.end(json);
  };
  const fail = (res: ServerResponse, status: number, code: string, message: string) =>
    send(res, status, { error: { code, message } });

  const sessionOf = (req: IncomingMessage) => {
    const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    return sid ? sessions.get(sid) : undefined;
  };

  async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (!opts.assetsDir)
      return fail(res, 404, 'no-dashboard', 'Dashboard assets are not available in this build');
    const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
    if (rel.includes('\0') || rel.split('/').some((s) => s === '..'))
      return fail(res, 400, 'invalid-path', 'Invalid path');
    let file = path.join(opts.assetsDir, rel);
    if (
      !file.startsWith(opts.assetsDir + path.sep) &&
      file !== path.join(opts.assetsDir, 'index.html')
    )
      return fail(res, 400, 'invalid-path', 'Invalid path');
    let data: Buffer;
    try {
      const st = await fs.lstat(file);
      if (!st.isFile()) throw new Error('not a file');
      data = await fs.readFile(file);
    } catch {
      if (path.extname(rel)) return fail(res, 404, 'not-found', 'Not found');
      file = path.join(opts.assetsDir, 'index.html'); // SPA fallback
      data = await fs.readFile(file);
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': rel.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL) {
    const session = sessionOf(req);
    if (!session)
      return fail(res, 401, 'unauthorized', 'Open the dashboard from the link printed by the CLI');
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /api/session') {
      return send(res, 200, {
        csrfToken: session.csrf,
        version: app.toolVersion,
        platform: app.platform.platform,
        supportLevel: app.platform.supportLevel,
        cleanupSupported: app.platform.cleanupSupported,
        isolatedHome: app.platform.isolatedHome,
        homeDir: app.platform.homeDir,
        trashSupported: Boolean(app.platform.trashDir),
        revealSupported: (await revealSupport(app.platform.platform, runner)).supported,
        presentation: Boolean(opts.presentation),
      });
    }

    // All other API routes need the CSRF header (custom header => no simple cross-site requests).
    // EventSource, <img> and <video> cannot send headers: those GETs carry the token in
    // the query instead (same-origin only; the session cookie is SameSite=Strict).
    const csrf =
      url.pathname === '/api/events' ||
      url.pathname === '/api/media/content' ||
      url.pathname === '/api/applications/icon'
        ? url.searchParams.get('csrf')
        : (req.headers[CSRF_HEADER] as string | undefined);
    if (!safeEqual(csrf, session.csrf))
      return fail(res, 403, 'csrf', 'Missing or invalid CSRF token');

    switch (route) {
      case 'GET /api/events': {
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
        });
        res.write(`event: hello\ndata: ${JSON.stringify({ activeScan: app.liveScan })}\n\n`);
        sseClients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
        req.on('close', () => {
          clearInterval(ping);
          sseClients.delete(res);
        });
        return;
      }
      case 'GET /api/settings':
        return send(res, 200, await app.getSettings());
      case 'PUT /api/settings':
        return send(
          res,
          200,
          await app.updateSettings(parse(SettingsPatch, await readJson(req)), {
            confirmRoots: url.searchParams.get('confirmRoots') === '1',
          }),
        );
      case 'POST /api/settings/check-roots': {
        const { roots } = parse(
          z.object({ roots: z.array(z.string().max(4096)).max(64) }),
          await readJson(req),
        );
        return send(res, 200, await app.checkScanRoots(roots));
      }
      case 'GET /api/scanners':
        return send(res, 200, app.listScanners(await app.getSettings()));
      case 'GET /api/access':
        return send(res, 200, await app.checkStorageAccess());
      case 'GET /api/trash-snapshot': {
        const settings = await app.getSettings();
        if (app.platform.platform === 'darwin' && !settings.extendedStorageAccess) {
          return send(res, 200, {
            disk: await app.platform.diskUsage(app.platform.homeDir),
            trash: { status: 'unavailable', size: null, reclaimable: null },
          });
        }
        measuring ??= trashSnapshot(app.platform, settings.exclusions).finally(() => {
          measuring = undefined;
        });
        const trash = await measuring;
        const disk = await app.platform.diskUsage(app.platform.homeDir);
        return send(res, 200, { trash, disk });
      }
      case 'GET /api/disk':
        return send(res, 200, await app.platform.diskUsage(app.platform.homeDir));
      case 'GET /api/scans/default-roots':
        return send(res, 200, { roots: await app.defaultRoots() });
      case 'POST /api/scans/auto':
        return send(res, 200, await app.autoScan());
      case 'GET /api/scans/launch-roots':
        return send(res, 200, { roots: await app.launchRoots() });
      case 'GET /api/scans/active':
        return send(res, 200, { active: app.liveScan });
      case 'POST /api/scans': {
        const body = parse(ScanRequest, await readJson(req));
        const { scanId, done } =
          body.scope === 'launch' && body.mode !== 'media'
            ? await app.startScan(
                {},
                {
                  launch: {
                    roots: await app.launchRoots(),
                    media: body.mode === 'full' || body.mode === 'disk',
                    disk: body.mode === 'disk',
                  },
                },
              )
            : await app.startScan(body);
        done.catch(() => undefined);
        return send(res, 202, { scanId });
      }
      case 'POST /api/scans/cancel':
        return send(res, 200, { cancelled: app.cancelScan() });
      case 'GET /api/scans/latest': {
        const scan = await app.getLastScan();
        return scan ? send(res, 200, scan) : fail(res, 404, 'no-scan', 'No scan yet');
      }
      case 'POST /api/checkout': {
        const payload = parse(
          z
            .object({
              root: z.string().min(1),
              scanId: z.string(),
              key: z.string().min(1).optional(),
              confirm: z.string().optional(),
            })
            .strict(),
          await readJson(req),
        );
        return send(res, 200, await app.checkout(session.csrf, payload));
      }
      case 'POST /api/plans':
        return send(res, 201, await app.createPlan(parse(PlanRequest, await readJson(req))));
      case 'POST /api/after-cleanup': {
        const { action } = parse(
          z.object({ action: z.enum(['trash', 'restart']) }).strict(),
          await readJson(req),
        );
        if (action === 'restart' && (!session.afterUntil || session.afterUntil < Date.now()))
          return fail(res, 409, 'unavailable', 'No recent cleanup');
        const opened = await app.afterCleanup(action);
        if (opened && action === 'restart') delete session.afterUntil;
        return send(res, 200, { opened });
      }
      case 'POST /api/executions': {
        const approval = parse(Approval, await readJson(req));
        executionController = new AbortController();
        try {
          const report = await app.executePlan(approval, { signal: executionController.signal });
          if (!approval.dryRun && report.results.some((r) => r.status === 'succeeded'))
            session.afterUntil = Date.now() + 600000;
          return send(res, 200, report);
        } finally {
          executionController = null;
        }
      }
      case 'POST /api/executions/cancel': {
        const had = Boolean(executionController);
        executionController?.abort();
        return send(res, 200, { cancelled: had });
      }
      case 'GET /api/fs/list': {
        const req2 = parse(BrowseRequest, {
          path: url.searchParams.get('path') ?? undefined,
          showHidden: url.searchParams.get('hidden') === '1',
        });
        return send(res, 200, await app.browse(req2.path, req2.showHidden));
      }
      case 'POST /api/fs/measure': {
        const { path: p } = parse(
          z.object({ path: z.string().min(1).max(4096) }),
          await readJson(req),
        );
        return send(res, 200, await app.measure(p));
      }
      case 'GET /api/applications':
        return send(
          res,
          200,
          await app.applications({ refresh: url.searchParams.get('refresh') === '1' }),
        );
      case 'GET /api/applications/icon': {
        // An installed app's own icon (PNG cut from its icns file), by inventory id.
        const { id } = parse(z.object({ id: z.string().regex(/^[a-f0-9]{16}$/) }), {
          id: url.searchParams.get('id'),
        });
        const png = await app.appIcon(id);
        if (!png) {
          res.writeHead(204, { ...SECURITY_HEADERS, 'Cache-Control': 'private, max-age=3600' });
          return res.end();
        }
        res.writeHead(200, {
          ...MEDIA_HEADERS,
          'Content-Type': 'image/png',
          'Content-Length': String(png.length),
          'Cache-Control': 'private, max-age=3600',
        });
        return res.end(png);
      }
      case 'POST /api/applications/plan':
        return send(
          res,
          200,
          await app.planAppRemoval(parse(AppRemovalRequest, await readJson(req))),
        );
      case 'POST /api/applications/remove': {
        const report = await app.removeApps(parse(AppRemovalApproval, await readJson(req)));
        if (report.results.some((r) => r.status === 'moved-to-trash'))
          session.afterUntil = Date.now() + 600000;
        return send(res, 200, report);
      }
      case 'POST /api/duplicates':
        return send(
          res,
          200,
          await app.findDuplicates(parse(DuplicateRequest, await readJson(req))),
        );
      case 'GET /api/duplicates/latest': {
        const latest = app.latestDuplicates();
        return latest ? send(res, 200, latest) : fail(res, 404, 'none', 'No duplicate search yet');
      }
      case 'POST /api/duplicates/cancel':
        return send(res, 200, { cancelled: app.cancelDuplicates() });
      case 'GET /api/history':
        return send(res, 200, await app.getHistory());
      case 'GET /api/history/compare': {
        const { before, after } = parse(
          z.object({ before: z.string().min(1).max(200), after: z.string().min(1).max(200) }),
          { before: url.searchParams.get('before'), after: url.searchParams.get('after') },
        );
        const cmp = await app.compareScans(before, after);
        return cmp
          ? send(res, 200, cmp)
          : fail(res, 404, 'not-found', 'One or both scans are no longer in history');
      }
      case 'DELETE /api/history':
        await app.clearHistory();
        return send(res, 200, { cleared: true });
      case 'GET /api/history/export': {
        const raw = {
          exportedAt: new Date().toISOString(),
          version: app.toolVersion,
          redacted: url.searchParams.get('redact') === '1',
          history: await app.getHistory(),
          lastScan: await app.getLastScan(),
        };
        // Redacted exports mask the home folder, user names and e-mail addresses.
        const body = raw.redacted
          ? JSON.parse(JSON.stringify(raw), (_k, v) =>
              typeof v === 'string' ? redactPath(v, app.platform.homeDir) : v,
            )
          : raw;
        return send(res, 200, body, {
          'Content-Disposition': `attachment; filename="dsa-report-${new Date().toISOString().slice(0, 10)}.json"`,
        });
      }
      case 'GET /api/media/locations':
        return send(res, 200, {
          saved: (await app.getSettings()).mediaRoots,
          suggestions: await app.mediaFolderSuggestions(),
          effective: await app.mediaRoots(),
        });
      case 'POST /api/media/check-locations': {
        const { roots } = parse(
          z.object({ roots: z.array(z.string().max(4096)).max(32) }),
          await readJson(req),
        );
        return send(res, 200, await app.checkMediaRoots(roots));
      }
      case 'GET /api/media/content': {
        // Read-only stream of one personal media file of the latest scan, by candidate id.
        const { id } = parse(z.object({ id: z.string().regex(/^[a-f0-9]{16}$/) }), {
          id: url.searchParams.get('id'),
        });
        const target = await app.mediaTarget(id);
        const mime = PREVIEW_MIME[target.extension];
        if (!mime) return fail(res, 415, 'not-previewable', 'This file type is not previewed here');
        const range = parseRange(req.headers.range, target.size);
        if (range === 'invalid') {
          res.writeHead(416, { ...MEDIA_HEADERS, 'Content-Range': `bytes */${target.size}` });
          return res.end();
        }
        // Opened without following a link, streamed in small chunks: a large video is
        // never held in memory.
        let handle: fs.FileHandle;
        try {
          handle = await fs.open(
            target.path,
            fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0),
          );
        } catch {
          return fail(res, 404, 'not-found', 'This file no longer exists');
        }
        const { start, end } = range ?? { start: 0, end: Math.max(0, target.size - 1) };
        res.writeHead(range ? 206 : 200, {
          ...MEDIA_HEADERS,
          'Content-Type': mime,
          'Content-Length': String(target.size === 0 ? 0 : end - start + 1),
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${target.size}` } : {}),
        });
        if (target.size === 0) {
          await handle.close();
          return res.end();
        }
        const stream = handle.createReadStream({ start, end, highWaterMark: 256 * 1024 });
        stream.on('error', () => res.destroy());
        req.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }
      case 'POST /api/media/open': {
        const { id } = parse(
          z.object({ id: z.string().regex(/^[a-f0-9]{16}$/) }),
          await readJson(req),
        );
        const target = await app.mediaTarget(id);
        if (!canOpenWithDefaultApp(target.kind as MediaKind, target.extension))
          return fail(
            res,
            403,
            'not-openable',
            'Installers, archives and unknown files are not opened from the dashboard; use Reveal instead',
          );
        const r = await openWithDefaultApp(app.platform.platform, target.path, runner);
        if (r.ok) return send(res, 200, { opened: true });
        return fail(res, r.code === 'reveal-failed' ? 500 : 400, r.code, r.message);
      }
      case 'POST /api/reveal': {
        // Read-only: opens the containing folder with the item selected; never opens or changes it.
        const { path: p } = parse(
          z.object({ path: z.string().min(1).max(4096) }),
          await readJson(req),
        );
        if (!(await revealSupport(app.platform.platform, runner)).supported)
          return fail(res, 400, 'unsupported', 'Reveal is not available on this platform');
        let target: string;
        try {
          target = normalizeAbsolute(p);
        } catch {
          return fail(res, 400, 'invalid-path', 'Invalid path');
        }
        if (target !== p) return fail(res, 400, 'invalid-path', 'Invalid path');
        if (!(await app.isRevealablePath(target)))
          return fail(
            res,
            403,
            'unknown-path',
            'Only scan results and folders the explorer may open can be revealed',
          );
        try {
          await fs.lstat(target);
        } catch {
          return fail(res, 404, 'not-found', 'This item no longer exists');
        }
        const r = await revealPath(app.platform.platform, target, runner);
        if (r.ok) return send(res, 200, { revealed: true });
        return fail(res, r.code === 'reveal-failed' ? 500 : 400, r.code, r.message);
      }
      default:
        return fail(res, 404, 'not-found', 'Unknown API route');
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const verdict = checkRequestOrigin(req, port);
      if (!verdict.ok) return fail(res, verdict.status, verdict.code, 'Request rejected');
      if (!limiter.take()) return fail(res, 429, 'rate-limited', 'Too many requests');
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);

      if (url.pathname.startsWith('/auth/') && req.method === 'GET') {
        const t = url.pathname.slice('/auth/'.length);
        if (!launchTokens.has(t))
          return fail(
            res,
            403,
            'invalid-token',
            'This launch link was already used or is invalid. Run the dashboard command again.',
          );
        launchTokens.delete(t);
        const sid = token();
        sessions.set(sid, { csrf: token(), createdAt: Date.now() });
        res.writeHead(302, {
          ...SECURITY_HEADERS,
          Location: '/',
          'Set-Cookie': `${SESSION_COOKIE}=${sid}; HttpOnly; SameSite=Strict; Path=/`,
          'Cache-Control': 'no-store',
        });
        return res.end();
      }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return fail(res, 405, 'method-not-allowed', 'Method not allowed');
      return await serveStatic(req, res, url.pathname);
    } catch (err) {
      if (res.headersSent) return res.end();
      if (err instanceof HttpError) return fail(res, err.status, err.code, err.message);
      if (err instanceof AppError) return fail(res, err.status, err.code, err.message);
      return fail(res, 500, 'internal', 'Internal error'); // never leak stack traces or paths
    }
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 120_000;

  const listen = (p: number) =>
    new Promise<number>((resolve, reject) => {
      const onError = (e: NodeJS.ErrnoException) => {
        server.off('listening', onListening);
        reject(e);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve((server.address() as AddressInfo).port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(p, '127.0.0.1');
    });

  const candidates =
    opts.portFallback === false || opts.port === 0
      ? [opts.port]
      : [opts.port, ...Array.from({ length: 10 }, (_, i) => opts.port + i + 1), 0];
  let lastErr: unknown;
  for (const p of candidates) {
    try {
      port = await listen(p);
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') break;
    }
  }
  if (lastErr) throw lastErr;

  const base = `http://127.0.0.1:${port}`;
  return {
    url: base,
    port,
    createLaunchUrl() {
      const t = token();
      launchTokens.add(t);
      return `${base}/auth/${t}`;
    },
    async close() {
      app.events.off('scan', onScan);
      app.events.off('scan-settled', onSettled);
      app.events.off('cleanup', onCleanup);
      app.cancelScan();
      executionController?.abort();
      // Let a cancelled or finishing scan save its result before the server is gone.
      await app.settle();
      for (const c of sseClients) c.end();
      sseClients.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
