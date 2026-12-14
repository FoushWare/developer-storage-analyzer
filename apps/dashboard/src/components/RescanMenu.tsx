import { useEffect, useRef, useState } from 'react';
import type { ScanMode } from '@dsa/contracts';
import { useStore } from '../store';
import { useT, type MessageKey } from '../i18n';

const MODES: ScanMode[] = ['developer', 'media', 'full'];

/**
 * Rescan (#110): the button repeats the developer scan; the menu beside it offers a media
 * or full scan, or the Scan page for other folders and options.
 */
export function RescanMenu({ go }: { go: (p: string) => void }) {
  const t = useT();
  const { rescan, live } = useStore();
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
        className="btn rounded-e-none"
        disabled={Boolean(live)}
        onClick={() => rescan('developer')}
      >
        {t('overview.rescan')}
      </button>
      <button
        ref={toggle}
        className="btn rounded-s-none border-s-0 px-2"
        aria-label={t('rescan.more')}
        title={t('rescan.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={Boolean(live)}
        onClick={() => setOpen((o) => !o)}
      >
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={t('rescan.more')}
          onKeyDown={onKey}
          className="card absolute end-0 top-full z-30 mt-1 flex w-80 flex-col p-1 shadow-lg"
          data-testid="rescan-menu"
        >
          {MODES.map((m) => (
            <button
              key={m}
              role="menuitem"
              className="rounded-md px-3 py-2 text-start hover:bg-[var(--surface-2)] focus:bg-[var(--surface-2)]"
              onClick={() => {
                setOpen(false);
                void rescan(m);
              }}
            >
              <span className="block text-sm font-semibold">{t(`rescan.${m}` as MessageKey)}</span>
              <span className="muted block text-xs">{t(`rescan.${m}Desc` as MessageKey)}</span>
            </button>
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
