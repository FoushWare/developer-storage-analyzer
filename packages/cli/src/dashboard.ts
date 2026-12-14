import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, windowsExplorer } from '@dsa/server';
import { createCommandRunner } from '@dsa/core';
import type { DashboardLauncher } from './program.ts';

function findAssets(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.DSA_ASSETS_DIR,
    path.join(here, 'dashboard'),
    path.resolve(here, '../../../apps/dashboard/dist'),
  ].filter(Boolean) as string[];
  for (const c of candidates)
    if (fs.existsSync(path.join(c, 'index.html'))) return fs.realpathSync(c);
  return null;
}

export const launchDashboard: DashboardLauncher = async (
  app,
  { port, open, io, signal, presentation },
) => {
  const assetsDir = findAssets();
  const server = await startServer({ app, port, assetsDir, presentation });
  const launch = server.createLaunchUrl();
  io.stdout.write(`Developer Storage Analyzer dashboard running at ${server.url}\n`);
  io.stdout.write(`Open this one-time link to sign in: ${launch}\n`);
  if (server.port !== port && port !== 0)
    io.stderr.write(`Port ${port} was busy; using ${server.port} instead.\n`);
  if (!assetsDir) io.stderr.write('Dashboard assets were not found; only the API is available.\n');
  io.stderr.write('Press Ctrl-C to stop. The server only listens on 127.0.0.1.\n');
  // Say what the automatic scan will read before the browser opens and starts it.
  try {
    const plan = await app.launchPlan();
    io.stdout.write(launchPlanText(plan, app.platform.homeDir));
  } catch {
    /* the dashboard still says it on the Overview */
  }
  if (open) {
    const runner = createCommandRunner(io.env);
    const win = app.platform.platform === 'win32';
    const opener =
      app.platform.platform === 'darwin'
        ? '/usr/bin/open'
        : win
          ? windowsExplorer(io.env) // opens the URL in the default browser; argv, no shell
          : await runner.which('xdg-open');
    if (opener) {
      const r = await runner.run(opener, [launch], { timeoutMs: 10_000 });
      // explorer.exe exits with 1 even when it worked.
      if (win ? r.exitCode === null || r.timedOut : r.exitCode !== 0)
        io.stderr.write('Could not open a browser automatically; use the link above.\n');
    }
  }
  await new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  io.stderr.write('Shutting down…\n');
  await server.close();
  return 0;
};

/** The launch scan's scope, in plain words, for the terminal. */
export function launchPlanText(
  plan: { enabled: boolean; mode: 'full' | 'developer'; roots: string[]; mediaRoots: string[] },
  home: string,
): string {
  if (!plan.enabled)
    return 'Automatic scan on launch is off. Start a scan from the dashboard when you want one.\n';
  const tilde = (p: string) =>
    p === home || p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p;
  const lines = [
    plan.mode === 'full'
      ? 'When the dashboard opens it runs a read-only full storage scan:'
      : 'When the dashboard opens it runs a read-only developer storage scan:',
    `  - developer storage: ${plan.roots.length ? plan.roots.map(tilde).join(', ') : 'no project folders found'}, plus the standard tool and cache locations`,
  ];
  if (plan.mode === 'full')
    lines.push(
      `  - large media and personal files (videos, recordings, photos, audio, documents, archives, installers) in ${plan.mediaRoots.length ? plan.mediaRoots.map(tilde).join(', ') : 'no media folders found'}`,
      '  The scan reads file names and sizes only. macOS may ask once before folders such as Desktop, Documents or Downloads can be read; you can decline.',
    );
  lines.push(
    '  Nothing is selected or deleted automatically. Change this in Settings > Automatic scan.',
  );
  return lines.join('\n') + '\n';
}
