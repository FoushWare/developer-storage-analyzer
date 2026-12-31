import fs from 'node:fs/promises';
import path from 'node:path';

import type { Checkout } from '@dsa/contracts';
import { detectProject, isWithin } from '@dsa/core';
import { fingerprint, verifyTarget } from './guard.ts';
import type { PolicyOptions } from './policy.ts';

// Inspect metadata only. No repository config, hooks, credentials or remote calls.
export async function inspectCheckout(c: Checkout, policy: PolicyOptions, exclusions: string[]) {
  const root = c.root,
    home = policy.platform.homeDir;
  const reject = () => {
    throw new Error('Project boundary or contents unavailable');
  };
  const identity = await fingerprint(root);
  if (
    !identity ||
    identity.dev !== c.dev ||
    identity.ino !== c.ino ||
    identity.type !== 'directory' ||
    c.size === null ||
    !policy.platform.trashDir ||
    !isWithin(root, home) ||
    path.relative(home, root).split(path.sep).length < 2 ||
    path
      .relative(home, root)
      .split(path.sep)
      .some(
        (x) =>
          x.startsWith('.') || /^(Library|Applications|System|node_modules|vendor|Pods)$/i.test(x),
      ) ||
    (policy.allowedRoots ?? []).includes(root) ||
    exclusions.some((e) => isWithin(e, root) || isWithin(root, e)) ||
    (await fs.realpath(root)) !== path.join(await fs.realpath(home), path.relative(home, root)) ||
    !(await verifyTarget(root, identity, policy)).ok
  )
    return reject();
  // A package nested in a checkout is not a standalone checkout.
  for (let dir = path.dirname(root); dir !== home; dir = path.dirname(dir)) {
    if (dir === path.dirname(dir)) return reject();
    const ancestor = await fs.lstat(path.join(dir, '.git')).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    });
    if (ancestor) return reject();
  }
  const entries = await fs.readdir(root, { withFileTypes: true });
  const names = new Set(entries.filter((e) => e.isFile() || e.isDirectory()).map((e) => e.name));
  if (!detectProject(root, names) && !names.has('.git')) return reject();

  let branches = 0,
    stash = false;
  let count = 0;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const n of (await fs.readdir(dir)).sort()) {
      const p = path.join(dir, n),
        s = await fs.lstat(p);
      if (
        ++count > 500000 ||
        s.dev !== c.dev ||
        (!s.isDirectory() && !s.isFile() && !s.isSymbolicLink())
      )
        return reject();

      if (s.isDirectory()) stack.push(p);
      const rel = path.relative(root, p);
      if (s.isFile() && rel.startsWith('.git/refs/heads/')) branches++;
      if (rel === '.git/refs/stash' || rel === '.git/logs/refs/stash') stash = true;
      if (rel.startsWith('.git/') && s.isSymbolicLink()) return reject();
      if (n === '.git' && (dir !== root || !s.isDirectory())) return reject();
      if (dir === path.join(root, '.git') && ['worktrees', 'modules', 'commondir'].includes(n))
        return reject();
      if (n === '.gitmodules') return reject();
    }
  }
  if (!(await verifyTarget(root, identity, policy)).ok) return reject();
  return { branches, stash, count };
}
