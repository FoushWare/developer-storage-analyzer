import { useRef } from 'react';
import { CATEGORY_GROUP, storageAccounting, type ScanResult, type Candidate } from '@dsa/contracts';
import { reclaimableTotal } from '@dsa/contracts/selection';
import { developerCoverage, developerGroups, developerSelection } from '../developerModel';
import { useStore } from '../store';
import { useI18n } from '../i18n';
import { bytes } from '../format';
import { openExplorer } from '../storageModel';
import { scatLabel } from './StorageBrowser';
import { RiskBadge } from './ui';
import { CATEGORY_ICON } from './categoryIcons';
import { Icon } from './Icon';
import { openScanReport } from './ScanStatus';

export function DeveloperOverview({
  scan,
  go,
  inspect,
}: {
  scan: ScanResult;
  go: (page: string) => void;
  inspect: (c: Candidate) => void;
}) {
  const { selection, toggle, disk, live } = useStore();
  const { t, dir } = useI18n();
  const panel = useRef<HTMLElement>(null);
  const ar = dir === 'rtl';
  const rows = storageAccounting(scan)
    .byCategory.filter((r) => CATEGORY_GROUP[r.category] === 'developer' && r.allocatedBytes > 0)
    .sort((a, b) => b.allocatedBytes - a.allocatedBytes);
  const total = rows.reduce((sum, r) => sum + r.allocatedBytes, 0);
  const { groups, items, eligible } = developerGroups(scan);
  const coverage = developerCoverage({ ...scan, disk: disk ?? scan.disk });
  const { selected, otherCount } = developerSelection(eligible, selection);
  const estimate = (list: Candidate[]) => {
    const m = reclaimableTotal(list);
    return m.unknown
      ? (m.bytes ? bytes(m.bytes) + ' + ' : '') + t('common.unknown')
      : bytes(m.bytes);
  };
  const names = {
    packages: ar ? 'ذاكرة مديري الحزم' : 'Package caches',
    older: ar
      ? 'اعتماديات مشاريع بلا تعديل منذ ٩٠ يومًا'
      : 'Dependencies · projects unchanged for 90+ days',
    deps: ar ? 'اعتماديات المشاريع' : 'Project dependencies',
    build: ar ? 'مخرجات البناء' : 'Build artifacts',
    docker: 'Docker',
    tools: ar ? 'أدوات التطوير وذاكرتها المؤقتة' : 'Developer tools & caches',
  };
  const icons = {
    packages: 'package',
    older: 'projects',
    deps: 'package',
    build: 'cpu',
    docker: 'layers',
    tools: 'monitor',
  } as const;
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <section className="card min-w-0 space-y-3 p-4" data-testid="dev-usage">
        <h2 className="t-section">{ar ? 'مساحة التطوير' : 'Developer storage'}</h2>
        <strong className="t-figure text-2xl">{total ? bytes(total) : '—'}</strong>
        <p className="muted text-xs">
          {ar
            ? 'المساحة المقاسة في آخر جرد. قد تكون التغطية جزئية.'
            : 'Allocated space in the last inventory. Coverage may be partial.'}
        </p>
        {rows.map((r) => (
          <button
            key={r.category}
            data-testid={'inspect-' + r.category}
            className="flex w-full items-center gap-3 rounded-lg py-1 text-start text-sm hover:underline"
            onClick={() => openExplorer(go, { scope: 'all', category: r.category })}
          >
            <Icon name={CATEGORY_ICON[r.category]} size={18} />
            <span className="min-w-0 flex-1">
              {scatLabel(t, r.category)}{' '}
              <small className="muted">· {r.files.toLocaleString()}</small>
              <span className="meter mt-1 block h-1">
                <span
                  className="block h-full"
                  style={{
                    background: 'var(--accent)',
                    width: (100 * r.allocatedBytes) / total + '%',
                  }}
                />
              </span>
            </span>
            <span className="tabular text-end">
              {bytes(r.allocatedBytes)}
              <small className="muted block">
                {((100 * r.allocatedBytes) / total).toFixed(1)}%
              </small>
            </span>
          </button>
        ))}
        <p className="muted text-xs">
          {ar
            ? 'الأعداد للملفات. لا تتوفر أحجام مستقلة لكل مدير حزم أو بيئة أو مكوّن Docker.'
            : 'Counts are files. Separate inventory sizes per package manager, SDK, environment and Docker resource are unavailable.'}
        </p>
      </section>
      <section className="card min-w-0 space-y-3 p-4" ref={panel} data-testid="dev-savings">
        <h2 className="t-section">
          {ar ? 'التوفير المحتمل للمطوّرين' : 'Developer potential savings'}
        </h2>
        <strong className="t-figure text-2xl" style={{ color: 'var(--good-ink)' }}>
          {items.length ? estimate(items) : !live && coverage === 'broad' ? bytes(0) : '—'}
        </strong>
        {(coverage !== 'broad' || live) && (
          <div
            className="muted flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
            data-testid="dev-coverage"
          >
            <span>
              {live
                ? ar
                  ? 'الفحص جارٍ. الأرقام من آخر فحص.'
                  : 'Scan in progress. Figures are from the last scan.'
                : coverage === 'targeted'
                  ? ar
                    ? 'الفحص محدود النطاق؛ قد توجد فرص أخرى.'
                    : 'Targeted scan only; more opportunities may exist.'
                  : ar
                    ? 'التغطية جزئية؛ قد توجد فرص أخرى في المواقع غير المفحوصة.'
                    : 'Partial coverage; unscanned locations may contain more opportunities.'}
            </span>
            {!live && (
              <button className="linklike" onClick={() => openScanReport(go)}>
                {t('cov.scanDetails')}
              </button>
            )}
          </div>
        )}
        {items.length === 0 ? (
          <p className="muted text-sm" data-testid="dev-empty">
            {ar
              ? 'لم يُعثر على عناصر تطوير مؤهلة في المواقع التي تم فحصها.'
              : 'No eligible developer items found in scanned locations.'}
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-3 gap-2 text-xs">
              {[
                [ar ? 'مخاطر منخفضة' : 'Low risk', items.filter((c) => c.risk === 'low')],
                [ar ? 'مراجعة يدوية' : 'Manual review', items.filter((c) => c.risk !== 'low')],
                [ar ? 'تطوير محدد' : 'Developer selected', selected],
              ].map(([label, list]) => (
                <div className="panel-quiet min-w-0 break-words p-2" key={String(label)}>
                  <dt className="muted">{String(label)}</dt>
                  <dd className="font-semibold">{estimate(list as Candidate[])}</dd>
                </div>
              ))}
            </dl>
            <p className="muted text-xs">
              {ar
                ? 'راجع طريقة الاستعادة قبل التحديد. قد تحتاج لإعادة التنزيل أو البناء.'
                : 'Check recovery instructions before selecting. Reinstallation or rebuilding may be required.'}
            </p>
            {[...groups].map(([key, list]) => (
              <details key={key} className="border-t py-2" style={{ borderColor: 'var(--hair)' }}>
                <summary className="cursor-pointer text-sm">
                  <Icon name={icons[key]} size={16} className="inline" /> {names[key]} (
                  {list.length}) · <b>{estimate(list)}</b>{' '}
                  <RiskBadge
                    risk={
                      list.some((c) => c.risk === 'high')
                        ? 'high'
                        : list.some((c) => c.risk === 'medium')
                          ? 'medium'
                          : 'low'
                    }
                  />
                </summary>
                {list.map((c) => (
                  <div key={c.id} className="mt-3 flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={c.displayName}
                      checked={selection.has(c.id)}
                      onChange={(e) => toggle(c.id, e.target.checked)}
                    />
                    <div className="min-w-0 flex-1 break-words">
                      <button
                        className="linklike text-start [overflow-wrap:anywhere]"
                        onClick={() => inspect(c)}
                      >
                        {c.displayName}
                      </button>{' '}
                      · {estimate([c])} <RiskBadge risk={c.risk} />
                      <p className="muted text-xs">{c.regeneration}</p>
                    </div>
                  </div>
                ))}
              </details>
            ))}
            <button
              className="btn btn-sm me-2"
              onClick={() =>
                panel.current?.querySelectorAll('details').forEach((el) => {
                  el.open = true;
                })
              }
            >
              {ar ? 'عرض كل العناصر' : 'Show all items'}
            </button>
          </>
        )}
        {selection.size > 0 && (
          <div
            className="flex flex-wrap items-center gap-2 border-t pt-3"
            style={{ borderColor: 'var(--hair)' }}
            data-testid="dev-selection-scope"
          >
            <p className="muted w-full text-xs" data-testid="dev-selection-count">
              {ar
                ? `فرص تطوير محددة: ${selected.length} · عناصر أخرى محددة: ${otherCount}`
                : `Developer opportunities selected: ${selected.length} · Other items selected: ${otherCount}`}
            </p>
            <button
              className="btn btn-primary max-w-full whitespace-normal"
              data-testid="dev-review-global"
              onClick={() => go('cleanup')}
            >
              {ar ? 'مراجعة كل المحدد (كل الفئات)' : 'Review all selected (all categories)'} ·{' '}
              {selection.size}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
