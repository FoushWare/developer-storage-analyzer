/**
 * User-facing text for "reveal in file manager". Kept in one module, keyed by platform,
 * so it can move into the dashboard's translation catalogue (English / Arabic, #76)
 * without touching the components that use it.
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

const STRINGS: Record<'darwin' | 'win32' | 'linux', RevealStrings> = {
  darwin: {
    label: 'Reveal in Finder',
    short: 'Reveal',
    aria: (name) => `Reveal ${name} in Finder`,
    success: 'Revealed in Finder',
  },
  win32: {
    label: 'Show in File Explorer',
    short: 'Show',
    aria: (name) => `Show ${name} in File Explorer`,
    success: 'Shown in File Explorer',
  },
  linux: {
    label: 'Show in file manager',
    short: 'Show',
    aria: (name) => `Show ${name} in the file manager`,
    success: 'Opened in the file manager',
  },
};

export const REVEAL_HINT =
  'Opens the folder that contains this item, with the item selected. Nothing is opened, moved or deleted.';

export const REVEAL_FAILED = 'Could not open the file manager';

export function revealStrings(platform: string | undefined): RevealStrings {
  return platform === 'darwin' || platform === 'win32' ? STRINGS[platform] : STRINGS.linux;
}
