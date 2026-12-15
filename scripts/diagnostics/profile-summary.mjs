#!/usr/bin/env node
/**
 * Summarises an inventory timing profile (written by a scan run with
 * DSA_INVENTORY_PROFILE=<file>) without personal names, so it can be shared:
 * system locations keep their paths, folders inside a home folder keep only well-known
 * names (Library, Documents, …) and every other name becomes "<folder N>".
 *
 *   node profile-summary.mjs <profile.json> [--home /Users/name] [--top 25]
 */
import fs from 'node:fs/promises';
import os from 'node:os';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const arg = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
if (!file) {
  console.error('usage: profile-summary.mjs <profile.json> [--home <dir>] [--top 25]');
  process.exit(2);
}
const home = arg('--home', os.homedir());
const top = Number(arg('--top', '25'));
const p = JSON.parse(await fs.readFile(file, 'utf8'));

const KNOWN = new Set([
  'Library',
  'Application Support',
  'Caches',
  'Containers',
  'Group Containers',
  'Developer',
  'Logs',
  'Mobile Documents',
  'CloudStorage',
  'Mail',
  'Messages',
  'Photos',
  'Xcode',
  'CoreSimulator',
  'DerivedData',
  'Desktop',
  'Documents',
  'Downloads',
  'Movies',
  'Music',
  'Pictures',
  'Public',
  'Applications',
  '.Trash',
  '.cache',
  '.npm',
  '.pnpm-store',
  '.gradle',
  '.m2',
  '.cargo',
  '.rustup',
  '.docker',
  '.ollama',
  '.nvm',
  '.vscode',
  '.local',
  '.config',
]);
const aliases = new Map();
const h = home.replace(/\/$/, '');
const alias = (seg) => {
  if (KNOWN.has(seg)) return seg;
  if (!aliases.has(seg)) aliases.set(seg, `<folder ${aliases.size + 1}>`);
  return aliases.get(seg);
};
/** Personal areas: the home folder, /Users/Shared and other users' folders (any volume prefix). */
const mask = (p0) => {
  const idx = p0 === h ? p0.length : p0.indexOf(h + '/');
  if (idx >= 0 && (idx === 0 || p0.slice(0, idx).startsWith('/System/Volumes/Data'))) {
    const rest = p0
      .slice(idx + h.length)
      .split('/')
      .filter(Boolean);
    return ['/Users/<you>', ...rest.map(alias)].join('/');
  }
  const m = /^(?:\/System\/Volumes\/Data)?\/Users\/([^/]+)(\/.*)?$/.exec(p0);
  if (!m) return p0;
  const [, user, tail = ''] = m;
  const head = user === 'Shared' ? '/Users/Shared' : '/Users/<other user>';
  return [head, ...tail.split('/').filter(Boolean).map(alias)].join('/');
};
const r1 = (n) => Math.round(n * 10) / 10;

const areas = Object.entries(p.areas ?? {})
  .map(([k, v]) => ({ area: mask(k), ...v, ms: v.readdirMs + v.lstatMs }))
  .sort((a, b) => b.ms - a.ms);
const total = areas.reduce((a, x) => a + x.ms, 0) || 1;
const stat = (s) =>
  s && {
    count: s.count,
    totalS: r1(s.totalMs / 1000),
    avgMs: s.count ? Math.round((s.totalMs / s.count) * 1000) / 1000 : null,
    maxMs: Math.round(s.maxMs),
    over10ms: s.over10ms,
    over100ms: s.over100ms,
  };
const out = {
  mode: p.mode,
  threadpool: p.threadpool,
  scanS: r1(p.durationMs / 1000),
  inventoryS: p.inventoryMs === null ? null : r1(p.inventoryMs / 1000),
  readdir: stat(p.readdir),
  lstat: stat(p.lstat),
  note: 'call latency summed over parallel calls (busy time, not wall time)',
  topAreas: areas.slice(0, top).map((a) => ({
    area: a.area,
    share: `${((a.ms / total) * 100).toFixed(1)}%`,
    busyS: r1(a.ms / 1000),
    dirs: a.dirs,
    files: a.files,
    msPerEntry: a.dirs + a.files ? Math.round((a.ms / (a.dirs + a.files)) * 100) / 100 : null,
  })),
  slowestReaddirs: (p.slowestReaddirs ?? [])
    .slice(0, 15)
    .map((s) => ({ path: mask(s.path), ms: s.ms, entries: s.entries })),
};
console.log(JSON.stringify(out, null, 1));
