import { useEffect, useState } from 'react';
import type { Candidate } from '@dsa/contracts';
import { canOpenWithDefaultApp, previewTypeOf } from '@dsa/contracts/media';
import { api } from '../api';
import { useStore } from '../store';
import { copyText, useDisplayPath } from '../privacy';
import { bytes, when } from '../format';
import { Modal, RiskBadge } from './ui';
import { RevealButton } from './RevealButton';
import { mediaKindLabel, MEDIA_SVG } from './mediaLabels';
import { Icon } from './Icon';
import { useT, ltr } from '../i18n';

/**
 * Details and preview of one media file (#105). The preview streams from the loopback
 * server by candidate id (never by path), inside a sandboxed response, and only for
 * image, video and audio formats the browser plays itself; documents, archives and
 * installers are never rendered or run here. "Open" hands the file to the default app
 * and is refused for anything that could run (installers, archives, disk images).
 */
export function MediaDetails({
  candidate: c,
  items,
  onNavigate,
  onClose,
  copies,
  canOpen,
}: {
  candidate: Candidate | null;
  items: Candidate[];
  onNavigate: (c: Candidate) => void;
  onClose: () => void;
  copies: number;
  canOpen: boolean;
}) {
  const t = useT();
  const dp = useDisplayPath();
  const { selection, toggle } = useStore();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setNote(null);
    setFailed(false);
  }, [c?.id]);
  if (!c || !c.media)
    return (
      <Modal open={false} onClose={onClose} title="">
        {null}
      </Modal>
    );
  const type = previewTypeOf(c.media.extension);
  const url = type ? api.mediaUrl(c.id) : null;
  const index = items.findIndex((x) => x.id === c.id);
  const prev = index > 0 ? items[index - 1] : null;
  const next = index >= 0 && index < items.length - 1 ? items[index + 1] : null;
  const selected = selection.has(c.id);
  const openable = canOpen && canOpenWithDefaultApp(c.media.kind, c.media.extension);

  const open = async () => {
    try {
      await api.openMedia(c.id);
      setNote({ ok: true, text: t('mediaPage.opened') });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    }
  };
  const copy = async () => {
    const ok = await copyText(c.path ?? '');
    setNote({ ok, text: ok ? t('mediaPage.copied') : t('mediaPage.copyFailed') });
  };

  return (
    <Modal
      open
      wide
      variant="drawer"
      onClose={onClose}
      title={c.displayName}
      testId="media-details"
      footer={
        <>
          <button className="btn" disabled={!prev} onClick={() => prev && onNavigate(prev)}>
            {t('mediaPage.prev')}
          </button>
          <button className="btn" disabled={!next} onClick={() => next && onNavigate(next)}>
            {t('mediaPage.next')}
          </button>
          <span className="flex-1" />
          <button
            className={selected ? 'btn' : 'btn btn-primary'}
            disabled={!c.eligible}
            onClick={() => toggle(c.id, !selected)}
            data-testid="media-select"
          >
            {selected ? t('mediaPage.deselect') : t('mediaPage.selectTrash')}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 md:flex-row">
        <div
          className="media-thumb flex min-h-48 items-center justify-center overflow-hidden rounded-lg md:w-1/2"
          data-testid="media-preview"
        >
          {url && !failed && type === 'image' && (
            <img
              src={url}
              alt={t('mediaPage.previewOf', { name: c.displayName })}
              className="max-h-[52vh] w-full object-contain"
              onError={() => setFailed(true)}
            />
          )}
          {url && !failed && type === 'video' && (
            <video
              src={url}
              controls
              preload="metadata"
              className="max-h-[52vh] w-full"
              onError={() => setFailed(true)}
              aria-label={t('mediaPage.previewOf', { name: c.displayName })}
            />
          )}
          {url && !failed && type === 'audio' && (
            <div className="flex w-full flex-col items-center gap-3 p-4">
              <span aria-hidden="true" className="text-4xl">
                <Icon name="music" size={40} strokeWidth={1.5} />
              </span>
              <audio
                src={url}
                controls
                preload="metadata"
                className="w-full"
                onError={() => setFailed(true)}
                aria-label={t('mediaPage.previewOf', { name: c.displayName })}
              />
            </div>
          )}
          {(!url || failed) && (
            <div className="flex flex-col items-center gap-2 p-6 text-center">
              <span aria-hidden="true" className="text-4xl">
                <Icon name={MEDIA_SVG[c.media.kind]} size={40} strokeWidth={1.5} />
              </span>
              <span className="muted text-xs">
                {failed ? t('mediaPage.previewFailed') : t('mediaPage.noPreview')}
              </span>
            </div>
          )}
        </div>
        <dl className="grid flex-1 grid-cols-[auto_1fr] content-start gap-x-4 gap-y-2 text-sm">
          <dt className="muted">{t('mediaPage.kind')}</dt>
          <dd>
            {mediaKindLabel(c.media.kind)} ·{' '}
            <span dir="ltr">{c.media.extension.toUpperCase()}</span>
          </dd>
          <dt className="muted">{t('col.onDisk')}</dt>
          <dd className="tabular">
            {bytes(c.sizes.allocatedBytes)}
            {c.sizes.logicalBytes !== null && c.sizes.logicalBytes !== c.sizes.allocatedBytes && (
              <span className="muted">
                {' '}
                ({t('mediaPage.logical', { size: bytes(c.sizes.logicalBytes) })})
              </span>
            )}
          </dd>
          <dt className="muted">{t('col.modified')}</dt>
          <dd>{when(c.modifiedAt)}</dd>
          <dt className="muted">{t('mediaPage.lastUsed')}</dt>
          <dd className="muted">{t('mediaPage.lastUsedUnknown')}</dd>
          <dt className="muted">{t('col.risk')}</dt>
          <dd>
            <RiskBadge risk={c.risk} />
          </dd>
          <dt className="muted">{t('mediaPage.duplicates')}</dt>
          <dd>
            {copies ? t('mediaPage.copies', { n: ltr(String(copies)) }) : t('mediaPage.dupUnknown')}
          </dd>
          <dt className="muted">{t('mediaPage.path')}</dt>
          <dd className="break-all text-xs" data-testid="media-path">
            {dp(c.path)}
          </dd>
          <dt className="muted">{t('mediaPage.cleanup')}</dt>
          <dd>{c.eligible ? t('personal.trashOnly') : t('personal.reportOnly')}</dd>
        </dl>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <RevealButton path={c.path} name={c.displayName} />
        {openable && (
          <button className="btn" onClick={open} data-testid="media-open">
            {t('mediaPage.open')}
          </button>
        )}
        <button className="btn" onClick={copy}>
          {t('mediaPage.copyPath')}
        </button>
        {note && (
          <span
            role="status"
            className="text-xs"
            style={{ color: note.ok ? 'var(--ink-2)' : 'var(--critical)' }}
          >
            {note.text}
          </span>
        )}
      </div>
      {!openable && canOpen && <p className="muted mt-2 text-xs">{t('mediaPage.openBlocked')}</p>}
    </Modal>
  );
}
