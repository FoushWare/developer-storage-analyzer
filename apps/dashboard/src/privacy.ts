import { useCallback } from 'react';
import { redactPath } from '@dsa/contracts/redact';
import { useStore } from './store';
import { tildify } from './format';
import { ltr, useI18n } from './i18n';

/**
 * Path formatter for display. Always shortens the home folder to `~`; in privacy
 * (presentation) mode it also masks other user folders and e-mail addresses, so
 * screenshots and recordings never show a user name. Copy path still copies the
 * real local path. In Arabic the path is isolated as left-to-right text so its
 * slashes and segments never reorder inside a right-to-left sentence.
 */
export function useDisplayPath(): (p: string | null | undefined) => string {
  const { session, settings } = useStore();
  const home = session?.homeDir ?? '';
  const privacy = Boolean(settings?.privacyMode || session?.presentation);
  const { locale } = useI18n();
  return useCallback(
    (p) => {
      if (!p) return '';
      return ltr(privacy ? redactPath(p, home) : tildify(p, home));
    },
    [home, privacy, locale],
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
