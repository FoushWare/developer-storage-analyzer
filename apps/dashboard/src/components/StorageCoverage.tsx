import { useMemo } from 'react';
import { storageAccounting, type ScanResult } from '@dsa/contracts';
import { useStore } from '../store';
import { bytes, duration } from '../format';
import { useDisplayPath } from '../privacy';
import { scanKind } from '../scanStatus';
import { t as tr, useT, type MessageKey } from '../i18n';
import { Icon } from './Icon';
import { Notice, Tip } from './ui';
import { openScanReport } from './ScanStatus';
import { ExtendedAccessControl } from './ExtendedAccess';

const KIND_KEY: Record<string, MessageKey> = {
  developer: 'scanMode.developer',
  media: 'scanMode.media',
  mixed: 'status.completed.mixed',
  full: 'scanMode.full',
  disk: 'scanMode.disk',
};
export const reasonLabel = (r: string) => tr(`cov.reason.${r}` as MessageKey);
const pct = (r: number) => (r < 0.1 ? Math.round(r * 1000) / 10 : Math.round(r * 100));

/**
 * Scan coverage (Overview): how much of the used storage this scan could measure, what
 * it could not, and why. A completed scan is "completed for its scope", never "the whole
 * disk". Low coverage says so and offers a deeper scan.
 */
