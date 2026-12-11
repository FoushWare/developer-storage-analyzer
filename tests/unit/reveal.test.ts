import { describe, expect, it } from 'vitest';
import type { CommandResult, CommandRunner } from '@dsa/core';
import { fileUri, revealPath, revealSupport } from '@dsa/server';

function runner(
  tools: Record<string, Partial<CommandResult>>,
): CommandRunner & { calls: Array<{ file: string; args: string[] }> } {
  const calls: Array<{ file: string; args: string[] }> = [];
  return {
    calls,
    async which(tool) {
      return tools[tool] ? `/usr/bin/${tool}` : null;
    },
    async run(file, args) {
      calls.push({ file, args: [...args] });
      const key = Object.keys(tools).find((t) => file.endsWith(t));
      if (!key) return { exitCode: 127, stdout: '', stderr: 'not found', timedOut: false };
      return { exitCode: 0, stdout: '', stderr: '', timedOut: false, ...tools[key] };
    },
  };
}

describe('revealPath (read-only, argv only)', () => {
  it('macOS: open -R with the path as one argument', async () => {
    const r = runner({ open: {} });
    const target = '/Users/me/Projects/a b; rm -rf ~/node_modules';
    expect(await revealPath('darwin', target, r)).toEqual({ ok: true });
    expect(r.calls).toEqual([{ file: '/usr/bin/open', args: ['-R', target] }]);
  });

  it('macOS: reports a failed open', async () => {
    const r = runner({ open: { exitCode: 1 } });
    expect(await revealPath('darwin', '/Users/me/x', r)).toMatchObject({
      ok: false,
      code: 'reveal-failed',
    });
  });

  it('Windows: explorer.exe /select from SystemRoot, success despite exit code 1', async () => {
    const r = runner({ 'explorer.exe': { exitCode: 1 } });
    const target = 'C:\\Users\\me\\Projects\\web app\\node_modules';
    expect(await revealPath('win32', target, r, { SystemRoot: 'C:\\Windows' })).toEqual({
      ok: true,
    });
    expect(r.calls).toEqual([{ file: 'C:\\Windows\\explorer.exe', args: [`/select,${target}`] }]);
  });

  it('Windows: refuses quotes, control characters and relative paths without running anything', async () => {
    const r = runner({ 'explorer.exe': {} });
    for (const bad of ['C:\\a"\\b', 'C:\\a\nb', 'relative\\path'])
      expect(await revealPath('win32', bad, r)).toMatchObject({ ok: false, code: 'invalid-path' });
    expect(r.calls).toHaveLength(0);
  });

  it('Windows: ignores an unsafe SystemRoot', async () => {
    const r = runner({ 'explorer.exe': {} });
    await revealPath('win32', 'C:\\x', r, { SystemRoot: 'evil"dir' });
    expect(r.calls[0]!.file).toBe('C:\\Windows\\explorer.exe');
  });

  it('Linux: freedesktop ShowItems over D-Bus with an encoded file URI', async () => {
    const r = runner({ 'dbus-send': {}, 'xdg-open': {} });
    expect(await revealPath('linux', '/home/me/a,b c/target', r)).toEqual({ ok: true });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]!.args).toContain('org.freedesktop.FileManager1.ShowItems');
    expect(r.calls[0]!.args).toContain('array:string:file:///home/me/a%2Cb%20c/target');
  });

  it('Linux: falls back to opening the containing folder, never the item', async () => {
    const r = runner({ 'dbus-send': { exitCode: 1 }, 'xdg-open': {} });
    expect(await revealPath('linux', '/home/me/p/build.sh', r)).toEqual({ ok: true });
    expect(r.calls[1]).toEqual({ file: '/usr/bin/xdg-open', args: ['/home/me/p'] });
  });

  it('Linux: fails cleanly when no file manager tool exists', async () => {
    const r = runner({});
    expect(await revealPath('linux', '/home/me/x', r)).toMatchObject({ ok: false });
    expect((await revealSupport('linux', r)).supported).toBe(false);
  });

  it('refuses control characters on every platform', async () => {
    const r = runner({ open: {}, 'dbus-send': {} });
    for (const p of ['darwin', 'linux'] as const)
      expect(await revealPath(p, '/tmp/a\u0007b', r)).toMatchObject({ code: 'invalid-path' });
    expect(r.calls).toHaveLength(0);
  });

  it('fileUri percent-encodes characters dbus-send would split on', () => {
    expect(fileUri('/x/a,b')).toBe('file:///x/a%2Cb');
  });
});
