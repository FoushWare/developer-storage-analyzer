import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ScanResult } from '@dsa/contracts';
import { runScan } from '@dsa/core';
import { createSafetyPolicy } from '@dsa/safety';
import { createDefaultRegistry } from '@dsa/scanners';
import { createFixture, fakeRunner, write, type Fixture } from '../helpers/fixtures.ts';

// Scanner coverage for every developer role (#79–#85): mobile, more languages,
// browser/test tools, DevOps, AI/ML, design and editors.

let fx: Fixture;
afterEach(async () => fx?.cleanup());

const scan = () =>
  runScan({
    registry: createDefaultRegistry(),
    policy: createSafetyPolicy({ platform: fx.platform, allowedRoots: [fx.projects] }),
    platform: fx.platform,
    runner: fakeRunner({}),
    toolVersion: 'test',
    roots: [fx.projects],
    exclusions: fx.platform.defaultExclusions(),
  });

function finder(r: ScanResult) {
  return (abs: string) => {
    const c = r.candidates.find((x) => x.path === abs);
    if (!c) throw new Error(`no candidate for ${abs}`);
    return c;
  };
}

describe('known-location coverage on macOS', () => {
  it('finds mobile, language, test-tool, DevOps, AI, design and editor caches with the right risk', async () => {
    fx = await createFixture({ platform: 'darwin' });
    const h = (...s: string[]) => path.join(fx.home, ...s);
    const expected: Array<[string, string, string]> = [
      // [relative path, category, risk]
      ['Library/Caches/CocoaPods', 'mobile', 'low'],
      ['Library/Caches/org.swift.swiftpm', 'mobile', 'low'],
      ['.pub-cache/hosted', 'mobile', 'low'],
      ['Library/Developer/Xcode/tvOS DeviceSupport', 'xcode', 'medium'],
      ['Library/Developer/Xcode/UserData/Previews', 'xcode', 'low'],
      ['Library/Caches/composer', 'languages', 'low'],
      ['.nuget/packages', 'languages', 'medium'],
      ['miniconda3/pkgs', 'languages', 'medium'],
      ['Library/Caches/deno', 'languages', 'low'],
      ['Library/Caches/Coursier', 'languages', 'low'],
      ['Library/Caches/ccache', 'languages', 'low'],
      ['Library/Caches/ms-playwright', 'test-tools', 'low'],
      ['Library/Caches/Cypress', 'test-tools', 'low'],
      ['.cache/puppeteer', 'test-tools', 'low'],
      ['.terraform.d/plugin-cache', 'devops', 'low'],
      ['Library/Caches/helm', 'devops', 'low'],
      ['.vagrant.d/boxes', 'devops', 'medium'],
      ['.colima', 'devops', 'high'],
      ['.cache/torch', 'ai', 'high'],
      ['.cache/whisper', 'ai', 'high'],
      ['Library/Application Support/Adobe/Common/Media Cache Files', 'design', 'low'],
      ['Library/Caches/com.figma.Desktop', 'design', 'low'],
      ['Movies/CacheClip', 'design', 'low'],
      ['Library/Caches/Zed', 'ide', 'low'],
      ['Library/Caches/Google/AndroidStudio2025.1', 'ide', 'low'],
      ['Library/Application Support/Code - Insiders/CachedData', 'ide', 'low'],
    ];
    for (const [rel] of expected) await write(h(rel, 'blob'), 2048);
    const r = await scan();
    const by = finder(r);
    for (const [rel, category, risk] of expected) {
      const c = by(h(rel));
      expect(c.category, rel).toBe(category);
      expect(c.risk, rel).toBe(risk);
    }
    // VMs are report-only, never selectable.
    expect(by(h('.colima')).cleanup.method).toBe('none');
    expect(by(h('.colima')).selectedByDefault).toBe(false);
    // Model weights are never preselected.
    expect(by(h('.cache/torch')).selectedByDefault).toBe(false);
  });

  it('does not report Android Studio folders that are not caches', async () => {
    fx = await createFixture({ platform: 'darwin' });
    await write(path.join(fx.home, 'Library/Caches/Google/Chrome/blob'), 10);
    const r = await scan();
    expect(r.candidates.some((c) => c.path?.includes('Google/Chrome'))).toBe(false);
  });
});

