import { useMemo } from 'react';
import type { Candidate } from '@dsa/contracts';
import { outermostOnly, reclaimableTotal, savingsSummary } from '@dsa/contracts/selection';
import { bytes } from '../format';
import { useT, type MessageKey } from '../i18n';
import { Icon } from './Icon';

/** Why an opportunity is not recommended, in a few plain groups. */
type Why = 'risk' | 'method' | 'shared' | 'choice' | 'other';
function whyOf(c: Candidate): Why {
  if (c.risk !== 'low') return 'risk';
  if (c.cleanup.method !== 'trash') return 'method';
  if (c.sizes.sharedBytes > 0) return 'shared';
  const r = c.recommendation?.reason ?? '';
  if (/app(lication)? data|unique to you|confidence|regenerate/i.test(r)) return 'choice';
  return 'other';
}

/**
 * Potential savings, split into what is recommended (low risk, goes to the Trash) and
 * what needs the user's own review, with the reasons. Same rule as the Overview figure,
 * so the parts always add up to it.
 */
export function SavingsBreakdown({
  candidates,
  recommended,
  onShow,
}: {
  candidates: readonly Candidate[];
  recommended: ReadonlySet<string>;
  /** Show only recommended (true), only the rest (false) or all (null). */
  onShow?: (recommendedOnly: boolean | null) => void;
}) {
  const t = useT();
  const s = useMemo(
    () => savingsSummary(candidates, (c) => recommended.has(c.id)),
    [candidates, recommended],
  );
  const rest = useMemo(() => {
    const others = outermostOnly(s.opportunities).filter((c) => !recommended.has(c.id));
    const groups = new Map<Why, Candidate[]>();
    for (const c of others) groups.set(whyOf(c), [...(groups.get(whyOf(c)) ?? []), c]);
    return {
      total: reclaimableTotal(others),
      groups: [...groups.entries()]
        .map(([why, items]) => ({ why, count: items.length, bytes: reclaimableTotal(items).bytes }))
        .sort((a, b) => b.bytes - a.bytes),
    };
  }, [s, recommended]);
  const total = s.potential.bytes;
  const pct = (b: number) => (total > 0 ? Math.max(b > 0 ? 1 : 0, (b / total) * 100) : 0);
  return (
    <section className="card flex flex-col gap-3 p-4" data-testid="savings-breakdown">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="t-section">{t('savings.title')}</h2>
        <span className="text-sm">
          <span
            className="t-figure text-xl"
            style={{ color: 'var(--good-ink)' }}
            data-testid="savings-total"
          >
            {bytes(total)}
          </span>{' '}
          <span className="muted">{t('savings.fromCount', { count: s.opportunities.length })}</span>
        </span>
      </div>
      <div
        className="meter h-3"
        role="img"
        aria-label={t('savings.barLabel', {
          rec: bytes(s.recommended.bytes),
          rest: bytes(rest.total.bytes),
        })}
      >
        <span style={{ width: `${pct(s.recommended.bytes)}%`, background: 'var(--good)' }} />
        <span style={{ width: `${pct(rest.total.bytes)}%`, background: 'var(--warning)' }} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          className="panel-quiet flex items-start gap-2 p-3 text-start"
          onClick={() => onShow?.(true)}
          data-testid="savings-recommended"
        >
          <span
            className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: 'var(--good)' }}
            aria-hidden="true"
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">
              {t('savings.recommended', { size: bytes(s.recommended.bytes) })}
            </span>
            <span className="muted block text-xs">
              {t('savings.recommendedDesc', { count: s.recommended.items.length })}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="panel-quiet flex items-start gap-2 p-3 text-start"
          onClick={() => onShow?.(false)}
          data-testid="savings-review"
        >
          <span
            className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: 'var(--warning)' }}
            aria-hidden="true"
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold">
              {t('savings.review', { size: bytes(rest.total.bytes) })}
            </span>
            <span className="muted block text-xs">
              {rest.groups.length
                ? rest.groups
                    .map((g) =>
                      t(`savings.why.${g.why}` as MessageKey, {
                        count: g.count,
                        size: bytes(g.bytes),
                      }),
                    )
                    .join(t('common.listSep'))
                : t('savings.reviewNone')}
            </span>
          </span>
        </button>
      </div>
      <p className="subtle flex items-center gap-1.5 text-xs">
        <Icon name="info" size={13} />
        {t('savings.note')}
      </p>
    </section>
  );
}
