import type { ExecutionReport } from '@dsa/contracts';
import { bytes } from '../format';
import { Stat } from './ui';
import { ltr, t, useT } from '../i18n';

type Breakdown = ExecutionReport['breakdown'];

/** Separates "moved to Trash" (not freed yet) from space actually freed and measured. */
export function RecoveryBreakdown({
  breakdown,
  measured,
  compact = false,
}: {
  breakdown: Breakdown;
  measured: number | null;
  compact?: boolean;
}) {
  const freed = breakdown.deletedBytes + breakdown.toolCleanedBytes;
  useT(); // re-render on language change
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'sm:grid-cols-3'}`}>
      <Stat
        label={t('recovery.movedToTrash')}
        value={bytes(breakdown.movedToTrashBytes)}
        hint={t('recovery.movedToTrashHint')}
      />
      <Stat
        label={t('recovery.freed')}
        value={bytes(freed)}
        hint={
          breakdown.toolCleanedBytes > 0
            ? t('recovery.freedSplit', {
                deleted: bytes(breakdown.deletedBytes),
                tools: bytes(breakdown.toolCleanedBytes),
              })
            : t('recovery.permanentlyDeleted')
        }
      />
      <Stat
        label={t('recovery.measured')}
        value={measuredLabel(measured)}
        hint={t('recovery.measuredHint')}
      />
    </div>
  );
}

/** Short text form for tables. */
export function recoverySummary(breakdown: Breakdown): string {
  const parts: string[] = [];
  if (breakdown.movedToTrashBytes)
    parts.push(t('recovery.toTrash', { size: bytes(breakdown.movedToTrashBytes) }));
  const freed = breakdown.deletedBytes + breakdown.toolCleanedBytes;
  if (freed) parts.push(t('recovery.freedShort', { size: bytes(freed) }));
  return parts.join(' · ') || '—';
}

/**
 * Signed free-space change. A negative value means the disk had less free space afterwards
 * (other apps, snapshots or the Trash itself), which is common when items only went to the Trash.
 */
export function measuredLabel(measured: number | null): string {
  if (measured === null) return '—';
  if (measured === 0) return ltr('0 B');
  return measured > 0
    ? ltr(`+${bytes(measured)}`)
    : `${ltr(`−${bytes(-measured)}`)} ${t('recovery.otherActivity')}`;
}
