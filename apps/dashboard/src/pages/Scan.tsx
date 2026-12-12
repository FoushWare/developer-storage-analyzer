import { useEffect, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { DEVELOPER_CATEGORIES, bytes, CATEGORY_LABELS, duration } from '../format';
import { Notice, Section } from '../components/ui';
import { LiveScanPanel } from '../components/LiveScan';
import { useT } from '../i18n';
import { scanStatusLabel } from '../serverText';
import { scannerText } from '../i18n/scanners';

export function Scan() {
  const { live, startScan, scan, error, settings } = useStore();
  const [roots, setRoots] = useState<string[]>([]);
  const [newRoot, setNewRoot] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const dp = useDisplayPath();
  const t = useT();

  useEffect(() => {
    api.defaultRoots().then((r) => setRoots(r.roots));
  }, [settings]);

  const running = Boolean(live);

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('scanPage.locations')} description={t('scanPage.locationsDesc')}>
        <ul className="flex flex-col gap-2">
          {roots.map((r) => (
            <li
              key={r}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--hair)' }}
            >
              <code className="truncate" dir="ltr">
                {dp(r)}
              </code>
              <button
                className="btn"
                disabled={running}
                onClick={() => setRoots(roots.filter((x) => x !== r))}
                aria-label={t('scanPage.removeAria', { path: dp(r) })}
              >
                {t('common.remove')}
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newRoot.trim();
            if (v && !roots.includes(v)) setRoots([...roots, v]);
            setNewRoot('');
          }}
        >
          <label htmlFor="new-root" className="sr-only">
            {t('scanPage.addLabel')}
          </label>
          <input
            id="new-root"
            className="input flex-1"
            dir="ltr"
            placeholder="~/Projects or /Volumes/Work/code"
            value={newRoot}
            onChange={(e) => setNewRoot(e.target.value)}
            disabled={running}
          />
          <button className="btn" type="submit" disabled={running || !newRoot.trim()}>
            {t('scanPage.addFolder')}
          </button>
        </form>
      </Section>

      <Section title={t('scanPage.categories')} description={t('scanPage.categoriesDesc')}>
        <fieldset
          className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3 lg:grid-cols-5"
          disabled={running}
        >
          <legend className="sr-only">{t('col.category')}</legend>
          {DEVELOPER_CATEGORIES.filter((c) => c !== 'other').map((c) => (
            <label key={c} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cats.includes(c)}
                onChange={(e) =>
                  setCats(e.target.checked ? [...cats, c] : cats.filter((x) => x !== c))
                }
              />
              {CATEGORY_LABELS[c]}
            </label>
          ))}
        </fieldset>
      </Section>

      {error && <Notice tone="error">{error}</Notice>}

      <Section
        title={running ? t('scanPage.scanning') : t('scanPage.run')}
        description={t('scanPage.readOnly')}
        actions={
          running ? null : (
            <button
              className="btn btn-primary"
              onClick={() => startScan(roots, cats)}
              disabled={roots.length === 0}
            >
              {t('scanPage.start')}
            </button>
          )
        }
      >
        {live ? (
          <LiveScanPanel />
        ) : scan ? (
          <ScanOutcome />
        ) : (
          <p className="muted text-sm">{t('scanPage.none')}</p>
        )}
      </Section>
    </div>
  );
}

function ScanOutcome() {
  const { scan, lateCancel } = useStore();
  const dp = useDisplayPath();
  const t = useT();
  if (!scan) return null;
  const permission = scan.warnings.filter((w) => w.code === 'permission-denied');
  const errors = scan.scanners.filter((s) => s.status === 'error');
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Notice tone={scan.status === 'completed' && !scan.partial ? 'success' : 'warning'}>
        {t(scan.partial ? 'scanPage.outcomePartial' : 'scanPage.outcome', {
          status: scanStatusLabel(scan.status),
          duration: duration(scan.durationMs),
          count: scan.totals.candidateCount,
          size: bytes(scan.totals.allocatedBytes),
          reclaimable: bytes(scan.totals.reclaimableBytes),
        })}
      </Notice>
      {(lateCancel === scan.scanId ||
        scan.warnings.some((w) => w.message.startsWith('Cancel arrived after'))) && (
        <Notice tone="info">{t('overview.lateCancel')}</Notice>
      )}
      {permission.length > 0 && (
        <Notice tone="warning">
          {t('scanPage.permission', { count: permission.length })}
          <ul className="muted mt-1 text-xs" dir="ltr">
            {permission.slice(0, 10).map((w, i) => (
              <li key={i}>{dp(w.path)}</li>
            ))}
          </ul>
        </Notice>
      )}
      {errors.length > 0 && (
        <Notice tone="error">
          {t('scanPage.errors')} {errors.map((e) => `${e.name}: ${e.message}`).join('; ')}
        </Notice>
      )}
      <table className="data">
        <caption className="sr-only">{t('scanPage.scannerStatus')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('col.scanner')}</th>
            <th scope="col">{t('col.status')}</th>
            <th scope="col">{t('col.items')}</th>
            <th scope="col">{t('col.note')}</th>
          </tr>
        </thead>
        <tbody>
          {scan.scanners.map((s) => (
            <tr key={s.id}>
              <td>{scannerText({ ...s, description: '', riskPolicy: '' }).name}</td>
              <td>{scanStatusLabel(s.status)}</td>
              <td className="tabular">{s.candidateCount}</td>
              <td className="muted">{s.message ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
