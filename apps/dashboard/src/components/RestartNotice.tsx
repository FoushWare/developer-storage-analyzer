import { Modal } from './ui';
import { Icon } from './Icon';
import { useT } from '../i18n';

/**
 * Shown once after a cleanup that changed something: the system and other apps can keep
 * showing the old free space until the computer restarts. Nothing is restarted for the
 * user; the dialog only says so.
 */
export function RestartNotice({
  open,
  onClose,
  movedToTrash,
}: {
  open: boolean;
  onClose: () => void;
  /** Something went to the Trash: that space is only freed once the Trash is emptied. */
  movedToTrash: boolean;
}) {
  const t = useT();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('restart.title')}
      testId="restart-notice"
      footer={
        <button className="btn btn-primary" onClick={onClose} autoFocus>
          {t('restart.ok')}
        </button>
      }
    >
      <div className="flex gap-3">
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full"
          style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          aria-hidden="true"
        >
          <Icon name="refresh" size={20} />
        </span>
        <div className="flex flex-col gap-2">
          <p>{t('restart.body')}</p>
          {movedToTrash && <p className="muted">{t('restart.trash')}</p>}
        </div>
      </div>
    </Modal>
  );
}
