import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Platform } from '@dsa/contracts';
import type { CommandRunner } from '@dsa/core';

/**
 * Read-only "reveal in file manager": opens the folder that contains a path with the
 * item selected. It never opens, runs or changes the item itself. Each platform maps
 * to a fixed program and an argument vector; the path is always one argv element and
 * no shell is involved. Callers must validate the path (absolute, canonical, known to
 * the scan or the read-only explorer) before calling `revealPath`.
 */

export type RevealOutcome =
  | { ok: true }
  | { ok: false; code: 'unsupported' | 'invalid-path' | 'reveal-failed'; message: string };

const TIMEOUT_MS = 10_000;

// Quotes and control characters cannot appear in a real Windows path and would change
// how explorer.exe splits its command line, so they are refused outright.
// eslint-disable-next-line no-control-regex
const WINDOWS_UNSAFE = /["\u0000-\u001f]/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f]/;

/** Which program reveals items on this platform (used for the button label and support flag). */
export async function revealSupport(
  platform: Platform,
  runner: CommandRunner,
): Promise<{ supported: boolean }> {
  if (platform === 'darwin' || platform === 'win32') return { supported: true };
  if (platform === 'linux') {
    const [dbus, xdg] = await Promise.all([runner.which('dbus-send'), runner.which('xdg-open')]);
    return { supported: Boolean(dbus || xdg) };
  }
  return { supported: false };
}

/** `file://` URI for the freedesktop D-Bus call. dbus-send splits array items on commas. */
export function fileUri(p: string): string {
  return pathToFileURL(p).href.replace(/,/g, '%2C');
}

export function windowsExplorer(env: NodeJS.ProcessEnv): string {
  const root = env.SystemRoot ?? env.windir ?? 'C:\\Windows';
  return path.win32.isAbsolute(root) && !WINDOWS_UNSAFE.test(root)
    ? path.win32.join(root, 'explorer.exe')
    : 'C:\\Windows\\explorer.exe';
}

export async function revealPath(
  platform: Platform,
  target: string,
  runner: CommandRunner,
  env: NodeJS.ProcessEnv = process.env,
): Promise<RevealOutcome> {
  if (CONTROL.test(target)) return { ok: false, code: 'invalid-path', message: 'Invalid path' };

  if (platform === 'darwin') {
    const r = await runner.run('/usr/bin/open', ['-R', target], { timeoutMs: TIMEOUT_MS });
    return r.exitCode === 0
      ? { ok: true }
      : { ok: false, code: 'reveal-failed', message: 'Could not reveal in Finder' };
  }

  if (platform === 'win32') {
    if (WINDOWS_UNSAFE.test(target) || !path.win32.isAbsolute(target))
      return { ok: false, code: 'invalid-path', message: 'Invalid path' };
    // explorer.exe exits with 1 even when it worked; only a spawn failure or timeout is an error.
    const r = await runner.run(windowsExplorer(env), [`/select,${target}`], {
      timeoutMs: TIMEOUT_MS,
    });
    return r.exitCode !== null && !r.timedOut
      ? { ok: true }
      : { ok: false, code: 'reveal-failed', message: 'Could not show in File Explorer' };
  }

  if (platform === 'linux') {
    const dbus = await runner.which('dbus-send');
    if (dbus) {
      const r = await runner.run(
        dbus,
        [
          '--session',
          '--print-reply',
          '--dest=org.freedesktop.FileManager1',
          '--type=method_call',
          '/org/freedesktop/FileManager1',
          'org.freedesktop.FileManager1.ShowItems',
          `array:string:${fileUri(target)}`,
          'string:',
        ],
        { timeoutMs: TIMEOUT_MS },
      );
      if (r.exitCode === 0) return { ok: true };
    }
    // Fallback: open the containing folder (never the item, which could launch it).
    const xdg = await runner.which('xdg-open');
    if (xdg) {
      const r = await runner.run(xdg, [path.dirname(target)], { timeoutMs: TIMEOUT_MS });
      if (r.exitCode === 0) return { ok: true };
    }
    return { ok: false, code: 'reveal-failed', message: 'Could not open the file manager' };
  }

  return { ok: false, code: 'unsupported', message: 'Reveal is not available on this platform' };
}

/**
 * "Open with default app" for a personal media file or document (#105). The caller has
 * already checked that the file is a media item of the latest scan and that its kind may
 * be opened (never installers, archives, scripts or apps). One argv element, no shell.
 */
export async function openWithDefaultApp(
  platform: Platform,
  target: string,
  runner: CommandRunner,
): Promise<RevealOutcome> {
  if (CONTROL.test(target) || !path.isAbsolute(target))
    return { ok: false, code: 'invalid-path', message: 'Invalid path' };
  if (platform === 'darwin') {
    const r = await runner.run('/usr/bin/open', [target], { timeoutMs: TIMEOUT_MS });
    return r.exitCode === 0
      ? { ok: true }
      : { ok: false, code: 'reveal-failed', message: 'Could not open the file' };
  }
  if (platform === 'linux') {
    const xdg = await runner.which('xdg-open');
    if (xdg) {
      const r = await runner.run(xdg, [target], { timeoutMs: TIMEOUT_MS });
      if (r.exitCode === 0) return { ok: true };
    }
    return { ok: false, code: 'reveal-failed', message: 'Could not open the file' };
  }
  return { ok: false, code: 'unsupported', message: 'Opening files is not available here' };
}
