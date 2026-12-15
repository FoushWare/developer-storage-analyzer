import { useEffect, useRef, useState } from 'react';
import type { ScanMode } from '@dsa/contracts';
import { useStore } from '../store';
import { useT, type MessageKey } from '../i18n';
import { Icon } from './Icon';
import { duration } from '../format';

const MODES: ScanMode[] = ['full', 'developer', 'media'];
/** Full disk analysis is an explicit advanced action: it can take a long time. */
const ADVANCED: ScanMode[] = ['disk'];

/**
 * Rescan: the button repeats the full storage scan (developer storage plus media); the menu
 * beside it offers developer-only and media-only scans, or the Scan page for other options.
 */
export function RescanMenu({ go }: { go: (p: string) => void }) {
  const t = useT();
  const { rescan, live, scan } = useStore();
  const lastDisk =
    scan?.mode === 'disk' && scan.status === 'completed' ? duration(scan.durationMs) : null;
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const items = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus();
    }
  };

  return (
    <div className="relative flex" ref={wrap}>
      <button
        className="btn btn-primary rounded-e-none"
        disabled={Boolean(live)}
        onClick={() => rescan('full')}
      >
        <Icon name="refresh" size={14} />
        {t('overview.rescan')}
      </button>
      <button
        ref={toggle}
        className="btn btn-primary rounded-s-none px-2"
        style={{ borderInlineStartColor: 'color-mix(in srgb, #fff 35%, var(--accent))' }}
        aria-label={t('rescan.more')}
        title={t('rescan.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={Boolean(live)}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={t('rescan.more')}
          onKeyDown={onKey}
          className="card absolute end-0 top-full z-40 mt-1 flex w-80 flex-col p-1"
          style={{ boxShadow: 'var(--shadow-2)' }}
          data-testid="rescan-menu"
        >
          {[...MODES, ...ADVANCED].map((m) => (
            <div key={m} className="flex flex-col">
              {m === ADVANCED[0] && (
                <div
                  className="muted mt-1 border-t px-3 pt-2 text-xs font-semibold uppercase"
                  style={{ borderColor: 'var(--hair)' }}
                  role="presentation"
                >
                  {t('rescan.advanced')}
                </div>
              )}
              <button
                role="menuitem"
                className="rounded-md px-3 py-2 text-start hover:bg-[var(--surface-2)] focus:bg-[var(--surface-2)]"
                onClick={() => {
                  setOpen(false);
                  void rescan(m);
                }}
              >
                <span className="block text-sm font-semibold">
                  {t(`rescan.${m}` as MessageKey)}
                </span>
                <span className="muted block text-xs">{t(`rescan.${m}Desc` as MessageKey)}</span>
                {m === 'disk' && lastDisk && (
                  <span className="muted block text-xs" data-testid="rescan-disk-last">
                    {t('rescan.diskLast', { duration: lastDisk })}
                  </span>
                )}
              </button>
            </div>
          ))}
          <button
            role="menuitem"
            className="rounded-md border-t px-3 py-2 text-start text-sm hover:bg-[var(--surface-2)] focus:bg-[var(--surface-2)]"
            style={{ borderColor: 'var(--hair)' }}
            onClick={() => {
              setOpen(false);
              go('scan');
            }}
          >
            {t('rescan.custom')}
          </button>
        </div>
      )}
    </div>
  );
}
