import fs from 'node:fs/promises';
import path from 'node:path';

export default async function globalTeardown() {
  const file = path.resolve('tests/e2e/.state/env.json');
  const env = JSON.parse(await fs.readFile(file, 'utf8'));
  try {
    process.kill(env.pid, 'SIGINT');
  } catch {
    /* already gone */
  }
  await new Promise((r) => setTimeout(r, 300));
  await fs.rm(env.fixture, { recursive: true, force: true });
  await fs.rm(path.resolve('tests/e2e/.state'), { recursive: true, force: true });
}
