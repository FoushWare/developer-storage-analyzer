import { useMemo, useState } from 'react';
import { outermostOnly, reclaimableTotal, savingsSummary } from '@dsa/contracts/selection';
import { useStore } from '../store';
import { useDisplayPath } from '../privacy';
import { suggestedProjects } from '../storageModel';
import { bytes } from '../format';
import { useT } from '../i18n';

export function ProjectSavings({ go }: { go: (page: string) => void }) {
  const { scan, startScan, live, session, settings } = useStore();
  const t = useT();
  const dp = useDisplayPath();
  const [starting, setStarting] = useState(false);
  const { extra, amount } = useMemo(() => {
    const roots = scan?.roots ?? [];
    const extra = suggestedProjects(
      scan?.inventory?.directories ?? [],
      [...roots, ...(settings?.exclusions ?? [])],
      session?.homeDir,
    ).slice(0, Math.max(0, 64 - roots.length));
    const items = savingsSummary(scan?.candidates ?? [], () => false).opportunities;
    const amount = reclaimableTotal(outermostOnly(items).filter((c) => c.project)).bytes;
    return { extra, amount };
  }, [scan, session?.homeDir, settings?.exclusions]);
  if (!scan || (!amount && !extra.length)) return null;
  return (
    <div
      className="panel-quiet flex min-w-0 flex-col gap-2 p-3 text-sm"
      data-testid="project-savings"
    >
      {amount > 0 && (
        <button className="linklike self-start" onClick={() => go('projects')}>
          {t('after.included', { size: bytes(amount) })} →
        </button>
      )}
      {extra.length > 0 && (
        <>
          <details>
            <summary className="cursor-pointer font-medium">
              {t('after.folders', { n: extra.length })}
            </summary>
            <ul className="max-h-36 overflow-auto py-2">
              {extra.map((p) => (
                <li className="break-all" key={p}>
                  <code dir="ltr">{dp(p)}</code>
                </li>
              ))}
            </ul>
          </details>
          <p className="muted text-xs">{t('after.explain')}</p>
          <button
            className="btn btn-sm self-start"
            disabled={starting || !!live}
            onClick={async () => {
              setStarting(true);
              try {
                await startScan([...scan.roots, ...extra], [], {
                  mode: 'full',
                  mediaRoots: scan.mediaRoots,
                });
                go('scan');
              } finally {
                setStarting(false);
              }
            }}
          >
            {t('after.scan')}
          </button>
        </>
      )}
    </div>
  );
}
