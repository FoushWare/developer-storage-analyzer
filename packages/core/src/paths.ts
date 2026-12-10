import path from 'node:path';

/** Expand a leading `~` using the provided home directory. */
export function expandHome(p: string, home: string): string {
  if (p === '~') return home;
  if (p.startsWith('~/')) return path.join(home, p.slice(2));
  return p;
}

/** Replace the home directory prefix with `~` for display / redacted logs. */
export function redactHome(p: string, home: string): string {
  if (p === home) return '~';
  if (p.startsWith(home + path.sep)) return '~' + p.slice(home.length);
  return p;
}

/**
 * Validate and normalise an absolute path coming from an untrusted source.
 * Rejects relative paths, NUL bytes and `..` traversal segments rather than resolving them.
 */
export function normalizeAbsolute(p: string): string {
  if (typeof p !== 'string' || p.length === 0 || p.length > 4096) throw new Error('Invalid path');
  if (p.includes('\0')) throw new Error('Path contains NUL byte');
  if (!path.isAbsolute(p)) throw new Error(`Path must be absolute: ${p}`);
  const segments = p.split(/[\\/]+/);
  if (segments.includes('..')) throw new Error('Path traversal segments are not allowed');
  const normalized = path.normalize(p);
  return normalized.length > 1 && normalized.endsWith(path.sep)
    ? normalized.slice(0, -1)
    : normalized;
}

/** True when `child` equals `parent` or is inside it (purely lexical, both normalised). */
export function isWithin(child: string, parent: string): boolean {
  if (child === parent) return true;
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function isStrictlyWithin(child: string, parent: string): boolean {
  return child !== parent && isWithin(child, parent);
}
