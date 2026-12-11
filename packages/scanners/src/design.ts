import type { ScannerDefinition } from '@dsa/core';
import { probeLocations } from './helpers.ts';

/** Caches of design and creative tools used by UI/UX designers and video editors (#84). */
export const designScanner: ScannerDefinition = {
  id: 'design-tools',
  name: 'Design & creative tools',
  category: 'design',
  description:
    'Adobe media and Camera Raw caches, Figma and Sketch caches and the DaVinci Resolve render cache. Documents and libraries are never touched.',
  platforms: ['darwin'],
  detection: 'Known cache locations in ~/Library and ~/Movies.',
  permissions: 'Read access to ~/Library and ~/Movies.',
  riskPolicy:
    'Caches are low risk; they only hold previews, conformed audio and render files the apps rebuild.',
  cleanupStrategy: 'Move to Trash. Quit the app first.',
  regeneration: 'Rebuilt by the app when media is opened again (first playback may be slower).',
  cancellation: 'Abort checked between locations.',
  errorHandling: 'Missing apps are skipped.',
  async scan(ctx) {
    const cache = (path: string, app: string, displayName: string, reason: string) => ({
      path,
      displayName,
      risk: 'low' as const,
      reason,
      regeneration: `Rebuilt by ${app} when needed`,
      safetyNotes: [`Quit ${app} before cleaning`],
    });
    return probeLocations(ctx, [
      cache(
        'Library/Application Support/Adobe/Common/Media Cache Files',
        'Premiere Pro / After Effects',
        'Adobe Media Cache files',
        'Conformed audio and peak files for imported media',
      ),
      cache(
        'Library/Application Support/Adobe/Common/Media Cache',
        'Premiere Pro / After Effects',
        'Adobe Media Cache database',
        'Index of the media cache',
      ),
      cache(
        'Library/Caches/Adobe Camera Raw 2',
        'Photoshop / Lightroom',
        'Adobe Camera Raw cache',
        'Raw image previews',
      ),
      cache(
        'Library/Caches/Adobe Camera Raw',
        'Photoshop / Lightroom',
        'Adobe Camera Raw cache (legacy)',
        'Raw image previews',
      ),
      cache(
        'Library/Caches/com.figma.Desktop',
        'Figma',
        'Figma desktop cache',
        'Figma app cache (files live in the cloud)',
      ),
      cache(
        'Library/Caches/com.bohemiancoding.sketch3',
        'Sketch',
        'Sketch cache',
        'Sketch app cache (documents are elsewhere)',
      ),
      cache(
        'Movies/CacheClip',
        'DaVinci Resolve',
        'DaVinci Resolve render cache',
        'Render cache and optimized media',
      ),
    ]);
  },
};
