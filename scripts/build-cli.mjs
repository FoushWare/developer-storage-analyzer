// Bundles the CLI and all internal workspace packages into a single ESM file
// in dist/package (the publishable npm package), then copies dashboard assets.
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = path.join(root, 'packages', 'cli');
const out = path.join(root, 'dist', 'package');
const meta = JSON.parse(await fs.readFile(path.join(root, 'release', 'package.json'), 'utf8'));

await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(path.join(out, 'dist'), { recursive: true });

await build({
  entryPoints: [path.join(pkgDir, 'src', 'bin.ts')],
  outfile: path.join(out, 'dist', 'cli.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22.12',
  minify: false,
  sourcemap: false,
  legalComments: 'eof',
  banner: {
    js: '#!/usr/bin/env node\nimport { createRequire as __dsaCreateRequire } from "node:module";\nconst require = __dsaCreateRequire(import.meta.url);',
  },
  define: { __DSA_VERSION__: JSON.stringify(meta.version) },
  logLevel: 'warning',
});
await fs.chmod(path.join(out, 'dist', 'cli.js'), 0o755);

const dashboard = path.join(root, 'apps', 'dashboard', 'dist');
try {
  await fs.cp(dashboard, path.join(out, 'dist', 'dashboard'), { recursive: true });
} catch {
  console.warn('dashboard assets not found; run `pnpm build:dashboard` first');
}

await fs.writeFile(path.join(out, 'package.json'), JSON.stringify(meta, null, 2) + '\n');
for (const f of ['README.md', 'LICENSE', 'CHANGELOG.md']) {
  await fs.copyFile(path.join(root, f), path.join(out, f)).catch(() => undefined);
}
console.log(`built ${path.relative(root, out)} (version ${meta.version})`);
