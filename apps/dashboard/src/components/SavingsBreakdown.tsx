import { ProjectSavings } from '../components/ProjectSavings';
import { useMemo, useState } from 'react';
import type { Candidate } from '@dsa/contracts';
import { outermostOnly, reclaimableTotal, savingsSummary } from '@dsa/contracts/selection';
import { bytes, CATEGORY_LABELS, familyOf } from '../format';
import { useT, type MessageKey } from '../i18n';
import { useStore } from '../store';
import {
  openExplorer,
  opportunityGroups,
  personalOpportunities,
  type OpportunityGroup,
} from '../storageModel';
import { FAMILY_ICON } from './categoryIcons';
import { Icon } from './Icon';
import { RevealButton } from './RevealButton';
import { RiskBadge } from './ui';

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
  onCategory,
  onDetails,
  go,
}: {
  candidates: readonly Candidate[];
  recommended: ReadonlySet<string>;
  /** Show only recommended (true), only the rest (false) or all (null). */
  onShow?: (recommendedOnly: boolean | null) => void;
  /** Filter the list below to one category. */
  onCategory?: (category: string) => void;
  onDetails?: (c: Candidate) => void;
  go?: (p: string) => void;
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
      {go && <ProjectSavings go={go} />}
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
      <OpportunityCategories
        candidates={candidates}
        recommended={recommended}
        onCategory={onCategory}
        onDetails={onDetails}
      />
      <AlsoYourChoice candidates={candidates} go={go} />
      {go && (
        <section>
          <h3 className="t-section">{t('trash.title')}</h3>
          <button className="linklike text-sm" onClick={() => openExplorer(go, { scope: 'trash' })}>
            {t('capacity.separate')}
          </button>
        </section>
      )}
      <p className="subtle flex items-center gap-1.5 text-xs">
        <Icon name="info" size={13} />
        {t('savings.note')}
      </p>
    </section>
  );
}

const METHOD_KEY = {
  trash: 'savings.method.trash',
  native: 'savings.method.native',
  delete: 'savings.method.delete',
} as const;

