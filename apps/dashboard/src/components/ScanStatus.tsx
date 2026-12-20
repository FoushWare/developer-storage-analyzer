import { useStore } from '../store';
import { useT, type MessageKey } from '../i18n';
import { ago, duration } from '../format';
import { statusLine, type ScanState } from '../scanStatus';
import { Icon, type IconName } from './Icon';

/** Opens the Scan page at the last scan's report. */
export function openScanReport(go: (p: string) => void) {
  sessionStorage.setItem('dsa-scan-focus', 'report');
  go('scan');
}

const TONE: Record<ScanState, { icon: IconName; color: string }> = {
  none: { icon: 'info', color: 'var(--ink-3)' },
  running: { icon: 'refresh', color: 'var(--accent)' },
  completed: { icon: 'checkCircle', color: 'var(--good)' },
  partial: { icon: 'warning', color: 'var(--warning)' },
  cancelled: { icon: 'warning', color: 'var(--warning)' },
  failed: { icon: 'warning', color: 'var(--critical)' },
};

/**
 * One line under the Overview title: which scan the figures come from, how long ago, whether
 * it was complete, and a way to its full report on the Scan page (#redesign feedback).
 * A partial, cancelled or failed scan says so here; the line never claims the whole disk.
 */
export function ScanStatus({ go }: { go: (p: string) => void }) {
  const { scan, live, error } = useStore();
  const t = useT();

  const line = statusLine({
    scan,
    live,
    error,
  });
  const { state, kind, issues } = line;
  // Unreadable locations, failed scanners and scanner warnings are told apart, never
  // added up into one number (same terms as the CLI and the scan report).
  const issueParts = issues
    ? [
        issues.unreadable ? t('scan.cov.unreadable', { count: issues.unreadable }) : null,
        issues.scannerErrors ? t('scan.cov.errors', { count: issues.scannerErrors }) : null,
        issues.otherWarnings ? t('status.warnings', { count: issues.otherWarnings }) : null,
      ].filter((x): x is string => Boolean(x))
    : [];
  const parts: string[] = [t(line.key as MessageKey)];
  if (scan && line.timing) parts.push(duration(scan.durationMs), ago(scan.finishedAt));
  if (scan && line.age) parts.push(ago(scan.finishedAt));
  const tone = TONE[state];
  const sep = (
    <span aria-hidden="true" className="subtle">
      |
    </span>
  );

  return (
    <p
      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm"
      role="status"
      aria-label={t('status.label')}
      data-testid="scan-status"
      data-state={state}
      data-kind={kind ?? ''}
      data-scan-id={!live && scan ? scan.scanId : ''}
    >
      <span
        aria-hidden="true"
        className={`inline-flex ${state === 'running' ? 'motion-safe:animate-spin' : ''}`}
        style={{ color: tone.color }}
      >
        <Icon name={tone.icon} size={15} />
      </span>
      <span
        className={state === 'completed' || state === 'none' ? 'muted' : 'font-medium'}
        style={
          state === 'partial' || state === 'cancelled'
            ? { color: 'var(--warning-ink)' }
            : state === 'failed'
              ? { color: 'var(--critical-ink)' }
              : undefined
        }
      >
        {parts.join(' · ')}
      </span>
      {issueParts.length > 0 && (
        <>
          {sep}
          <button
            className="linklike text-sm"
            style={{ color: 'var(--warning-ink)' }}
            onClick={() => openScanReport(go)}
            title={t('status.partialTip')}
            data-testid="scan-status-warnings"
          >
            {issueParts.join(' · ')}
          </button>
        </>
      )}
      {line.report && (
        <>
          {sep}
          <button className="linklike text-sm" onClick={() => openScanReport(go)}>
            {t('status.viewReport')}
          </button>
        </>
      )}
    </p>
  );
}
