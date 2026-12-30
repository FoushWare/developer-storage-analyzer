import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';
import type { RiskLevel } from '@dsa/contracts';
import { useT, type MessageKey } from '../i18n';

const RISK_STYLE: Record<RiskLevel, { color: string; icon: string; label: MessageKey }> = {
  low: { color: 'var(--good)', icon: '●', label: 'risk.lowRisk' },
  medium: { color: 'var(--warning)', icon: '▲', label: 'risk.mediumRisk' },
  high: { color: 'var(--critical)', icon: '■', label: 'risk.highRisk' },
  protected: { color: 'var(--protected)', icon: '⊘', label: 'risk.protected' },
};

/** Risk is always icon + label + colour, never colour alone. */
export function RiskBadge({ risk }: { risk: RiskLevel }) {
  const s = RISK_STYLE[risk];
  const t = useT();
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium"
      style={{
        background: `color-mix(in srgb, ${s.color} 13%, transparent)`,
        color: 'var(--ink)',
      }}
    >
      <span aria-hidden="true" style={{ color: s.color }}>
        {s.icon}
      </span>
      {t(s.label)}
    </span>
  );
}
export const riskColor = (r: RiskLevel) => RISK_STYLE[r].color;
export const riskIcon = (r: RiskLevel) => RISK_STYLE[r].icon;

export function Stat({
  label,
  value,
  hint,
  emphasis,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div className="card p-4">
      <div className="t-eyebrow">{label}</div>
      <div className="t-figure mt-1" style={emphasis ? { color: 'var(--good-ink)' } : undefined}>
        {value}
      </div>
      {hint && <div className="muted mt-1 text-xs">{hint}</div>}
    </div>
  );
}

export function Section({
  title,
  actions,
  children,
  description,
  titleTip,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  description?: ReactNode;
  /** Short help shown on demand next to the title instead of a paragraph. */
  titleTip?: string;
}) {
  return (
    <section className="card min-w-0 p-4 md:p-5" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="t-section flex items-center gap-1">
            {title}
            {titleTip && <Tip text={titleTip} />}
          </h2>
          {description && <p className="muted mt-0.5 text-sm">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="relative min-w-0 overflow-x-auto">{children}</div>
    </section>
  );
}

export function Empty({
  title,
  children,
  action,
  icon,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="card flex flex-col items-center gap-2 p-10 text-center">
      <span
        className="mb-1 grid h-12 w-12 place-items-center rounded-full"
        style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}
        aria-hidden="true"
      >
        <Icon name={icon ?? 'folder'} size={22} />
      </span>
      <div className="text-lg font-semibold">{title}</div>
      {children && <div className="muted max-w-lg text-sm">{children}</div>}
      {action}
    </div>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: 'info' | 'warning' | 'error' | 'success';
  children: ReactNode;
}) {
  const color =
    tone === 'error'
      ? 'var(--critical)'
      : tone === 'warning'
        ? 'var(--warning)'
        : tone === 'success'
          ? 'var(--good)'
          : 'var(--accent)';
  const icon: IconName =
    tone === 'error'
      ? 'x'
      : tone === 'warning'
        ? 'warning'
        : tone === 'success'
          ? 'checkCircle'
          : 'info';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className="flex gap-2.5 rounded-[var(--r)] border p-3 text-sm"
      style={{
        borderColor: `color-mix(in srgb, ${color} 40%, var(--hair))`,
        background: `color-mix(in srgb, ${color} 7%, var(--surface))`,
      }}
    >
      <span className="mt-0.5 shrink-0" style={{ color }}>
        <Icon name={icon} size={16} />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Accessible modal built on the native <dialog> element: `showModal()` makes the rest of
 * the page inert (focus stays inside), Escape closes it unless `locked` (for example while
 * a cleanup runs), and focus returns to the element that opened it.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  locked = false,
  wide = false,
  describedBy,
  testId,
  variant = 'dialog',
  subtitle,
}: {
  /** `drawer` docks the dialog to the inline-end edge (item details). */
  variant?: 'dialog' | 'drawer';
  subtitle?: ReactNode;
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Ignore Escape and hide the close button (an action is running). */
  locked?: boolean;
  wide?: boolean;
  describedBy?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const t = useT();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    if (open) return;
    const el = opener.current as HTMLElement | null;
    opener.current = null;
    if (el && typeof el.focus === 'function' && el.isConnected) el.focus();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        if (locked) e.preventDefault();
      }}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      data-testid={testId}
      className={
        variant === 'drawer'
          ? `card drawer p-0 ${wide ? 'drawer-wide' : ''}`
          : `card m-auto p-0 ${wide ? 'w-[min(860px,94vw)]' : 'w-[min(640px,92vw)]'}`
      }
      style={{ color: 'var(--ink)' }}
    >
      <div
        className="flex shrink-0 items-start justify-between gap-3 border-b px-5 py-4"
        style={{ borderColor: 'var(--hair)' }}
      >
        <div className="min-w-0">
          <h2 id={titleId} className="t-section break-words">
            {title}
          </h2>
          {open && subtitle && <div className="muted mt-0.5 text-xs">{subtitle}</div>}
        </div>
        {!locked && (
          <button className="icon-btn -me-2" onClick={onClose} aria-label={t('common.closeDialog')}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {/* Closed dialogs render no content: nothing hidden stays in the page or its searches. */}
      <div
        className={`overflow-auto p-5 text-sm ${variant === 'drawer' ? 'min-h-0 flex-1' : 'max-h-[68vh]'}`}
      >
        {open && children}
      </div>
      {open && footer && (
        <div
          className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--hair)', background: 'var(--surface-2)' }}
        >
          {footer}
        </div>
      )}
    </dialog>
  );
}

