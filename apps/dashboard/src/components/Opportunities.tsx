import { useMemo } from 'react';
import type { ScanResult } from '@dsa/contracts';
import { bytes, CATEGORY_LABELS, familyOf } from '../format';
import { useT } from '../i18n';
import { useStore } from '../store';
import { openExplorer, opportunityGroups, personalOpportunities } from '../storageModel';
import { FAMILY_ICON } from './categoryIcons';
import { Icon } from './Icon';
import { RiskMix } from './SavingsBreakdown';

/**
 * The largest cleanup opportunities by category (Overview), from the same rule as
 * Potential savings, so the rows add up to that figure. Each row opens its items in the
 * Explorer; personal files and apps are listed apart because only the user picks them.
 */
export function OpportunitiesCard({ scan, go }: { scan: ScanResult; go: (p: string) => void }) {
  const { recommended } = useStore();
  const t = useT();
  const { groups, total } = useMemo(
    () => opportunityGroups(scan.candidates, (c) => recommended.has(c.id)),
    [scan, recommended],
  );
  const personal = useMemo(() => personalOpportunities(scan.candidates), [scan]);
  const top = groups.slice(0, 6);
  const rest = groups.slice(6);
  const restBytes = rest.reduce((a, g) => a + g.bytes, 0);
  const max = top[0]?.bytes ?? 0;
  return (
    <section
      className="card flex flex-col gap-3 p-4 md:p-5"
      aria-labelledby="opp-h"
      data-testid="opportunities"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="opp-h" className="t-section">
          {t('opp.title')}
        </h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => openExplorer(go, { scope: 'candidates', opportunities: true })}
          data-testid="opportunities-all"
        >
          {t('opp.all', { size: bytes(total) })}
          <Icon name="arrowRight" size={13} className="rtl:-scale-x-100" />
        </button>
      </div>
      {top.length === 0 ? (
        <p className="muted text-sm">{t('opp.none')}</p>
      ) : (
        <ul className="grid gap-x-6 gap-y-1 md:grid-cols-2">
          {top.map((g) => {
            const fam = familyOf(g.category);
            return (
              <li key={g.category}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-lg p-2 text-start hover:bg-[var(--surface-2)]"
                  onClick={() =>
                    openExplorer(go, {
                      scope: 'candidates',
                      opportunities: true,
                      candidateCategory: g.category,
                    })
                  }
                  data-testid="opportunity"
                  data-category={g.category}
                >
                  <span
                    className="kpi-icon h-9 w-9"
                    style={{
                      background: `color-mix(in srgb, ${fam.color} 18%, transparent)`,
                      color: fam.color,
                    }}
                    aria-hidden="true"
                  >
                    <Icon name={FAMILY_ICON[fam.id] ?? 'folder'} size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {CATEGORY_LABELS[g.category]}
                      </span>
                      <span className="tabular text-sm font-semibold">{bytes(g.bytes)}</span>
                    </span>
                    <span className="meter mt-1 h-1.5" aria-hidden="true">
                      <span
                        style={{
                          width: `${max > 0 ? Math.max(2, (g.bytes / max) * 100) : 0}%`,
                          background: fam.color,
                        }}
                      />
                    </span>
                    <span className="muted mt-1 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate">
                        {t('savings.cat.items', { count: g.items.length })}
                        {g.recommended.count > 0 &&
                          ` · ${t('savings.cat.recommended', { count: g.recommended.count })}`}
                      </span>
                      <RiskMix risks={g.risks} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rest.length > 0 && (
        <p className="muted text-xs">
          {t('opp.more', { count: rest.length, size: bytes(restBytes) })}
        </p>
      )}
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-3 text-sm"
        style={{ borderColor: 'var(--hair)' }}
        data-testid="opportunities-also"
      >
        <span className="muted">{t('opp.alsoLabel')}</span>
        {personal.count > 0 && (
          <button type="button" className="linklike" onClick={() => go('media')}>
            {t('opp.personal', { count: personal.count, size: bytes(personal.bytes) })}
          </button>
        )}
        <button type="button" className="linklike" onClick={() => go('applications')}>
          {t('opp.apps')}
        </button>
      </div>
      <p className="subtle text-xs">{t('opp.note')}</p>
    </section>
  );
}
