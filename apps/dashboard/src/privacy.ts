import { useCallback } from 'react';
import { redactPath } from '@dsa/contracts/redact';
import { useStore } from './store';
import { tildify } from './format';

/**
 * Path formatter for display. Always shortens the home folder to `~`; in privacy
 * (presentation) mode it also masks other user folders and e-mail addresses, so
 * screenshots and recordings never show a user name. Copy path still copies the
 * real local path.
 */
export function useDisplayPath(): (p: string | null | undefined) => string {
  const { session, settings } = useStore();
  const home = session?.homeDir ?? '';
  const privacy = Boolean(settings?.privacyMode || session?.presentation);
  return useCallback(
    (p) => {
      if (!p) return '';
      return privacy ? redactPath(p, home) : tildify(p, home);
    },
    [home, privacy],
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
