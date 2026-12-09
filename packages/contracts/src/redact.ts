// Dependency-free so the dashboard can import it without bundling zod.

const USER_DIR = /(^|[\\/])(Users|home)([\\/])([^\\/]+)/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * Mask personal information in a path or free text: the home directory becomes `~`,
 * any other `/Users/<name>` or `/home/<name>` segment becomes `/Users/<user>`, and
 * e-mail addresses become `<email>`. Pure, so the CLI, server and dashboard share it.
 */
export function redactPath(text: string, home?: string | null): string {
  let out = text;
  if (home && home.length > 1) {
    const h = home.replace(/[\\/]+$/, '');
    out = out
      .split(h + '/')
      .join('~/')
      .split(h + '\\')
      .join('~\\');
    if (out === h) out = '~';
    out = out.replace(new RegExp(`${escapeRegExp(h)}(?=$|[\\s"',)])`, 'g'), '~');
  }
  return out.replace(USER_DIR, '$1$2$3<user>').replace(EMAIL, '<email>');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
