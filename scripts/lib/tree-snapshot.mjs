// Complete, read-only listing of a folder tree, used by the acceptance harness to prove
// that a real cache was not modified. It only calls lstat/readdir: it never reads file
// contents, never follows symbolic links and never writes anything.
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * @param {string} dir
 * @param {{ maxEntries?: number }} [opts]
 * @returns {Promise<{ exists: boolean, truncated: boolean, entries: Map<string, string> }>}
 *   entries maps each relative path to "type size mtimeMs" ('' is the folder itself).
 */
export async function snapshotTree(dir, opts = {}) {
  const maxEntries = opts.maxEntries ?? 2_000_000;
  const entries = new Map();
  let truncated = false;
  const describe = (st) =>
    `${st.isDirectory() ? 'd' : st.isSymbolicLink() ? 'l' : st.isFile() ? 'f' : 'o'} ${
      st.isDirectory() ? 0 : st.size
    } ${Math.trunc(st.mtimeMs)}`;
  let rootStat;
  try {
    rootStat = await fs.lstat(dir);
  } catch {
    return { exists: false, truncated, entries };
  }
  entries.set('', describe(rootStat));
  if (!rootStat.isDirectory()) return { exists: true, truncated, entries };
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    let names;
    try {
      names = await fs.readdir(path.join(dir, rel));
    } catch (e) {
      entries.set(`${rel}/<unreadable>`, String(e.code ?? 'error'));
      continue;
    }
    for (const name of names) {
      if (entries.size >= maxEntries) {
        truncated = true;
        return { exists: true, truncated, entries };
      }
      const r = rel ? `${rel}/${name}` : name;
      let st;
      try {
        st = await fs.lstat(path.join(dir, r));
      } catch {
        entries.set(r, 'vanished');
        continue;
      }
      entries.set(r, describe(st));
      if (st.isDirectory()) stack.push(r);
    }
  }
  return { exists: true, truncated, entries };
}

/**
 * @param {{ exists: boolean, entries: Map<string, string> }} before
 * @param {{ exists: boolean, entries: Map<string, string> }} after
 */
export function diffSnapshots(before, after) {
  const added = [];
  const removed = [];
  const changed = [];
  for (const [k, v] of after.entries) {
    if (!before.entries.has(k)) added.push(k);
    else if (before.entries.get(k) !== v) changed.push(k);
  }
  for (const k of before.entries.keys()) if (!after.entries.has(k)) removed.push(k);
  return {
    same: before.exists === after.exists && !added.length && !removed.length && !changed.length,
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.sort(),
  };
}

/** One line for a report: counts and the first few differing paths. */
export function describeDiff(before, after, d) {
  const count = (s) => (s.exists ? `${s.entries.size} entries` : 'absent');
  if (d.same) return `${count(before)}, identical`;
  const sample = [
    ...d.added.map((p) => `+${p || '.'}`),
    ...d.removed.map((p) => `-${p || '.'}`),
    ...d.changed.map((p) => `~${p || '.'}`),
  ].slice(0, 5);
  return `${count(before)} → ${count(after)}; ${d.added.length} added, ${d.removed.length} removed, ${d.changed.length} changed: ${sample.join(', ')}`;
}
