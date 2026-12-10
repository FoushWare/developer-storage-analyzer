import type { ExecutionReport } from '@dsa/contracts';
import { bytes } from '../format';
import { Stat } from './ui';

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
  return (
    <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'sm:grid-cols-3'}`}>
      <Stat
        label="Moved to Trash"
        value={bytes(breakdown.movedToTrashBytes)}
        hint="Not freed yet: empty the Trash to release this space"
      />
      <Stat
        label="Freed (estimated)"
        value={bytes(freed)}
        hint={
          breakdown.toolCleanedBytes > 0
            ? `${bytes(breakdown.deletedBytes)} deleted · ${bytes(breakdown.toolCleanedBytes)} by tools`
            : 'Permanently deleted items'
        }
      />
      <Stat
        label="Measured free-space change"
        value={measuredLabel(measured)}
        hint="From the disk itself; Trash, snapshots and other apps affect it"
      />
    </div>
  );
}

/** Short text form for tables. */
export function recoverySummary(breakdown: Breakdown): string {
  const parts: string[] = [];
  if (breakdown.movedToTrashBytes) parts.push(`${bytes(breakdown.movedToTrashBytes)} to Trash`);
  const freed = breakdown.deletedBytes + breakdown.toolCleanedBytes;
  if (freed) parts.push(`${bytes(freed)} freed`);
  return parts.join(' · ') || '—';
}

/**
 * Signed free-space change. A negative value means the disk had less free space afterwards
 * (other apps, snapshots or the Trash itself), which is common when items only went to the Trash.
 */
export function measuredLabel(measured: number | null): string {
  if (measured === null) return '—';
  if (measured === 0) return '0 B';
  return measured > 0 ? `+${bytes(measured)}` : `−${bytes(-measured)} (other disk activity)`;
}
