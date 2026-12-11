import { RevealButton } from '../components/RevealButton';
import { useState } from 'react';
import type { Candidate } from '@dsa/contracts';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { bytes, CATEGORY_LABELS, sizeLabel, when } from '../format';
import { Empty, Notice, RiskBadge, Section } from '../components/ui';
import { CandidateDetails } from './Explorer';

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

  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info">
        These are your own files, not developer caches. They are found only by scanners you turn on,
        are never selected automatically, cannot be selected in bulk, and can only be moved to the
        Trash. Use <strong>Reveal in Finder</strong> to look before you decide.
      </Notice>

      <Section
        title="Opt-in scanners"
        description="Off by default. Turn them on in Settings, then run a scan."
        actions={
          <button className="btn" onClick={() => go('settings')}>
            Open settings
          </button>
        }
      >
        <ul className="flex flex-col gap-2 text-sm">
          {optIn.map((s) => (
            <li key={s.id}>
              <strong>{s.name}</strong>:{' '}
              {!s.supported ? (
                <span className="muted">not supported on this platform</span>
              ) : s.enabled ? (
                <span>on</span>
              ) : (
                <span className="muted">off</span>
              )}
              <span className="muted block text-xs">{s.description}</span>
            </li>
          ))}
        </ul>
      </Section>

      {items.length === 0 ? (
        <Empty
          title="No personal files to review"
          action={
            enabled.length === 0 ? (
              <p className="muted text-sm">Turn on a personal-files scanner in Settings first.</p>
            ) : (
              <button className="btn btn-primary mt-2" onClick={() => go('scan')}>
                Run a scan
              </button>
            )
          }
        />
      ) : (
        <Section
          title={`Personal files (${items.length})`}
          description={`${bytes(scan?.totals.personal.allocatedBytes)} on disk · not included in developer totals`}
        >
          <table className="data tabular">
            <thead>
              <tr>
                <th scope="col" className="w-8">
                  <span className="sr-only">Select</span>
                </th>
                <th scope="col">Item</th>
                <th scope="col">Type</th>
                <th scope="col">On disk</th>
                <th scope="col">Risk</th>
                <th scope="col">Modified</th>
                <th scope="col">
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${c.displayName}`}
                      checked={selection.has(c.id)}
                      disabled={!c.eligible}
                      onChange={(e) => toggle(c.id, e.target.checked)}
                      title={c.eligible ? 'Trash only' : 'Report-only: manage it outside this tool'}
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
                        aria-label={`Details for ${c.displayName}`}
                      >
                        Details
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
