import type { ScannerDefinition } from '@dsa/core';
import { besideMarker, isGitIgnored, probeLocations, userCache } from './helpers.ts';

/** CocoaPods, Carthage, Swift Package Manager, Flutter/Dart and Expo storage (#79). */
export const mobileScanner: ScannerDefinition = {
  id: 'mobile-tooling',
  name: 'Mobile tooling',
  category: 'mobile',
  description:
    'CocoaPods, Carthage, Swift Package Manager, Flutter/Dart and Expo caches, plus Pods/, .build, .dart_tool and Flutter build folders inside projects.',
  platforms: ['darwin', 'linux'],
  detection:
    'Known cache locations; project traversal for folders beside Podfile.lock, Package.swift, pubspec.yaml or app.json.',
  permissions: 'Read access to the home directory and scan roots.',
  riskPolicy:
    'Download caches and project build folders are low. Pods/ is low only when Git-ignored, otherwise medium. CocoaPods spec repositories are medium.',
  cleanupStrategy: 'Move to Trash.',
  regeneration:
    'pod install, swift package resolve, flutter pub get / flutter build, or the next Expo start re-create everything (network needed).',
  cancellation: 'Abort checked between locations and per directory.',
  errorHandling: 'Missing tools are skipped; permission errors become warnings.',
  async scan(ctx) {
    return probeLocations(ctx, [
      {
        path: userCache(ctx, 'CocoaPods', 'CocoaPods'),
        displayName: 'CocoaPods download cache',
        risk: 'low',
        reason: 'Downloaded pod sources',
        regeneration: 'Re-downloaded by pod install',
      },
      {
        path: '.cocoapods/repos',
        displayName: 'CocoaPods spec repositories',
        risk: 'medium',
        reason: 'Cloned pod spec repositories (the CDN is used by default today)',
        regeneration: 'pod repo update',
        safetyNotes: ['Private spec repos must be added again with pod repo add'],
      },
      {
        path: userCache(ctx, 'org.carthage.CarthageKit', 'org.carthage.CarthageKit'),
        displayName: 'Carthage cache',
        risk: 'low',
        reason: 'Carthage dependency and binary cache',
        regeneration: 'Re-downloaded by carthage bootstrap',
      },
      {
        path: userCache(ctx, 'org.swift.swiftpm', 'org.swift.swiftpm'),
        displayName: 'Swift Package Manager cache',
        risk: 'low',
        reason: 'Cloned package repositories and manifests',
        regeneration: 'Re-fetched by swift package resolve / Xcode',
      },
      {
        path: '.pub-cache/hosted',
        displayName: 'Dart/Flutter pub cache (hosted)',
        risk: 'low',
        reason: 'Downloaded pub.dev packages',
        regeneration: 'flutter pub get / dart pub get',
        safetyNotes: ['Globally activated tools (dart pub global) may need re-activation'],
      },
      {
        path: '.pub-cache/git',
        displayName: 'Dart/Flutter pub cache (git)',
        risk: 'low',
        reason: 'Git dependencies cloned by pub',
        regeneration: 'flutter pub get / dart pub get',
      },
      {
        path: '.expo',
        displayName: 'Expo CLI cache',
        risk: 'low',
        reason: 'Expo CLI caches and downloaded Expo Go builds',
        regeneration: 'Recreated by the next expo command',
        safetyNotes: ['You may need to sign in to Expo again'],
      },
    ]);
  },
  projectRules: [
    {
      names: ['Pods'],
      async match(ctx) {
        if (!ctx.rootEntries.has('Podfile.lock')) return null;
        const ignored = await isGitIgnored(ctx, 'Pods');
        return {
          risk: ignored ? 'low' : 'medium',
          artifactKind: 'dependencies',
          reason: 'CocoaPods installed pods',
          evidence: [
            'Podfile.lock beside Pods/',
            ignored ? 'Pods/ is Git-ignored' : 'Pods/ is not Git-ignored (may be committed)',
          ],
          regeneration: 'pod install',
        };
      },
    },
    besideMarker({
      names: ['.build'],
      technologies: ['swift'],
      marker: /^Package\.swift$/,
      markerLabel: 'Package.swift',
      label: 'Swift Package Manager build folder',
      regeneration: 'swift build',
    }),
    besideMarker({
      names: ['.dart_tool'],
      technologies: ['dart'],
      marker: /^pubspec\.yaml$/,
      markerLabel: 'pubspec.yaml',
      label: 'Dart tool cache',
      artifactKind: 'cache',
      regeneration: 'flutter pub get / dart pub get',
    }),
    besideMarker({
      names: ['build'],
      technologies: ['dart'],
      marker: /^pubspec\.yaml$/,
      markerLabel: 'pubspec.yaml',
      label: 'Flutter build output',
      regeneration: 'flutter build',
    }),
    besideMarker({
      names: ['.expo'],
      technologies: ['javascript'],
      marker: /^app\.(json|config\.(js|ts))$/,
      markerLabel: 'Expo app config',
      label: 'Expo project cache',
      artifactKind: 'cache',
      regeneration: 'Recreated by expo start',
    }),
  ],
};
