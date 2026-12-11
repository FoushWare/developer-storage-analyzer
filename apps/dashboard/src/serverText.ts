import { ltr, t, type MessageKey } from './i18n/core.ts';

/**
 * Fixed English texts the server sends (statuses, recommendation verdicts) shown in the
 * active language. Free text from scanners or the OS (evidence, error details, the
 * regeneration hint) is passed through unchanged. Unknown texts are shown as sent.
 */
const STATUS_KEYS: Record<string, MessageKey> = {
  running: 'status.running',
  completed: 'status.completed',
  partial: 'status.partial',
  failed: 'status.failed',
  cancelled: 'status.cancelled',
  'dry-run': 'status.dryRun',
  succeeded: 'status.succeeded',
  skipped: 'status.skipped',
  ok: 'status.ok',
  unsupported: 'status.unsupported',
  unavailable: 'status.unavailable',
  disabled: 'status.disabled',
  error: 'status.error',
};
export const scanStatusLabel = (s: string): string => (STATUS_KEYS[s] ? t(STATUS_KEYS[s]) : s);

const FIXED_REASONS: Record<string, MessageKey> = {
  'Not eligible for cleanup': 'reason.notEligible',
  'Personal file: always your choice': 'reason.personal',
  'This kind of data may be unique to you, so it is never recommended': 'reason.unique',
  'Report only': 'reason.reportOnly',
  'Inside an application data folder; choose it yourself if you want': 'reason.appData',
  'Can only be deleted permanently': 'reason.permanentOnly',
  'No known way to regenerate it': 'reason.noRegeneration',
  'Some files could not be read': 'reason.unreadable',
  'Shares files with other folders (hard links), so the saving is uncertain': 'reason.hardLinks',
  'Nothing measurable to reclaim': 'reason.nothing',
};
const PATTERNS: ReadonlyArray<[RegExp, (g: string) => string]> = [
  [/^Low risk and reproducible: (.*)$/s, (g) => t('reason.lowRisk', { how: g })],
  [
    /^Risk is (\w+); only low-risk items are recommended$/,
    (g) => t('reason.risk', { risk: riskWord(g) }),
  ],
  [
    /^Cleaned by `(.*)`, which cannot be undone from the Trash$/s,
    (g) => t('reason.native', { cmd: ltr(g) }),
  ],
  [/^Detection confidence is (\w+)$/, (g) => t('reason.confidence', { level: confidenceWord(g) })],
  [/^Size is (\w+); the saving is uncertain$/, (g) => t('reason.size', { accuracy: g })],
  [/^Covered by "(.*)"$/s, (g) => t('reason.covered', { name: g })],
];
function riskWord(r: string): string {
  if (r === 'protected') return t('riskWord.protected');
  return r === 'low' || r === 'medium' || r === 'high' ? t(`confidence.${r}`) : r;
}
function confidenceWord(c: string): string {
  return c === 'low' || c === 'medium' || c === 'high' ? t(`confidence.${c}`) : c;
}

export function recommendationReason(reason: string): string {
  const fixed = FIXED_REASONS[reason];
  if (fixed) return t(fixed);
  for (const [re, fn] of PATTERNS) {
    const m = reason.match(re);
    if (m) return fn(m[1] ?? '');
  }
  return reason;
}