describe('known-location coverage on Linux', () => {
  it('uses XDG paths for editors, Android and caches', async () => {
    fx = await createFixture({ platform: 'linux' });
    const h = (...s: string[]) => path.join(fx.home, ...s);
    const rels = [
      '.config/Code/Cache',
      '.cache/JetBrains/IntelliJIdea2025.2',
      'Android/Sdk/system-images',
      '.cache/composer',
      '.cache/ms-playwright',
      '.cache/helm',
      '.local/share/containers/storage',
    ];
    for (const rel of rels) await write(h(rel, 'blob'), 1024);
    const r = await scan();
    const by = finder(r);
    for (const rel of rels) expect(by(h(rel)).path).toBe(h(rel));
    expect(by(h('.local/share/containers/storage')).cleanup.method).toBe('none');
  });
});

describe('project folders for more ecosystems', () => {
  it('detects build folders beside their marker files only', async () => {
    fx = await createFixture({ platform: 'darwin' });
    const p = (...s: string[]) => path.join(fx.projects, ...s);
    // .NET
    await write(p('api', 'Api.csproj'), '<Project/>');
    await write(p('api', 'bin', 'Debug', 'Api.dll'), 100);
    await write(p('api', 'obj', 'project.assets.json'), 100);
    // PHP
    await write(p('shop', 'composer.json'), '{}');
    await write(p('shop', 'composer.lock'), '{}');
    await write(p('shop', '.gitignore'), '/vendor/\n');
    await write(p('shop', 'vendor', 'autoload.php'), 100);
    // Flutter
    await write(p('app', 'pubspec.yaml'), 'name: app');
    await write(p('app', '.dart_tool', 'package_config.json'), 100);
    await write(p('app', 'build', 'app.apk'), 100);
    // Swift package
    await write(p('kit', 'Package.swift'), '// swift-tools-version:5.9');
    await write(p('kit', '.build', 'debug', 'x.o'), 100);
    // Terraform
    await write(p('infra', 'main.tf'), 'terraform {}');
    await write(p('infra', '.terraform', 'providers', 'x'), 100);
    // Vagrant
    await write(p('vm', 'Vagrantfile'), 'Vagrant.configure("2")');
    await write(p('vm', '.vagrant', 'machines', 'x'), 100);
    // Elixir, Zig, CMake
    await write(p('ex', 'mix.exs'), 'defmodule X do end');
    await write(p('ex', '_build', 'dev', 'x'), 100);
    await write(p('zz', 'build.zig'), '');
    await write(p('zz', '.zig-cache', 'x'), 100);
    await write(p('cc', 'CMakeLists.txt'), 'project(x)');
    await write(p('cc', 'build', 'CMakeCache.txt'), 'x');
    await write(p('cc', 'cmake-build-debug', 'x.o'), 100);
    // Astro
    await write(p('site', 'package.json'), '{}');
    await write(p('site', 'astro.config.mjs'), 'export default {}');
    await write(p('site', '.astro', 'types.d.ts'), 100);
    // A plain folder named bin without a .NET project stays untouched.
    await write(p('tools', 'package.json'), '{}');
    await write(p('tools', 'bin', 'cli.js'), 100);

    const r = await scan();
    const by = finder(r);
    expect(by(p('api', 'bin')).category).toBe('languages');
    expect(by(p('api', 'obj')).risk).toBe('low');
    expect(by(p('shop', 'vendor')).risk).toBe('low');
    expect(by(p('app', '.dart_tool')).category).toBe('mobile');
    expect(by(p('app', 'build')).category).toBe('mobile');
    expect(by(p('kit', '.build')).risk).toBe('low');
    expect(by(p('infra', '.terraform')).risk).toBe('medium');
    expect(by(p('vm', '.vagrant')).cleanup.method).toBe('none');
    expect(by(p('ex', '_build')).risk).toBe('low');
    expect(by(p('zz', '.zig-cache')).risk).toBe('low');
    expect(by(p('cc', 'build')).risk).toBe('low');
    expect(by(p('cc', 'cmake-build-debug')).risk).toBe('low');
    expect(by(p('site', '.astro')).risk).toBe('low');
    expect(r.candidates.some((c) => c.path === p('tools', 'bin'))).toBe(false);
  });

  it('keeps a committed vendor/ folder at medium risk', async () => {
    fx = await createFixture({ platform: 'darwin' });
    const p = (...s: string[]) => path.join(fx.projects, ...s);
    await write(p('legacy', 'composer.json'), '{}');
    await write(p('legacy', 'composer.lock'), '{}');
    await write(p('legacy', 'vendor', 'autoload.php'), 100);
    const r = await scan();
    expect(finder(r)(p('legacy', 'vendor')).risk).toBe('medium');
  });
});
