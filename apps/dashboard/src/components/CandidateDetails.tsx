import { useState } from 'react';
import type { Candidate } from '@dsa/contracts';
import { RevealButton } from './RevealButton';
import { useStore } from '../store';
import { copyText, useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, sizeLabel, when } from '../format';
import { Modal, Notice, RiskBadge } from './ui';
import { useT } from '../i18n';
import { recommendationReason } from '../serverText';

/** Details of one scan item (shared by Overview, Explorer, Projects and Media). */
export function CandidateDetails({
  candidate: c,
  onClose,
}: {
  candidate: Candidate | null;
  onClose: () => void;
}) {
  const { toggle, selection } = useStore();
  const dp = useDisplayPath();
  const [msg, setMsg] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const t = useT();
  return (
    <Modal
      variant="drawer"
      subtitle={c ? CATEGORY_LABELS[c.category] : undefined}
      open={Boolean(c)}
      onClose={() => {
        setMsg(null);
        onClose();
      }}
      title={c?.displayName ?? ''}
      footer={
        c && (
          <>
            <RevealButton
              path={c.path}
              name={c.displayName}
              onResult={(ok, text) => setMsg({ tone: ok ? 'success' : 'warning', text })}
            />
            {c.eligible && (
              <button className="btn btn-primary" onClick={() => toggle(c.id)}>
                {selection.has(c.id) ? t('details.deselect') : t('details.select')}
              </button>
            )}
          </>
        )
      }
    >
      {c && (
        <div className="flex flex-col gap-3">
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <div className="flex flex-wrap gap-2">
            <RiskBadge risk={c.risk} />
            <span className="muted text-xs">{CATEGORY_LABELS[c.category]}</span>
            {!c.eligible && <span className="text-xs font-medium">{t('details.reportOnly')}</span>}
          </div>
          {c.personalData && <Notice tone="info">{t('details.personal')}</Notice>}
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2">
            <dt className="muted">{t('details.location')}</dt>
            <dd className="flex flex-wrap items-start gap-2">
              <span className="break-all font-mono text-xs" data-testid="detail-location" dir="ltr">
                {c.path ? dp(c.path) : c.resourceId}
              </span>
              {c.path && (
                <button
                  className="linklike text-xs"
                  onClick={() =>
                    copyText(c.path!).then((ok) =>
                      setMsg(
                        ok
                          ? { tone: 'success', text: t('details.copied') }
                          : { tone: 'warning', text: t('details.copyFailed') },
                      ),
                    )
                  }
                >
                  {t('details.copyPath')}
                </button>
              )}
            </dd>
            <dt className="muted">{t('col.onDisk')}</dt>
            <dd>
              {sizeLabel(c)}{' '}
              <span className="muted">
                {t('details.logical', {
                  size: bytes(c.sizes.logicalBytes),
                  accuracy: t(`accuracy.${c.sizes.accuracy}`),
                })}
              </span>
            </dd>
            <dt className="muted">{t('col.estReclaimable')}</dt>
            <dd>
              {bytes(c.sizes.reclaimableBytes)}
              {c.sizes.sharedBytes > 0 && (
                <span className="muted">
                  {' '}
                  · {t('details.hardLinked', { size: bytes(c.sizes.sharedBytes) })}
                </span>
              )}
            </dd>
            <dt className="muted">{t('details.files')}</dt>
            <dd>{c.sizes.fileCount?.toLocaleString('en') ?? t('common.unknown')}</dd>
            <dt className="muted">{t('projects.sortModified')}</dt>
            <dd>{when(c.modifiedAt)}</dd>
            <dt className="muted">{t('col.scanner')}</dt>
            <dd dir="ltr" className="text-start">
              {c.scannerId}
            </dd>
            {c.project && (
              <>
                <dt className="muted">{t('col.project')}</dt>
                <dd>
                  {c.project.name}{' '}
                  <span className="muted break-all text-xs">{dp(c.project.root)}</span>
                </dd>
              </>
            )}
            <dt className="muted">{t('details.why')}</dt>
            <dd>{c.reason}</dd>
            {c.confidence && (
              <>
                <dt className="muted">{t('details.confidence')}</dt>
                <dd>
                  {t(`confidence.${c.confidence.label}`)} ({c.confidence.score}/100){' '}
                  <span className="muted text-xs">{t('details.confidenceNote')}</span>
                </dd>
              </>
            )}
            <dt className="muted">{t('details.evidence')}</dt>
            <dd>
              <ul className="list-disc ps-4">
                {c.evidence.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </dd>
            <dt className="muted">{t('details.method')}</dt>
            <dd>
              {c.cleanup.method === 'native' ? (
                <code dir="ltr">{c.cleanup.native?.preview}</code>
              ) : c.cleanup.method === 'trash' ? (
                t('details.moveToTrash')
              ) : c.cleanup.method === 'none' ? (
                t('details.noneReportOnly')
              ) : c.cleanup.method === 'delete' ? (
                t('details.deletePermanently')
              ) : (
                c.cleanup.method
              )}
            </dd>
            <dt className="muted">{t('details.regenerate')}</dt>
            <dd>{c.regeneration}</dd>
            <dt className="muted">{t('details.recommendation')}</dt>
            <dd data-testid="recommendation-reason">
              {c.recommendation.recommended
                ? `★ ${t('details.recommended')} `
                : `${t('details.notRecommended')} `}
              {recommendationReason(c.recommendation.reason)}
            </dd>
          </dl>
          {c.safetyNotes.length > 0 && (
            <Notice tone="warning">
              <ul className="list-disc ps-4">
                {c.safetyNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </Notice>
          )}
        </div>
      )}
    </Modal>
  );
}
