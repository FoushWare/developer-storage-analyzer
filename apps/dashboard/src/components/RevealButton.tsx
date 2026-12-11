import { useEffect, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { revealFailed, revealHint, revealStrings } from '../strings/reveal';
import { useT } from '../i18n';

/**
 * Opens the item's containing folder in Finder / File Explorer / the file manager with
 * the item selected, so it can be inspected before cleanup. Read-only: the server only
 * accepts paths from the latest scan or the read-only explorer, and never opens the item.
 */
export function RevealButton({
  path,
  name,
  compact = false,
  onResult,
}: {
  path: string | null | undefined;
  name: string;
  /** Short label for table rows; the accessible name always says what opens. */
  compact?: boolean;
  /** Report the result to the caller (toast, notice); otherwise it is shown inline. */
  onResult?: (ok: boolean, message: string) => void;
}) {
  const { session } = useStore();
  useT(); // re-render on language change
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 4000);
    return () => clearTimeout(timer);
  }, [status]);
  if (!session?.revealSupported || !path) return null;
  const s = revealStrings(session.platform);
  const report = (ok: boolean, text: string) =>
    onResult ? onResult(ok, text) : setStatus({ ok, text });
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        className={compact ? 'btn btn-sm' : 'btn'}
        aria-label={compact ? s.aria(name) : undefined}
        title={revealHint()}
        data-testid="reveal"
        onClick={() =>
          api
            .reveal(path)
            .then(() => report(true, s.success))
            .catch((e: unknown) => report(false, (e as Error).message || revealFailed()))
        }
      >
        {compact ? s.short : s.label}
      </button>
      {!onResult && (
        <span
          role="status"
          className="text-xs"
          style={status && !status.ok ? { color: 'var(--critical)' } : undefined}
        >
          {status ? status.text : ''}
        </span>
      )}
    </span>
  );
}
