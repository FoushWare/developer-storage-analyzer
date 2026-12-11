import { t } from '../i18n/core.ts';

/**
 * User-facing text for "reveal in file manager", keyed by platform. The words come from
 * the dashboard's translation catalogue (English / Arabic, #76).
 */
export interface RevealStrings {
  /** Full button label, e.g. in the item details dialog. */
  label: string;
  /** Short button label for table rows. */
  short: string;
  /** Accessible name for a row button. */
  aria: (name: string) => string;
  success: string;
}

function forPlatform(p: 'darwin' | 'win32' | 'linux'): RevealStrings {
  return {
    label: t(`reveal.${p}.label`),
    short: t(`reveal.${p}.short`),
    aria: (name) => t(`reveal.${p}.aria`, { name }),
    success: t(`reveal.${p}.success`),
  };
}

export const revealHint = () => t('reveal.hint');
export const revealFailed = () => t('reveal.failed');

export function revealStrings(platform: string | undefined): RevealStrings {
  return forPlatform(platform === 'darwin' || platform === 'win32' ? platform : 'linux');
}
