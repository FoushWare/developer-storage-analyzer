import type { StorageAccessStatus } from '@dsa/contracts';

/**
 * Toggle states. The toggle shows "on" only when the setting is on AND the read-only access
 * check confirms macOS allows it: the setting itself never grants anything.
 */
export type ExtendedAccessState = 'off' | 'pending' | 'on' | 'partial' | 'unavailable';

export function extendedAccessState(
  status: StorageAccessStatus | null,
  enabled: boolean,
  awaitingSettings: boolean,
): ExtendedAccessState {
  if (!status || !status.supported) return 'unavailable';
  if (!enabled) return awaitingSettings ? 'pending' : 'off';
  if (status.access === 'granted') return 'on';
  if (status.access === 'partial') return 'partial';
  return 'pending';
}
