import { developerGroups } from '../developerModel';
import { useState } from 'react';
import {
  CATEGORY_GROUP,
  storageAccounting,
  type ScanResult,
  type Candidate,
  type StorageGroup,
} from '@dsa/contracts';
import { isCleanupOpportunity, outermostOnly } from '@dsa/contracts/selection';
import { useI18n, type MessageKey } from '../i18n';
import { bytes } from '../format';
import { manualScope, estimateText, storageGroup } from '../cleanupTree';
import { openExplorer } from '../storageModel';
import { Icon, type IconName } from './Icon';
import { DeveloperOverview } from './DeveloperOverview';
import { scatLabel } from './StorageBrowser';

export function ExploreGrid({
  scan,
  go,
  inspect,
}: {
  scan: ScanResult;
  go: (p: string) => void;
  inspect: (c: Candidate) => void;
}) {
  const { t, dir } = useI18n(),
    ar = dir === 'rtl';
  const [active, set] = useState<StorageGroup | null>(null);
  const data = storageAccounting(scan);
  const opportunities = outermostOnly(scan.candidates.filter(isCleanupOpportunity));
  const developer = developerGroups(scan).items;
  const scope = manualScope(scan);
  const cards: [StorageGroup, IconName, string, string][] = [
    ['developer', 'projects', 'Explore developer', 'استكشف التطوير'],
    ['media', 'media', 'Review media files', 'راجع الوسائط'],
    ['applications', 'applications', 'Inspect apps', 'افحص التطبيقات'],
    ['personal', 'file', 'Browse files', 'تصفح الملفات'],
    ['system', 'layers', 'Inspect caches', 'افحص الذاكرة المؤقتة'],
    ['other', 'trash', 'Explore', 'استكشف'],
  ];
  return (
    <section data-testid="explore-grid">
      <h2 className="mb-3 text-xl font-bold">{ar ? 'الاستكشاف والتنظيف' : 'Explore & clean up'}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([id, icon, en, arabic]) => {
          const part = data.byCategory.filter((r) => CATEGORY_GROUP[r.category] === id);
          const size = part.reduce((a, r) => a + r.allocatedBytes, 0);
          const items =
            id === 'developer' ? developer : opportunities.filter((c) => storageGroup(c) === id);
          return (
            <button
              key={id}
              data-testid={'explore-' + id}
              className="card explore-tile flex items-start gap-3 p-4 text-start"
              aria-expanded={active === id}
              onClick={() => set(active === id ? null : id)}
            >
              <Icon name={icon} size={25} className="shrink-0" />
              <span className="flex min-w-0 flex-col gap-1">
                <strong>{t(('sgroup.' + id) as MessageKey)}</strong>
                <b className="t-figure text-xl">{part.length ? bytes(size) : '—'}</b>
                <span className="muted text-xs">
                  {items.length
                    ? t('kpi.savings') + ' · ' + estimateText(items, bytes, t('common.unknown'))
                    : id === 'other' && data.trashBytes != null
                      ? t('trash.title') + ' · ' + bytes(data.trashBytes)
                      : part.length
                        ? t('cov.files', {
                            count: part.reduce((n, p) => n + p.files, 0).toLocaleString(),
                          })
                        : t('overview.unavailable')}
                </span>
                <span className="mt-1 text-sm font-semibold" style={{ color: 'var(--accent-ink)' }}>
                  {ar ? arabic : en}{' '}
                  <Icon name="arrowRight" size={15} className="inline rtl:rotate-180" />
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <button
        className="card mt-3 flex w-full flex-wrap items-center justify-between gap-2 p-3 text-start text-sm"
        onClick={() => window.dispatchEvent(new Event('dsa-review-projects'))}
      >
        <strong>
          {ar
            ? 'مراجعة يدوية · مساحة مستخدمة وقد تتداخل مع التوفير'
            : 'Manual review · occupied space may overlap savings'}
        </strong>
        <span>
          {ar ? 'مشاريع محلية' : 'Local projects'} · {bytes(scope.projects)}
        </span>
        <span>
          {ar ? 'ملفات شخصية ووسائط' : 'Personal & media'} · {bytes(scope.personal)}
        </span>
        <span className="linklike">{ar ? 'مراجعة المشاريع' : 'Review projects'} →</span>
      </button>
      {active && (
        <div className="mt-3">
          {active === 'developer' ? (
            <DeveloperOverview scan={scan} go={go} inspect={inspect} />
          ) : (
            <div className="card flex flex-wrap items-center gap-2 p-3">
              {data.byCategory
                .filter((c) => CATEGORY_GROUP[c.category] === active)
                .map((c) => (
                  <button
                    className="btn btn-sm"
                    key={c.category}
                    onClick={() => openExplorer(go, { scope: 'all', category: c.category })}
                  >
                    {scatLabel(t, c.category)} · {bytes(c.allocatedBytes)}
                  </button>
                ))}
              <button
                className="linklike"
                onClick={() =>
                  active === 'applications'
                    ? go('applications')
                    : active === 'media' || active === 'personal'
                      ? go('media')
                      : openExplorer(go, { scope: active === 'other' ? 'trash' : 'all' })
                }
              >
                {ar ? 'عرض التفاصيل' : 'View details'} →
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
