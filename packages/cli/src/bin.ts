import { runCli, type DashboardLauncher } from './program.ts';

declare const __DSA_VERSION__: string;
const version = typeof __DSA_VERSION__ === 'string' ? __DSA_VERSION__ : '0.0.0-dev';

// The dashboard launcher is wired in by the dashboard milestone (M04).
const launchDashboard: DashboardLauncher | undefined = undefined;

const handlers = new Set<() => void>();
process.on('SIGINT', () => {
  if (handlers.size === 0) process.exit(130);
  for (const h of [...handlers]) h();
});

const code = await runCli(
  process.argv,
  {
    stdout: process.stdout,
    stderr: process.stderr,
    stdin: process.stdin,
    env: process.env,
    onInterrupt: (h) => {
      handlers.add(h);
      return () => handlers.delete(h);
    },
  },
  { version, launchDashboard },
);
process.exitCode = code;