export function StorageCoverage({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const t = useT();
  const { rescan, live, disk, session } = useStore();
  const a = useMemo(() => storageAccounting({ ...scan, disk: disk ?? scan.disk }), [scan, disk]);
  const kind = scanKind(scan);
  const hideDisk = Boolean(session?.presentation);
  const restricted =
    (a.notAnalysed['permission-denied'] ?? 0) + (a.notAnalysed['needs-extended-access'] ?? 0);
  const ratio = hideDisk ? null : a.discoveryRatio;

  return (
    <section
      className="card p-4 md:p-5"
      aria-labelledby="cov-h"
      data-testid="storage-coverage"
      data-coverage={a.coverage}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="cov-h" className="t-section">
          {t('cov.title')}
        </h2>
        <span className="chip text-xs" data-testid="coverage-mode">
          {t(KIND_KEY[kind] ?? 'scanMode.full')}
        </span>
        <span className="ms-auto flex flex-wrap gap-x-4">
          {a.inventoried && (
            <button
              className="linklike text-sm"
              data-testid="coverage-explore"
              onClick={() => {
                localStorage.setItem('dsa-explorer-tab', 'storage');
                go('explorer');
              }}
            >
              {t('cov.explore')}
            </button>
          )}
          <button className="linklike text-sm" onClick={() => openScanReport(go)}>
            {t('cov.details')}
          </button>
        </span>
      </div>

      {!a.inventoried ? (
        <div className="mt-3">
          <Notice tone="info">
            <p>{t('cov.targeted')}</p>
            <button
              className="btn btn-sm btn-primary mt-2"
              disabled={Boolean(live)}
              onClick={() => rescan('full')}
              data-testid="coverage-deep-scan"
            >
              <Icon name="layers" size={14} />
              {t('cov.targetedAction')}
            </button>
          </Notice>
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <div className="muted text-xs">{t('cov.discovered')}</div>
              <div className="t-figure tabular" data-testid="coverage-discovered">
                {a.usedBytes !== null && !hideDisk
                  ? t('cov.discoveredOf', {
                      discovered: bytes(a.discoveredBytes),
                      used: bytes(a.usedBytes),
                    })
                  : bytes(a.discoveredBytes)}
              </div>
            </div>
            {ratio !== null && (
              <div className="flex items-center gap-1 text-sm" data-testid="coverage-ratio">
                <span className="font-semibold">{t('cov.ratio', { pct: pct(ratio) })}</span>
                <Tip text={t('cov.ratioTip')} />
              </div>
            )}
          </div>
          {ratio !== null && (
            <div
              className="meter mt-2"
              role="img"
              aria-label={t('cov.ratio', { pct: pct(ratio) })}
              style={{ height: 8 }}
            >
              <span
                style={{
                  width: `${ratio * 100}%`,
                  background: a.coverage === 'low' ? 'var(--warning)' : 'var(--accent)',
                }}
              />
            </div>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-4">
            <Fig
              label={t('cov.unresolved')}
              tip={t('cov.unresolvedTip')}
              value={a.unresolvedBytes !== null && !hideDisk ? bytes(a.unresolvedBytes) : '—'}
              testId="coverage-unresolved"
            />
            <Fig
              label={t('cov.trash')}
              value={a.trashBytes !== null ? bytes(a.trashBytes) : t('cov.trashNotMeasured')}
              testId="coverage-trash"
            />
            <Fig label={t('cov.protected')} value={bytes(a.protectedBytes)} />
            <Fig label={t('cov.reclaimable')} value={bytes(a.reclaimableBytes)} />
          </dl>
          <p className="muted mt-3 text-xs">
            {scan.status === 'completed' && t('cov.scopeDone')}{' '}
            {a.notAnalysedTotal > 0 && t('cov.notAnalysed', { count: a.notAnalysedTotal })}
            {a.cloudOnly && a.cloudOnly.files > 0 && (
              <>
                {' · '}
                {t('cov.cloudOnly', {
                  count: a.cloudOnly.files,
                  size: bytes(a.cloudOnly.logicalBytes),
                })}
              </>
            )}
          </p>
          {a.coverage === 'low' && (
            <p
              className="mt-2 flex flex-wrap items-center gap-x-2 text-sm"
              data-testid="coverage-low"
            >
              <Icon name="info" size={14} style={{ color: 'var(--ink-2)' }} />
              <span>{t('cov.lowShort')}</span>
              {kind !== 'disk' && (
                <button
                  className="linklike"
                  disabled={Boolean(live)}
                  onClick={() => rescan('disk')}
                >
                  {t('cov.lowDeep')}
                </button>
              )}
            </p>
          )}
          {session?.platform === 'darwin' && (
            <div
              className="mt-3 flex flex-col gap-1 border-t pt-3"
              style={{ borderColor: 'var(--hair)' }}
              data-testid="coverage-access"
            >
              {restricted > 0 && (
                <p className="muted text-xs" data-testid="coverage-limited">
                  {t('cov.limitedAccess', { count: restricted })}
                </p>
              )}
              <ExtendedAccessControl compact />
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * macOS Full Disk Access guidance: what is missing without it and how to allow it. The
 * analyzer never asks for the permission itself and never works around it; it stays fully
 * usable without it.
 */
export function FullDiskAccessGuide({
  denied,
  host,
  trashUnmeasured,
}: {
  denied: number;
  host: string | null;
  trashUnmeasured: boolean;
}) {
  const t = useT();
  const h = host ?? t('cov.fdaHostUnknown');
  return (
    <Notice tone="info">
      <div className="flex flex-col gap-2" data-testid="fda-guide">
        <p className="font-semibold">{t('cov.fdaTitle')}</p>
        <p>
          {t('cov.fdaWhy', { count: denied })}
          {trashUnmeasured && <> {t('cov.fdaTrash')}</>}
        </p>
        <ol className="list-decimal ps-5 text-sm">
          <li>{t('cov.fdaStep1')}</li>
          <li>{t('cov.fdaStep2', { host: h })}</li>
          <li>{t('cov.fdaStep3', { host: h })}</li>
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <a
            className="btn btn-sm"
            href="x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"
            data-testid="fda-open-settings"
          >
            {t('cov.fdaOpen')}
          </a>
          <span className="muted text-xs">{t('cov.fdaOptional')}</span>
        </div>
      </div>
    </Notice>
  );
}

function Fig({
  label,
  value,
  tip,
  testId,
}: {
  label: string;
  value: string;
  tip?: string;
  testId?: string;
}) {
  return (
    <div data-testid={testId}>
      <dt className="muted flex items-center gap-1 text-xs">
        {label}
        {tip && <Tip text={tip} />}
      </dt>
      <dd className="tabular font-semibold">{value}</dd>
    </div>
  );
}

/**
 * Coverage details (Scan page report): scanned locations, folders not analysed with the
 * reason, counts, duration and the accounting limits.
 */
export function CoverageDetails({ scan }: { scan: ScanResult }) {
  const t = useT();
  const { session } = useStore();
  const dp = useDisplayPath();
  const inv = scan.inventory;
  if (!inv) return null;
  const listed = inv.unscanned.slice(0, 40);
  const restricted =
    (inv.unscannedCount['permission-denied'] ?? 0) +
    (inv.unscannedCount['needs-extended-access'] ?? 0);
  const total = Object.values(inv.unscannedCount).reduce((a, b) => a + b, 0);
  return (
    <section className="flex flex-col gap-3" data-testid="coverage-details" aria-labelledby="cd-h">
      <h3 id="cd-h" className="text-sm font-semibold">
        {t('cov.details')}
      </h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-4">
        <div>
          <dt className="muted text-xs">{t('cov.discovered')}</dt>
          <dd className="tabular">
            {bytes(inv.totals.allocatedBytes)} ·{' '}
            {t('cov.files', { count: inv.totals.files.toLocaleString() })}
          </dd>
        </div>
        <div>
          <dt className="muted text-xs">{t('cov.folders')}</dt>
          <dd className="tabular">{inv.totals.directories.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="muted text-xs">{t('cov.duration')}</dt>
          <dd className="tabular">{duration(inv.durationMs)}</dd>
        </div>
        <div>
          <dt className="muted text-xs">{t('cov.status')}</dt>
          <dd>{inv.complete ? t('cov.root.scanned') : t('cov.root.partial')}</dd>
        </div>
      </dl>
      <div>
        <h4 className="muted mb-1 text-xs uppercase">{t('cov.roots')}</h4>
        <ul className="text-sm" data-testid="coverage-roots">
          {inv.roots.map((r) => (
            <li key={r.path} className="flex flex-wrap gap-x-2">
              <span className="font-mono text-xs" dir="ltr">
                {dp(r.path)}
              </span>
              <span className="muted">{t(`cov.root.${r.status}` as MessageKey)}</span>
              <span className="tabular">{bytes(r.allocatedBytes)}</span>
            </li>
          ))}
        </ul>
      </div>
      {total > 0 && (
        <div>
          <h4 className="muted mb-1 text-xs uppercase">{t('cov.notAnalysedTitle')}</h4>
          <ul className="mb-1 flex flex-wrap gap-2 text-xs">
            {Object.entries(inv.unscannedCount).map(([r, n]) => (
              <li key={r} className="chip">
                {reasonLabel(r)} · {n}
              </li>
            ))}
          </ul>
          <ul className="max-h-56 overflow-auto text-sm" data-testid="coverage-unscanned">
            {listed.map((u) => (
              <li key={u.path + u.reason} className="flex flex-wrap gap-x-2">
                <span className="font-mono text-xs" dir="ltr">
                  {dp(u.path)}
                </span>
                <span className="muted text-xs">{reasonLabel(u.reason)}</span>
              </li>
            ))}
            {total > listed.length && (
              <li className="muted text-xs">{t('cov.more', { count: total - listed.length })}</li>
            )}
          </ul>
        </div>
      )}
      {session?.platform === 'darwin' && (
        <div className="flex flex-col gap-2" data-testid="coverage-permissions">
          <h4 className="muted text-xs uppercase">{t('xa.title')}</h4>
          <ExtendedAccessControl />
          {restricted > 0 && (
            <FullDiskAccessGuide
              denied={restricted}
              host={inv.permissionHost ?? null}
              trashUnmeasured={inv.unscanned.some((u) => /\/\.Trash$/.test(u.path))}
            />
          )}
        </div>
      )}
      <div>
        <h4 className="muted mb-1 text-xs uppercase">{t('cov.limits')}</h4>
        <p className="muted text-sm">
          {t('cov.limitsText', { links: inv.totals.hardLinkDuplicates.files })}
        </p>
      </div>
    </section>
  );
}
