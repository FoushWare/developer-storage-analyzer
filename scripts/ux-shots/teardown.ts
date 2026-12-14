import fs from 'node:fs/promises';
import path from 'node:path';

export default async function teardown() {
  const dir = path.resolve('scripts/ux-shots/.state');
  const env = JSON.parse(await fs.readFile(path.join(dir, 'env.json'), 'utf8'));
  try {
    process.kill(env.pid, 'SIGINT');
  } catch {
    /* gone */
  }
  await new Promise((r) => setTimeout(r, 300));
  if (!process.env.SHOTS_KEEP) await fs.rm(env.fixture, { recursive: true, force: true });
  await fs.rm(dir, { recursive: true, force: true });
}
