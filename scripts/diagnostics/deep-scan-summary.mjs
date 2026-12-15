#!/usr/bin/env node
/**
 * Runs read-only scans with a built CLI and writes aggregate summaries (no paths, no file
 * names) for the storage reconciliation report. Never cleans anything.
 *
 *   node deep-scan-summary.mjs --cli <dist/cli.js> --out <dir> [--modes developer,full,disk]
 *     [--tag new] [--profile]
 *
 * --tag prefixes the output files (to compare builds). --profile sets DSA_INVENTORY_PROFILE
 * so the scan writes filesystem call timings to profile-<tag>-<mode>.json (local only).
 * CPU time (user + system) comes from /usr/bin/time.
 *
 * For each mode it writes scan-<mode>.json (the full result, kept locally) and
 * summary-<mode>.json (aggregates only), measuring wall time and peak RSS with
 * /usr/bin/time -l (macOS) or /usr/bin/time -v (Linux) when available.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const CLI = arg('--cli');
const OUT = arg('--out');
const MODES = arg('--modes', 'developer,full,disk').split(',');
const TAG = arg('--tag', '');
const PROFILE = args.includes('--profile');
const name = (kind, mode) => `${kind}-${TAG ? `${TAG}-` : ''}${mode}.json`;
if (!CLI || !OUT) {
  console.error('usage: --cli <cli.js> --out <dir> [--modes developer,full,disk]');
  process.exit(2);
}
await fs.mkdir(OUT, { recursive: true });

const timeBin = '/usr/bin/time';
const timeFlag = process.platform === 'darwin' ? '-l' : '-v';
const hasTime = await fs
  .access(timeBin)
  .then(() => true)
  .catch(() => false);

function run(mode) {
  return new Promise((resolve) => {
    const cmd = hasTime ? timeBin : process.execPath;
    const a = hasTime
      ? [timeFlag, process.execPath, CLI, 'scan', '--mode', mode, '--json', '--no-progress']
      : [CLI, 'scan', '--mode', mode, '--json', '--no-progress'];
    const t0 = Date.now();
    const env = { ...process.env };
    if (PROFILE) env.DSA_INVENTORY_PROFILE = path.resolve(OUT, name('profile', mode));
    const child = spawn(cmd, a, { stdio: ['ignore', 'pipe', 'pipe'], env });
    const out = [];
    let err = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => (err += d.toString()));
    child.on('close', (code) =>
      resolve({ code, wallMs: Date.now() - t0, stdout: Buffer.concat(out), stderr: err }),
    );
  });
}

function peakRss(stderr) {
  const mac = /(\d+)\s+maximum resident set size/.exec(stderr);
  if (mac) return Number(mac[1]); // bytes on macOS
  const lin = /Maximum resident set size \(kbytes\):\s*(\d+)/.exec(stderr);
  return lin ? Number(lin[1]) * 1024 : null;
}

function cpuSeconds(stderr) {
  const mac = /([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/.exec(stderr);
  if (mac) return { user: Number(mac[2]), sys: Number(mac[3]) };
  const u = /User time \(seconds\):\s*([\d.]+)/.exec(stderr);
  const sy = /System time \(seconds\):\s*([\d.]+)/.exec(stderr);
  return u && sy ? { user: Number(u[1]), sys: Number(sy[1]) } : null;
}

const within = (c, p) => c === p || c.startsWith(p.endsWith('/') ? p : p + '/');
function outermost(items) {
  const paths = new Set(items.filter((i) => i.path).map((i) => i.path));
  return items.filter((i) => {
    if (!i.path) return true;
    for (let p = path.dirname(i.path); p !== path.dirname(p); p = path.dirname(p))
      if (paths.has(p)) return false;
    return true;
  });
}

function summarize(r) {
  const items = outermost(r.candidates);
  const sum = (l) => l.reduce((a, c) => a + (c.sizes.allocatedBytes ?? 0), 0);
  const inv = r.inventory;
  let extra = 0;
  if (inv) {
    const roots = inv.roots.filter((x) => x.status === 'scanned' || x.status === 'partial');
    for (const c of items)
      if (
        c.path &&
        !(
          roots.some((x) => within(c.path, x.path)) &&
          !inv.unscanned.some((u) => within(c.path, u.path))
        )
      )
        extra += c.sizes.allocatedBytes ?? 0;
  }
  const discovered = inv ? inv.totals.allocatedBytes + extra : sum(items);
  const used = r.disk?.usedBytes ?? null;
  const trashDenied = inv ? inv.unscanned.some((u) => /\/\.Trash$/.test(u.path)) : true;
  const cat = (k) => inv?.categories?.[k]?.allocatedBytes ?? 0;
  const media = ['videos', 'audio', 'images', 'screenshots', 'production-media'];
  return {
    mode: r.mode,
    status: r.status,
    partial: r.partial,
    durationMs: r.durationMs,
    disk: r.disk && { totalBytes: r.disk.totalBytes, usedBytes: used, freeBytes: r.disk.freeBytes },
    candidates: {
      count: items.length,
      developerBytes: sum(items.filter((c) => !c.personalData)),
      personalBytes: sum(items.filter((c) => c.personalData)),
      reclaimableBytes: r.totals.reclaimableBytes,
    },
    discoveredBytes: discovered,
    extraCandidateBytes: extra,
    discoveryRatio: used ? discovered / used : null,
    unresolvedBytes: used === null ? null : Math.max(0, used - discovered),
    inventory: inv && {
      files: inv.totals.files,
      directories: inv.totals.directories,
      allocatedBytes: inv.totals.allocatedBytes,
      logicalBytes: inv.totals.logicalBytes,
      cloudOnly: inv.totals.cloudOnly,
      hardLinkDuplicates: inv.totals.hardLinkDuplicates,
      symlinksNotFollowed: inv.totals.symlinksNotFollowed,
      durationMs: inv.durationMs,
      complete: inv.complete,
      roots: inv.roots.map((x) => ({ status: x.status, allocatedBytes: x.allocatedBytes })),
      categories: inv.categories,
      unscannedCount: inv.unscannedCount,
      trashBytes: trashDenied ? null : cat('trash'),
      documentsBytes: cat('documents'),
      mediaBytes: media.reduce((a, k) => a + cat(k), 0),
      permissionHost: inv.permissionHost,
    },
    warnings: r.warningCount,
  };
}

for (const mode of MODES) {
  process.stderr.write(`scan --mode ${mode} …\n`);
  const res = await run(mode);
  await fs.writeFile(path.join(OUT, name('scan', mode)), res.stdout);
  await fs.writeFile(path.join(OUT, name('time', mode).replace(/json$/, 'txt')), res.stderr);
  let summary;
  try {
    summary = summarize(JSON.parse(res.stdout.toString()));
  } catch (e) {
    summary = { error: String(e), exitCode: res.code };
  }
  summary.exitCode = res.code;
  summary.wallMs = res.wallMs;
  summary.peakRssBytes = peakRss(res.stderr);
  summary.cpuSeconds = cpuSeconds(res.stderr);
  summary.threadpool = process.env.UV_THREADPOOL_SIZE ?? 'default';
  await fs.writeFile(path.join(OUT, name('summary', mode)), JSON.stringify(summary, null, 2));
  process.stderr.write(
    `  ${mode}: ${(res.wallMs / 1000).toFixed(1)} s, discovered ${(summary.discoveredBytes / 1e9).toFixed(2)} GB, peak ${((summary.peakRssBytes ?? 0) / 1e6).toFixed(0)} MB, cpu ${JSON.stringify(summary.cpuSeconds)}, exit ${res.code}\n`,
  );
}
