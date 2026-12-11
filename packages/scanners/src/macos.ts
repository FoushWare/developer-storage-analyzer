import path from 'node:path';
import fs from 'node:fs/promises';
import type { ScannerDefinition } from '@dsa/core';
import { probeLocations, type LocationSpec } from './helpers.ts';

export const xcodeScanner: ScannerDefinition = {
  id: 'xcode',
  name: 'Xcode & simulators',
  category: 'xcode',
  description: 'DerivedData, archives, device support files and simulator data.',
  platforms: ['darwin'],
  detection: 'Known locations under ~/Library/Developer.',
  permissions: 'Read access to ~/Library/Developer (no Full Disk Access needed).',
  riskPolicy:
    'DerivedData and simulator caches are low; device support medium; archives high (contain dSYMs needed to symbolicate crashes); simulator devices are handled only via `xcrun simctl delete unavailable`.',
  cleanupStrategy: 'Move to Trash; simulators via xcrun simctl.',
  regeneration:
    'DerivedData is rebuilt by Xcode; device support is re-copied when a device connects; archives cannot be regenerated.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing Xcode is not an error: nothing is reported.',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: 'Library/Developer/Xcode/DerivedData',
        displayName: 'Xcode DerivedData',
        risk: 'low',
        reason: 'Intermediate build products and indexes',
        regeneration: 'Rebuilt by Xcode on next build (first build will be slower)',
      },
      {
        path: 'Library/Developer/Xcode/iOS DeviceSupport',
        displayName: 'iOS DeviceSupport',
        risk: 'medium',
        reason: 'Debug symbols copied from connected devices',
        regeneration: 'Copied again when the device is next connected for debugging',
      },
      {
        path: 'Library/Developer/Xcode/watchOS DeviceSupport',
        displayName: 'watchOS DeviceSupport',
        risk: 'medium',
        reason: 'Debug symbols copied from connected devices',
        regeneration: 'Copied again when the device is next connected',
      },
      {
        path: 'Library/Developer/Xcode/tvOS DeviceSupport',
        displayName: 'tvOS DeviceSupport',
        risk: 'medium',
        reason: 'Debug symbols copied from connected devices',
        regeneration: 'Copied again when the device is next connected',
      },
      {
        path: 'Library/Developer/Xcode/visionOS DeviceSupport',
        displayName: 'visionOS DeviceSupport',
        risk: 'medium',
        reason: 'Debug symbols copied from connected devices',
        regeneration: 'Copied again when the device is next connected',
      },
      {
        path: 'Library/Developer/Xcode/UserData/Previews',
        displayName: 'SwiftUI Previews data',
        risk: 'low',
        reason: 'Build products and simulators used by Xcode Previews',
        regeneration: 'Rebuilt the next time a preview runs',
      },
      {
        path: 'Library/Logs/CoreSimulator',
        displayName: 'Simulator logs',
        risk: 'low',
        reason: 'CoreSimulator log files',
        regeneration: 'Not needed; new logs are written as simulators run',
      },
      {
        path: 'Library/Developer/Xcode/Archives',
        displayName: 'Xcode Archives',
        risk: 'high',
        reason: 'App archives including dSYMs used to symbolicate crash reports',
        regeneration: 'Cannot be regenerated for already-shipped builds',
        safetyNotes: ['Keep archives for any build distributed to users'],
      },
      {
        path: 'Library/Developer/CoreSimulator/Caches',
        displayName: 'Simulator caches',
        risk: 'low',
        reason: 'CoreSimulator dyld and runtime caches',
        regeneration: 'Recreated by the simulator',
      },
      {
        path: 'Library/Developer/CoreSimulator/Devices',
        displayName: 'Unavailable simulators',
        risk: 'medium',
        reason:
          'Simulator devices; only devices for runtimes that are no longer installed are removed',
        regeneration: 'Create simulators again in Xcode if needed',
        method: 'none',
        native: {
          tool: 'xcrun',
          command: {
            adapterId: 'simctl-delete-unavailable',
            preview: 'xcrun simctl delete unavailable',
            description: 'Delete simulators whose runtime is no longer available',
          },
        },
        safetyNotes: [
          'Size shown is all simulator devices; only unavailable ones are removed, so actual recovery is usually smaller',
        ],
      },
    ]);
  },
};

export const homebrewScanner: ScannerDefinition = {
  id: 'homebrew',
  name: 'Homebrew cache',
  category: 'homebrew',
  description: 'Downloaded bottles and source archives in the Homebrew cache.',
  platforms: ['darwin', 'linux'],
  detection: 'Known Homebrew cache location (~/Library/Caches/Homebrew).',
  permissions: 'Read access to ~/Library/Caches.',
  riskPolicy: 'Low risk: downloads only, installed packages are untouched.',
  cleanupStrategy: '`brew cleanup -s` when brew is installed; otherwise move to Trash.',
  regeneration: 'Re-downloaded by brew install/upgrade when needed.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing Homebrew is not an error.',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: ctx.platform.platform === 'darwin' ? 'Library/Caches/Homebrew' : '.cache/Homebrew',
        displayName: 'Homebrew download cache',
        risk: 'low',
        reason: 'Downloaded bottles and source tarballs',
        regeneration: 'Re-downloaded on demand',
        native: {
          tool: 'brew',
          command: {
            adapterId: 'brew-cleanup',
            preview: 'brew cleanup -s',
            description: 'Let Homebrew scrub its download cache',
          },
        },
      },
    ]);
  },
};