export function ProgressBar({
  indeterminate,
  value,
  label,
}: {
  indeterminate?: boolean;
  value?: number;
  label?: string;
}) {
  const t = useT();
  return (
    <div
      className="relative h-2 w-full overflow-hidden rounded-full"
      style={{ background: 'var(--surface-2)' }}
      role="progressbar"
      aria-label={label ?? t('scan.progress')}
      aria-valuemin={indeterminate ? undefined : 0}
      aria-valuemax={indeterminate ? undefined : 100}
      aria-valuenow={indeterminate ? undefined : value}
      aria-busy={indeterminate}
    >
      <div
        className={`absolute inset-y-0 rounded-full ${indeterminate ? 'indeterminate w-2/5' : ''}`}
        style={{ background: 'var(--accent)', width: indeterminate ? undefined : `${value ?? 0}%` }}
      />
    </div>
  );
}

export function Tip({ text }: { text: string }) {
  return (
    <span
      className="subtle ms-1 inline-flex cursor-help align-middle"
      title={text}
      aria-label={text}
      role="note"
      tabIndex={0}
    >
      <Icon name="info" size={13} />
    </span>
  );
}

/* ─── Shell-level primitives ──────────────────────────────────────────────── */

const ACTIONS_ID = 'page-actions';

/**
 * A page's primary actions, shown in the shared page header (top end). Rendered through a
 * portal so every page has its actions in the same place.
 */
export function PageActions({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById(ACTIONS_ID)), []);
  return el ? createPortal(children, el) : null;
}
export const PAGE_ACTIONS_ID = ACTIONS_ID;

const STATUS_ID = 'page-status';
/** A one-line status shown under the page title (the Overview's scan status). */
export function PageStatus({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById(STATUS_ID)), []);
  return el ? createPortal(children, el) : null;
}
export const PAGE_STATUS_ID = STATUS_ID;

/** A figure tile: icon, label, value and an optional hint. */
export function Kpi({
  icon,
  label,
  value,
  hint,
  tone = 'accent',
  testId,
  onClick,
  actionLabel,
}: {
  icon: IconName;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'accent' | 'good' | 'warning' | 'neutral' | 'personal';
  testId?: string;
  /** Makes the whole card a button that opens what the figure is made of. */
  onClick?: () => void;
  actionLabel?: string;
}) {
  const color =
    tone === 'good'
      ? 'var(--good)'
      : tone === 'warning'
        ? 'var(--warning)'
        : tone === 'neutral'
          ? 'var(--ink-2)'
          : tone === 'personal'
            ? 'var(--cat-personal)'
            : 'var(--accent)';
  const ink =
    tone === 'good' ? 'var(--good-ink)' : tone === 'accent' ? 'var(--accent-ink)' : 'var(--ink)';
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      className={`card kpi${onClick ? ' kpi-link' : ''}`}
      data-testid={testId}
      {...(onClick ? { type: 'button' as const, onClick, title: actionLabel } : {})}
    >
      <span
        className="kpi-icon"
        style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
      >
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0">
        <div className="muted line-clamp-2 text-xs font-medium">{label}</div>
        <div className="t-figure truncate" style={{ color: ink }}>
          {value}
        </div>
        {hint && <div className="subtle line-clamp-2 text-xs">{hint}</div>}
      </div>
      {onClick && (
        <Icon name="chevron" size={16} className="subtle ms-auto shrink-0 rtl:rotate-180" />
      )}
    </Tag>
  );
}

/** Progressive disclosure: a quiet summary line that opens details. */
export function Disclosure({
  summary,
  children,
  defaultOpen,
  className = '',
  testId,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <details className={`disclosure ${className}`} open={defaultOpen} data-testid={testId}>
      <summary className="text-sm font-medium">
        <Icon name="chevron" size={14} className="chev subtle" />
        {summary}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Search box with an icon. */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  className = '',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label: string;
  className?: string;
}) {
  return (
    <span className={`search-field ${className}`}>
      <Icon name="scan" size={14} />
      <input
        type="search"
        className="input w-full"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  );
}

/** Grid / list (or table / treemap) switch: icon buttons with names for screen readers. */
export function ViewToggle<V extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: V;
  onChange: (v: V) => void;
  options: Array<{ id: V; icon: IconName; label: string; testId?: string }>;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          title={o.label}
          data-testid={o.testId}
        >
          <Icon name={o.icon} size={14} />
          <span className="sr-only sm:not-sr-only">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A compact labelled select for toolbars (the label stays for screen readers). */
export function ToolbarSelect({
  label,
  value,
  onChange,
  children,
  showLabel = false,
}: {
  label: string;
  value: string | number;
  onChange: (v: string) => void;
  children: ReactNode;
  showLabel?: boolean;
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs">
      <span className={showLabel ? 'muted' : 'sr-only'}>{label}</span>
      <select
        aria-label={label}
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </label>
  );
}
