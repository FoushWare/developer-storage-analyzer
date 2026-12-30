import { useEffect, useState } from 'react';
import { Modal } from './ui';
import { useT } from '../i18n';
import { useStore } from '../store';
import { bytes } from '../format';
import { api } from '../api';

export function RestartNotice({
  open,
  onClose,
  movedToTrash,
  trashBytes,
}: {
  open: boolean;
  onClose: () => void;
  movedToTrash: boolean;
  trashBytes?: number;
}) {
  const t = useT();
  const { session } = useStore();
  const mac = session?.platform === 'darwin';
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [open]);
  const launch = async (action: 'trash' | 'restart') => {
    if (action === 'restart' && !window.confirm(t('after.confirm'))) return;
    setBusy(true);
    setFailed(false);
    try {
      const r = await api.afterCleanup(action);
      setFailed(!r.opened);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('restart.title')}
      testId="restart-notice"
      footer={
        <>
          {mac && (
            <button className="btn" disabled={busy} onClick={() => launch('restart')}>
              {t('after.restart')}
            </button>
          )}
          <button className="btn" onClick={onClose} autoFocus>
            {t('restart.ok')}
          </button>
          {mac && movedToTrash && (
            <button className="btn btn-primary" disabled={busy} onClick={() => launch('trash')}>
              {t('after.open')}
            </button>
          )}
        </>
      }
    >
      {movedToTrash && (
        <div className="mb-3">
          <strong>
            {trashBytes ? t('after.amount', { size: bytes(trashBytes) }) : t('after.moved')}
          </strong>
          <p>{t('restart.trash')}</p>
        </div>
      )}
      <p className="muted text-sm">{t('restart.body')}</p>
      {failed && <p role="alert">{t('after.failed')}</p>}
    </Modal>
  );
}
