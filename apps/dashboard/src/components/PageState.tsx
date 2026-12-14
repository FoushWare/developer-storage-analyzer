import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { useT } from '../i18n';

/** How long a page may take to load before the dashboard offers Retry and Reload (#109). */
export const PAGE_SLOW_MS = 10_000;

function Bar({ w, h = 14 }: { w: string; h?: number }) {
  return <span className="skeleton block" style={{ width: w, height: h }} />;
}

/** A placeholder shaped like a page while its code or data loads (#113). */
export function PageSkeleton({ label, rows = 6 }: { label: string; rows?: number }) {
  return (
    <div className="card flex flex-col gap-3 p-4" role="status" aria-live="polite" aria-busy="true">
      <span className="muted text-sm">{label}</span>
      <Bar w="40%" h={28} />
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="flex items-center gap-3">
          <Bar w="18px" h={18} />
          <span className="flex-1">
            <Bar w={`${90 - ((i * 13) % 40)}%`} h={16} />
          </span>
          <Bar w="80px" h={16} />
        </span>
      ))}
    </div>
  );
}

/** What went wrong, with Retry and Reload: never a blank or endlessly loading page. */
export function PageProblem({
  title,
  description,
  detail,
  onRetry,
}: {
  title: string;
  description: string;
  detail?: string;
  onRetry?: () => void;
}) {
  const t = useT();
  return (
    <div className="card flex gap-3 p-4" role="alert" data-testid="page-problem">
      <span aria-hidden="true" style={{ color: 'var(--serious)', fontSize: 20, lineHeight: 1 }}>
        ⚠
      </span>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="font-semibold">{title}</div>
        <p className="muted text-sm">{description}</p>
        {detail && (
          <details className="muted text-xs">
            <summary className="cursor-pointer">{t('page.errorDetail')}</summary>
            <code dir="ltr" className="break-all">
              {detail}
            </code>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          {onRetry && (
            <button className="btn btn-primary" onClick={onRetry}>
              ↻ {t('page.retry')}
            </button>
          )}
          <button className="btn" onClick={() => location.reload()}>
            {t('page.reload')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Suspense fallback: a skeleton, then Retry and Reload if the page takes too long. */
export function PageLoading({ label, onRetry }: { label: string; onRetry: () => void }) {
  const t = useT();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), PAGE_SLOW_MS);
    return () => clearTimeout(id);
  }, []);
  return slow ? (
    <PageProblem title={t('page.slowTitle')} description={t('page.slowDesc')} onRetry={onRetry} />
  ) : (
    <PageSkeleton label={t('page.loading', { page: label })} />
  );
}

function ErrorView({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useT();
  return (
    <PageProblem
      title={t('page.errorTitle')}
      description={t('page.errorDesc')}
      detail={error.message}
      onRetry={onRetry}
    />
  );
}

/** Catches a page that fails to load or render, so the rest of the dashboard keeps working. */
export class PageBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { error: Error | null }
> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Dashboard page failed', error, info.componentStack);
  }
  override render() {
    return this.state.error ? (
      <ErrorView error={this.state.error} onRetry={this.props.onRetry} />
    ) : (
      this.props.children
    );
  }
}
