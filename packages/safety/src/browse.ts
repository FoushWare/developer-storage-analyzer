import path from 'node:path';
import { isWithin, type PlatformAdapter } from '@dsa/core';

export type BrowseRestriction = 'privacy-excluded' | 'protected';

/**
 * Read-only browsing rules for the Storage Explorer. Browsing never makes anything
 * eligible for cleanup; these rules only decide which folders the explorer opens.
 *
 * - Credential stores are never opened (their file names alone can be sensitive).
 * - Privacy-protected folders (macOS TCC: Desktop, Documents, Mail, other apps'
 *   containers, iCloud Drive, …) are not opened, so browsing never triggers a
 *   permission prompt or lists personal files. They stay visible as entries.
 */
export function browseRestriction(p: string, platform: PlatformAdapter): BrowseRestriction | null {
  const h = (...s: string[]) => path.join(platform.homeDir, ...s);
  const credential = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.password-store', '.netrc'];
  if (credential.some((c) => isWithin(p, h(c)))) return 'protected';
  if (p.split(path.sep).includes('Keychains')) return 'protected';
  const privacy = [
    h('Desktop'),
    h('Documents'),
    h('Downloads'),
    h('Pictures'),
    h('Movies'),
    h('Music'),
    h('Public'),
    h('.Trash'),
    h('iCloud Drive (Archive)'),
    h('Library', 'Mail'),
    h('Library', 'Messages'),
    h('Library', 'Safari'),
    h('Library', 'Photos'),
    h('Library', 'Calendars'),
    h('Library', 'Cookies'),
    h('Library', 'Containers'),
    h('Library', 'Group Containers'),
    h('Library', 'Mobile Documents'),
    h('Library', 'Accounts'),
    h('Library', 'Suggestions'),
    h('Library', 'Application Support', 'AddressBook'),
    h('Library', 'Application Support', 'CallHistoryDB'),
    h('Library', 'Application Support', 'MobileSync'),
    h('Library', 'Application Support', 'com.apple.TCC'),
    h('Library', 'Application Support', 'Knowledge'),
  ];
  if (privacy.some((x) => isWithin(p, x))) return 'privacy-excluded';
  return null;
}
