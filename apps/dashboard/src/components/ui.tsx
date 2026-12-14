import { useEffect, useId, useRef, type ReactNode } from 'react';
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
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{ borderColor: 'var(--hair)' }}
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
      <div className="muted text-xs font-medium uppercase tracking-wide">{label}</div>
      <div
        className={`mt-1 text-2xl font-semibold ${emphasis ? '' : ''}`}
        style={emphasis ? { color: 'var(--good-ink)' } : undefined}
      >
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
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  description?: ReactNode;
}) {
  return (
    <section className="card min-w-0 p-4" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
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
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center gap-2 p-10 text-center">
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
  const icon = tone === 'error' ? '✗' : tone === 'warning' ? '!' : tone === 'success' ? '✓' : 'i';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className="card flex gap-3 p-3 text-sm"
      style={{ borderInlineStart: `4px solid ${color}` }}
    >
      <span aria-hidden="true" className="font-bold" style={{ color }}>
        {icon}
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
}: {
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
      className={`card m-auto p-0 ${wide ? 'w-[min(860px,94vw)]' : 'w-[min(640px,92vw)]'}`}
      style={{ color: 'var(--ink)' }}
    >
      <div
        className="flex items-center justify-between gap-3 border-b p-4"
        style={{ borderColor: 'var(--hair)' }}
      >
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        {!locked && (
          <button className="btn" onClick={onClose} aria-label={t('common.closeDialog')}>
            ✕
          </button>
        )}
      </div>
      {/* Closed dialogs render no content: nothing hidden stays in the page or its searches. */}
      <div className="max-h-[68vh] overflow-auto p-4 text-sm">{open && children}</div>
      {open && footer && (
        <div
          className="flex flex-wrap justify-end gap-2 border-t p-4"
          style={{ borderColor: 'var(--hair)' }}
        >
          {footer}
        </div>
      )}
    </dialog>
  );
}

export function ProgressBar({ indeterminate, value }: { indeterminate?: boolean; value?: number }) {
  const t = useT();
  return (
    <div
      className="relative h-2 w-full overflow-hidden rounded-full"
      style={{ background: 'var(--surface-2)' }}
      role="progressbar"
      aria-label={t('scan.progress')}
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
      className="muted ms-1 cursor-help text-xs"
      title={text}
      aria-label={text}
      role="note"
      tabIndex={0}
    >
      ⓘ
    </span>
  );
}