/** Potential savings by category: size, items, risk, method, and the items themselves. */
function OpportunityCategories({
  candidates,
  recommended,
  onCategory,
  onDetails,
}: {
  candidates: readonly Candidate[];
  recommended: ReadonlySet<string>;
  onCategory?: (category: string) => void;
  onDetails?: (c: Candidate) => void;
}) {
  const t = useT();
  const sections = ['dependencies', 'developer', 'other'] as const;
  const { grouped, total } = useMemo(() => {
    const savings = savingsSummary(candidates, (c) => recommended.has(c.id));
    // Deduplicate across sections before splitting mixed ecosystems such as Python.
    const bySection: Record<'developer' | 'dependencies' | 'other', Candidate[]> = {
      developer: [],
      dependencies: [],
      other: [],
    };
    for (const c of outermostOnly(savings.opportunities)) {
      if (
        c.artifactKind === 'dependencies' ||
        c.artifactKind === 'build' ||
        c.category === 'node' ||
        c.category === 'build-artifacts'
      )
        bySection.dependencies.push(c);
      else if (
        ['other', 'design', 'app-leftovers', 'browser-caches', 'backups'].includes(c.category)
      )
        bySection.other.push(c);
      else bySection.developer.push(c);
    }
    const group = (items: Candidate[]) =>
      opportunityGroups(items, (c) => recommended.has(c.id)).groups;
    return {
      grouped: {
        developer: group(bySection.developer),
        dependencies: group(bySection.dependencies),
        other: group(bySection.other),
      },
      total: savings.potential.bytes,
    };
  }, [candidates, recommended]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div data-testid="savings-categories">
      {sections.map((key) => {
        const list = grouped[key];
        if (!list.length) return null;
        const count = list.reduce((n, g) => n + g.items.length, 0);
        const size = list.reduce((n, g) => n + g.bytes, 0);
        return (
          <section key={key} className="mt-3">
            <h3 className="t-section">
              {t(
                key === 'dependencies'
                  ? 'capacity.dependencies'
                  : key === 'other'
                    ? 'capacity.more'
                    : 'capacity.dev',
              )}
            </h3>
            <p className="muted text-xs">
              {t('savings.cat.items', { count })} · {bytes(size)}
            </p>
            <ul>
              {list.map((g) => (
                <CategoryRow
                  key={g.category}
                  g={g}
                  total={total}
                  open={open === g.items[0]!.id}
                  onToggle={() => setOpen(open === g.items[0]!.id ? null : g.items[0]!.id)}
                  onCategory={onCategory}
                  onDetails={onDetails}
                  recommended={recommended}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function CategoryRow({
  g,
  total,
  open,
  onToggle,
  onCategory,
  onDetails,
  recommended,
}: {
  g: OpportunityGroup;
  total: number;
  open: boolean;
  onToggle: () => void;
  onCategory?: (category: string) => void;
  onDetails?: (c: Candidate) => void;
  recommended: ReadonlySet<string>;
}) {
  const t = useT();
  const { selection, toggle, setSelection } = useStore();
  const fam = familyOf(g.category);
  const label = CATEGORY_LABELS[g.category];
  const pct = total > 0 ? Math.max(g.bytes > 0 ? 1 : 0, (g.bytes / total) * 100) : 0;
  const recIds = g.items.filter((c) => recommended.has(c.id)).map((c) => c.id);
  const allRecSelected = recIds.length > 0 && recIds.every((id) => selection.has(id));
  const methods = (['trash', 'native', 'delete'] as const).filter((m) => g.methods[m] > 0);
  const panel = `opp-${g.items[0]!.id}`;
  return (
    <li
      className="border-t py-2"
      style={{ borderColor: 'var(--hair)' }}
      data-testid="savings-category"
      data-category={g.category}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panel}
          data-testid="savings-category-toggle"
        >
          <Icon
            name="chevron"
            size={13}
            className={`subtle shrink-0 transition-transform ${open ? 'rotate-90' : 'rtl:-scale-x-100'}`}
          />
          <span
            className="kpi-icon h-8 w-8 shrink-0"
            style={{
              background: `color-mix(in srgb, ${fam.color} 18%, transparent)`,
              color: fam.color,
            }}
            aria-hidden="true"
          >
            <Icon name={FAMILY_ICON[fam.id] ?? 'folder'} size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium">{label}</span>
              <span className="tabular text-sm font-semibold">{bytes(g.bytes)}</span>
            </span>
            <span className="meter mt-1 h-1.5" aria-hidden="true">
              <span style={{ width: `${pct}%`, background: fam.color }} />
            </span>
            <span className="muted mt-1 block text-xs">
              {t('savings.cat.items', { count: g.items.length })}
              {g.recommended.count > 0 &&
                ` · ${t('savings.cat.recommended', { count: g.recommended.count })}`}
              {` · ${methods.map((m) => t(METHOD_KEY[m])).join(t('common.listSep'))}`}
              {g.unknown > 0 && ` · ${t('savings.cat.unknown', { count: g.unknown })}`}
            </span>
          </span>
        </button>
        <RiskMix risks={g.risks} />
      </div>
      {open && (
        <div
          id={panel}
          className="mt-2 flex flex-col gap-2 ps-6"
          data-testid="savings-category-items"
        >
          <div className="flex flex-wrap gap-2">
            {recIds.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={allRecSelected}
                onClick={() => setSelection([...selection, ...recIds])}
                data-testid="savings-category-select-rec"
              >
                {t('savings.cat.selectRec', { count: recIds.length })}
              </button>
            )}
            {onCategory && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => onCategory(g.category)}
                data-testid="savings-category-show"
              >
                {t('savings.cat.showList', { name: label })}
              </button>
            )}
          </div>
          <ul className="flex flex-col">
            {g.items.slice(0, 12).map((c) => (
              <li
                key={c.id}
                className="flex items-center gap-2 border-t py-1.5 text-sm"
                style={{ borderColor: 'var(--hair)' }}
              >
                <input
                  type="checkbox"
                  aria-label={t('common.selectItem', { name: c.displayName })}
                  checked={selection.has(c.id)}
                  onChange={(e) => toggle(c.id, e.target.checked)}
                />
                <span className="min-w-0 flex-1 truncate">
                  {c.displayName}
                  {recommended.has(c.id) && (
                    <span className="chip chip-rec ms-2 text-[11px]">
                      ★ {t('origin.recommended')}
                    </span>
                  )}
                </span>
                <span className="tabular muted whitespace-nowrap text-xs">
                  {bytes(c.sizes.reclaimableBytes)}
                </span>
                <RiskBadge risk={c.risk} />
                {onDetails && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onDetails(c)}
                    aria-label={t('common.detailsFor', { name: c.displayName })}
                  >
                    {t('common.details')}
                  </button>
                )}
                <RevealButton path={c.path} name={c.displayName} compact />
              </li>
            ))}
          </ul>
          {g.items.length > 12 && onCategory && (
            <button
              type="button"
              className="linklike self-start text-xs"
              onClick={() => onCategory(g.category)}
            >
              {t('savings.cat.more', { count: g.items.length - 12 })}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Opportunities that need the user's own choice and are not in the estimate. */
function AlsoYourChoice({
  candidates,
  go,
}: {
  candidates: readonly Candidate[];
  go?: (p: string) => void;
}) {
  const t = useT();
  const personal = useMemo(() => personalOpportunities(candidates), [candidates]);
  if (!go) return null;
  return (
    <div className="panel-quiet flex flex-col gap-1.5 p-3 text-sm" data-testid="savings-also">
      <h3 className="t-section">{t('capacity.media')}</h3>
      <span>{t('savings.also.title')}</span>
      {personal.count > 0 && (
        <button
          type="button"
          className="linklike self-start text-start"
          onClick={() => go('media')}
        >
          {t('savings.also.personal', { count: personal.count, size: bytes(personal.bytes) })}
        </button>
      )}
      <button
        type="button"
        className="linklike self-start text-start"
        onClick={() => go('applications')}
      >
        {t('savings.also.apps')}
      </button>
      <span className="subtle text-xs">{t('savings.also.note')}</span>
    </div>
  );
}

/** One risk level as a badge; a mix as a short count per level (never the worst alone). */
export function RiskMix({ risks }: { risks: OpportunityGroup['risks'] }) {
  const t = useT();
  const levels = (['low', 'medium', 'high'] as const).filter((r) => risks[r] > 0);
  if (levels.length === 1) return <RiskBadge risk={levels[0]!} />;
  return (
    <span className="chip whitespace-nowrap text-xs" data-testid="risk-mix">
      {t('savings.riskMix', {
        list: levels.map((r) => t(`savings.risk.${r}`, { count: risks[r] })).join(' · '),
      })}
    </span>
  );
}
