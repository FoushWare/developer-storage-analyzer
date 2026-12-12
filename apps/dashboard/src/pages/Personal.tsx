import { RevealButton } from '../components/RevealButton';
import { useState } from 'react';
import type { Candidate } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, sizeLabel, when } from '../format';
import { Empty, Notice, RiskBadge, Section } from '../components/ui';
import { CandidateDetails } from './Explorer';
import { useT } from '../i18n';
import { scannerText } from '../i18n/scanners';

/**
 * Personal files are a separate, opt-in review flow: nothing is preselected, there is no
 * bulk selection, and items can only be moved to the Trash one by one.
 */
export function Personal({ go }: { go: (p: string) => void }) {
  const { scan, scanners, selection, toggle } = useStore();
  const [detail, setDetail] = useState<Candidate | null>(null);
  const optIn = scanners.filter((s) => s.optIn);
  const enabled = optIn.filter((s) => s.enabled && s.supported);
  const items = (scan?.candidates ?? []).filter((c) => c.personalData);
  const dp = useDisplayPath();
  const t = useT();

  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info">
        {t('personal.notice')} <strong>{t('personal.reveal')}</strong>
        {t('personal.noticeEnd')}
      </Notice>

      <Section
        title={t('personal.optIn')}
        description={t('personal.optInDesc')}
        actions={
          <button className="btn" onClick={() => go('settings')}>
            {t('personal.openSettings')}
          </button>
        }
      >
        <ul className="flex flex-col gap-2 text-sm">
          {optIn.map((s) => (
            <li key={s.id}>
              <strong>{scannerText(s).name}</strong>:{' '}
              {!s.supported ? (
                <span className="muted">{t('personal.notSupported')}</span>
              ) : s.enabled ? (
                <span>{t('common.on')}</span>
              ) : (
                <span className="muted">{t('common.off')}</span>
              )}
              <span className="muted block text-xs">{scannerText(s).description}</span>
            </li>
          ))}
        </ul>
      </Section>

      {items.length === 0 ? (
        <Empty
          title={t('personal.none')}
          action={
            enabled.length === 0 ? (
              <p className="muted text-sm">{t('personal.turnOnFirst')}</p>
            ) : (
              <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
                {t('scanPage.run')}
              </button>
            )
          }
        />
      ) : (
        <Section
          title={t('personal.title', { n: items.length })}
          description={t('personal.desc', { size: bytes(scan?.totals.personal.allocatedBytes) })}
        >
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col" className="w-8">
                  <span className="sr-only">{t('common.select')}</span>
                </th>
                <th scope="col">{t('col.item')}</th>
                <th scope="col">{t('col.type')}</th>
                <th scope="col">{t('col.onDisk')}</th>
                <th scope="col">{t('col.risk')}</th>
                <th scope="col">{t('col.modified')}</th>
                <th scope="col">
                  <span className="sr-only">{t('common.details')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={t('common.selectItem', { name: c.displayName })}
                      checked={selection.has(c.id)}
                      disabled={!c.eligible}
                      onChange={(e) => toggle(c.id, e.target.checked)}
                      title={c.eligible ? t('personal.trashOnly') : t('personal.reportOnly')}
                    />
                  </td>
                  <td className="max-w-[420px]">
                    <div className="font-medium">{c.displayName}</div>
                    <div className="muted truncate text-xs" title={dp(c.path ?? '')}>
                      {c.path ? dp(c.path) : ''}
                    </div>
                    <div className="muted text-xs">{c.reason}</div>
                  </td>
                  <td className="text-xs">{CATEGORY_LABELS[c.category]}</td>
                  <td className="whitespace-nowrap">{sizeLabel(c)}</td>
                  <td>
                    <RiskBadge risk={c.risk} />
                  </td>
                  <td className="muted whitespace-nowrap text-xs">{when(c.modifiedAt)}</td>
                  <td>
                    <span className="flex flex-wrap items-center gap-1">
                      <button
                        className="btn"
                        onClick={() => setDetail(c)}
                        aria-label={t('common.detailsFor', { name: c.displayName })}
                      >
                        {t('common.details')}
                      </button>
                      <RevealButton path={c.path} name={c.displayName} compact />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      <CandidateDetails candidate={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