export const ideScanner: ScannerDefinition = {
  id: 'ide-caches',
  name: 'IDE & editor caches',
  category: 'ide',
  description:
    'VS Code (and Insiders) / Cursor / Windsurf / VSCodium, Zed, Sublime Text, JetBrains and Android Studio caches. Editor workspace state is reported as high risk.',
  platforms: ['darwin', 'linux'],
  detection: 'Known Application Support / ~/.config and Caches / ~/.cache sub-folders.',
  permissions: 'Read access to ~/Library (macOS) or ~/.config and ~/.cache (Linux).',
  riskPolicy:
    'Cache folders are low; workspaceStorage (per-workspace editor state, local history) is high; settings and extensions are never candidates.',
  cleanupStrategy: 'Move to Trash. Quit the editor first.',
  regeneration:
    'Caches are recreated on next launch; workspace state (open tabs, local history) is lost.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing editors are skipped.',
  async scan(ctx) {
    const darwin = ctx.platform.platform === 'darwin';
    const appDir = (app: string) =>
      darwin ? `Library/Application Support/${app}` : `.config/${app}`;
    const specs: LocationSpec[] = [];
    for (const app of ['Code', 'Code - Insiders', 'Cursor', 'Windsurf', 'VSCodium']) {
      for (const sub of ['Cache', 'CachedData', 'CachedExtensionVSIXs', 'Code Cache', 'GPUCache']) {
        specs.push({
          path: `${appDir(app)}/${sub}`,
          displayName: `${app} ${sub}`,
          risk: 'low' as const,
          reason: `${app} disposable cache`,
          regeneration: `Recreated by ${app} on next launch`,
          safetyNotes: [`Quit ${app} before cleaning`],
        });
      }
      specs.push({
        path: `${appDir(app)}/User/workspaceStorage`,
        displayName: `${app} workspaceStorage`,
        risk: 'high' as const,
        reason: 'Per-workspace editor state, including local history and extension data',
        regeneration:
          'Not regenerable: open editors, local file history and some extension state are lost',
        safetyNotes: ['Contains editor state, not just cache'],
      });
    }
    const editorCache = (p: string, app: string): LocationSpec => ({
      path: p,
      displayName: `${app} cache`,
      risk: 'low',
      reason: `${app} disposable cache`,
      regeneration: `Recreated by ${app} on next launch`,
      safetyNotes: [`Quit ${app} before cleaning`],
    });
    specs.push(
      editorCache(darwin ? 'Library/Caches/Zed' : '.cache/zed', 'Zed'),
      editorCache(
        darwin ? 'Library/Caches/com.sublimetext.4' : '.cache/sublime-text',
        'Sublime Text',
      ),
    );
    if (darwin)
      specs.push({
        path: 'Library/Logs/JetBrains',
        displayName: 'JetBrains logs',
        risk: 'low',
        reason: 'JetBrains IDE log files',
        regeneration: 'Not needed; new logs are written as you use the IDE',
      });
    const out = await probeLocations(ctx, specs);
    // One candidate per IDE version: JetBrains IDEs and Android Studio (stored under Google/).
    for (const [rel, vendor, filter] of [
      [darwin ? 'Library/Caches/JetBrains' : '.cache/JetBrains', 'JetBrains', null],
      [darwin ? 'Library/Caches/Google' : '.cache/Google', 'Android Studio', /^AndroidStudio/],
    ] as const) {
      const root = ctx.home(rel);
      if ((await ctx.exists(root)) !== 'directory') continue;
      let names: string[];
      try {
        names = await fs.readdir(root);
      } catch {
        ctx.warn({
          code: 'permission-denied',
          message: `Cannot list ${vendor} caches`,
          path: root,
        });
        continue;
      }
      for (const name of names) {
        if (filter && !filter.test(name)) continue;
        out.push(
          ...(await probeLocations(ctx, [
            {
              path: path.join(root, name),
              displayName: vendor === 'JetBrains' ? `JetBrains ${name} cache` : `${name} cache`,
              risk: 'low',
              reason: `${vendor === 'JetBrains' ? 'JetBrains IDE' : 'Android Studio'} caches and indexes`,
              regeneration: 'Re-indexed by the IDE on next launch',
              safetyNotes: ['Quit the IDE before cleaning'],
            },
          ])),
        );
      }
    }
    return out;
  },
};

export const androidScanner: ScannerDefinition = {
  id: 'android',
  name: 'Android tooling',
  category: 'android',
  description: 'Android SDK system images, emulator AVDs and build caches.',
  platforms: ['darwin', 'linux'],
  detection: 'Known Android SDK and ~/.android locations.',
  permissions: 'Read access to the home directory.',
  riskPolicy: 'Build cache low; system images medium; AVDs high (emulator user data).',
  cleanupStrategy:
    'Move to Trash. Prefer Android Studio’s SDK Manager / Device Manager for removal.',
  regeneration: 'System images re-downloadable via sdkmanager; AVD data is not regenerable.',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing SDK skipped.',
  async scan(ctx) {
    const sdk = ctx.platform.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk';
    return probeLocations(ctx, [
      {
        path: '.android/cache',
        displayName: 'Android cache',
        risk: 'low',
        reason: 'Android tooling cache',
        regeneration: 'Recreated automatically',
      },
      {
        path: '.android/build-cache',
        displayName: 'Android build cache',
        risk: 'low',
        reason: 'Android Gradle plugin build cache',
        regeneration: 'Recreated on next build',
      },
      {
        path: `${sdk}/system-images`,
        displayName: 'Android system images',
        risk: 'medium',
        reason: 'Emulator system images',
        regeneration: 'Re-download with sdkmanager / Android Studio',
      },
      {
        path: '.android/avd',
        displayName: 'Android virtual devices',
        risk: 'high',
        reason: 'Emulator disks including installed apps and data',
        regeneration: 'Not regenerable: emulator data is lost',
        safetyNotes: ['Contains emulator user data'],
      },
    ]);
  },
};
