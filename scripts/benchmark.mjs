#!/usr/bin/env node
/**
 * Scan benchmark on a synthetic fixture (never your real home directory).
 *
 *   pnpm build && node scripts/benchmark.mjs [--projects 200] [--files 50] [--runs 3]
 *   pnpm build && node scripts/benchmark.mjs --media 20000 [--runs 3]
 *
 * With --media N it instead creates N sparse media files (2–40 MB logical, almost no
 * disk) across Downloads, Desktop, Documents and Movies of the synthetic home, and runs
 * a Media & Personal scan (`scan --mode media`) of those default media locations.
 *
 * Generates N fake projects (each with node_modules of F files plus a build output),
 * runs `scan --json` with the built CLI against them, and prints wall time, scanner
 * duration, files visited and peak memory (Linux: VmHWM from /proc; elsewhere null).
 * Results depend on the machine and disk: report them with the environment line.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const PROJECTS = arg('projects', 200);
const FILES = arg('files', 50);
const RUNS = arg('runs', 3);
const MEDIA = arg('media', 0);
const cli = path.resolve('dist/package/dist/cli.js');
await fs.access(cli).catch(() => {
  console.error('Build first: pnpm build');
  process.exit(1);
});

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'dsa-bench-')));
const home = path.join(root, 'home');
const projects = path.join(home, 'Projects');
const EXT = ['mp4', 'mov', 'jpg', 'png', 'heic', 'mp3', 'pdf', 'zip', 'dmg'];
try {
  for (let i = 0; i < MEDIA; i++) {
    const folder = ['Downloads', 'Desktop', 'Documents', 'Movies'][i % 4];
    const dir = path.join(home, folder, `set-${Math.floor(i / 400)}`);
    if (i % 400 < 4) await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `file-${i}.${EXT[i % EXT.length]}`);
    await fs.writeFile(file, '');
    await fs.truncate(file, (2 + (i % 39)) * 1_000_000);
  }
  for (let p = 0; MEDIA === 0 && p < PROJECTS; p++) {
    const dir = path.join(projects, `app-${p}`);
    await fs.mkdir(path.join(dir, 'src'), { recursive: true });
    await fs.writeFile(path.join(dir, 'package.json'), '{}');
    await fs.writeFile(path.join(dir, 'package-lock.json'), '{}');
    await fs.writeFile(path.join(dir, '.gitignore'), 'node_modules\ndist\n');
    await fs.writeFile(path.join(dir, 'vite.config.js'), 'export default {}');
    await fs.writeFile(path.join(dir, 'src', 'index.js'), 'x');
    for (let f = 0; f < FILES; f++) {
      const d = path.join(dir, 'node_modules', `pkg-${f % 10}`);
      await fs.mkdir(d, { recursive: true });
      await fs.writeFile(path.join(d, `f${f}.js`), Buffer.alloc(2048, 1));
    }
    await fs.mkdir(path.join(dir, 'dist'), { recursive: true });
    await fs.writeFile(path.join(dir, 'dist', 'bundle.js'), Buffer.alloc(8192, 1));
  }

  const runOnce = () =>
    new Promise((resolve, reject) => {
      const t0 = performance.now();
      const child = spawn(
        process.execPath,
        MEDIA
          ? [cli, 'scan', '--json', '--no-progress', '--mode', 'media']
          : [cli, 'scan', '--json', '--no-progress', '--path', projects],
        {
          env: {
            ...process.env,
            DSA_HOME_DIR: home,
            DSA_DATA_DIR: path.join(root, 'data'),
            NO_COLOR: '1',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      let out = '';
      let peakKb = null;
      const poll = setInterval(async () => {
        try {
          const status = await fs.readFile(`/proc/${child.pid}/status`, 'utf8');
          const m = /VmHWM:\s+(\d+) kB/.exec(status);
          if (m) peakKb = Math.max(peakKb ?? 0, Number(m[1]));
        } catch {
          /* not Linux, or exited */
        }
      }, 20);
      child.stdout.on('data', (d) => (out += d));
      child.on('error', reject);
      child.on('exit', (code) => {
        clearInterval(poll);
        if (code !== 0 && code !== 4) return reject(new Error(`scan exited ${code}`));
        const r = JSON.parse(out);
        resolve({
          wallMs: Math.round(performance.now() - t0),
          scanMs: r.durationMs,
          candidates: r.candidates.length,
          filesVisited: r.stats?.filesVisited ?? null,
          directoriesVisited: r.stats?.directoriesVisited ?? null,
          peakRssMb: peakKb === null ? null : Math.round(peakKb / 1024),
        });
      });
    });

  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await runOnce());
  const median = (k) => {
    const v = runs
      .map((r) => r[k])
      .filter((x) => x !== null)
      .sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : null;
  };
  console.log(
    JSON.stringify(
      {
        environment: {
          node: process.version,
          platform: `${os.platform()} ${os.release()}`,
          arch: os.arch(),
          cpus: os.cpus().length,
        },
        fixture: MEDIA
          ? { mediaFiles: MEDIA, mode: 'media' }
          : { projects: PROJECTS, filesPerProject: FILES },
        runs,
        median: {
          wallMs: median('wallMs'),
          scanMs: median('scanMs'),
          peakRssMb: median('peakRssMb'),
        },
      },
      null,
      2,
    ),
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
