import { useEffect, useState } from 'react';
import type { RootCheck, RootCheckResult, Settings } from '@dsa/contracts';
import { api } from '../api';
import { useStore } from '../store';
import { tildify } from '../format';
import { Modal, Notice, Section } from '../components/ui';

const STATUS_LABEL: Record<RootCheck['status'], string> = {
  ok: 'OK',
  missing: 'Not found now',
  'not-directory': 'Not a folder',
  symlink: 'Symbolic link',
  'permission-denied': 'No permission',
  invalid: 'Invalid',
  blocked: 'Not allowed',
};

function RootCheckList({ check, home }: { check: RootCheckResult; home: string }) {
  return (
    <ul
      className="mt-2 flex flex-col gap-1 text-xs"
      aria-label="Scan root check"
      data-testid="root-check"
    >
      {check.roots.map((r, i) => {
        const bad = ['invalid', 'blocked', 'not-directory', 'symlink'].includes(r.status);
        const warn = r.status !== 'ok' || r.sensitivity !== 'normal' || r.overlap;
        return (
          <li key={`${i}-${r.input}`} className="flex gap-2">
            <span
              aria-hidden="true"
              style={{ color: bad ? 'var(--critical)' : warn ? 'var(--warning)' : 'var(--good)' }}
            >
              {bad ? '✗' : warn ? '!' : '✓'}
            </span>
            <span className="min-w-0">
              <span className="font-mono">{r.path ? tildify(r.path, home) : r.input}</span>{' '}
              <span className="muted">· {STATUS_LABEL[r.status]}</span>
              {r.message && <span className="muted block">{r.message}</span>}
              {r.overlap && (
                <span className="muted block">
                  {r.overlap.kind === 'duplicate'
                    ? 'Listed twice: kept once.'
                    : r.overlap.kind === 'inside'
                      ? `Already covered by ${tildify(r.overlap.other, home)}: not saved separately.`
                      : `Covers ${tildify(r.overlap.other, home)}, which is dropped.`}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export function SettingsPage() {
  const { settings, scanners, saveSettings, setTheme, session } = useStore();
  const [draft, setDraft] = useState<Settings | null>(settings);
  const [roots, setRoots] = useState('');
  const [excl, setExcl] = useState('');
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [check, setCheck] = useState<RootCheckResult | null>(null);
  const [consent, setConsent] = useState<{ open: boolean; agreed: boolean }>({
    open: false,
    agreed: false,
  });
  const home = session?.homeDir ?? '';
  useEffect(() => {
    setDraft(settings);
    setRoots(settings?.scanRoots.map((r) => tildify(r, home)).join('\n') ?? '');
    setExcl(settings?.exclusions.map((r) => tildify(r, home)).join('\n') ?? '');
  }, [settings, home]);
  if (!draft) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });
  const scannerList = (list: typeof scanners) => (
    <ul className="grid gap-2 md:grid-cols-2">
      {list.map((s) => (
        <li
          key={s.id}
          className="rounded-lg border p-3 text-sm"
          style={{ borderColor: 'var(--hair)' }}
        >
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              disabled={!s.supported}
              checked={
                s.optIn
                  ? draft.enabledScanners.includes(s.id)
                  : !draft.disabledScanners.includes(s.id)
              }
              onChange={(e) =>
                s.optIn
                  ? set(
                      'enabledScanners',
                      e.target.checked
                        ? [...draft.enabledScanners, s.id]
                        : draft.enabledScanners.filter((x) => x !== s.id),
                    )
                  : set(
                      'disabledScanners',
                      e.target.checked
                        ? draft.disabledScanners.filter((x) => x !== s.id)
                        : [...draft.disabledScanners, s.id],
                    )
              }
            />
            <span>
              <strong>{s.name}</strong>{' '}
              {s.optIn && <span className="muted">(opt-in, off by default)</span>}{' '}
              {!s.supported && <span className="muted">(not supported on this platform)</span>}
              <span className="muted block text-xs">{s.description}</span>
              <span className="muted block text-xs">Risk policy: {s.riskPolicy}</span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );

  const save = async (confirmRoots: boolean) => {
    try {
      const { schemaVersion: _s, ...rest } = draft;
      await saveSettings(
        { ...rest, scanRoots: lines(roots), exclusions: lines(excl) },
        { confirmRoots },
      );
      setTheme(draft.theme);
      setStatus({ tone: 'success', text: 'Settings saved.' });
    } catch (err) {
      setStatus({ tone: 'error', text: (err as Error).message });
    }
  };
  const sensitive = check?.roots.filter(
    (r) => r.sensitivity !== 'normal' && r.path && check.effective.includes(r.path),
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setStatus(null);
        try {
          const c = await api.checkRoots(lines(roots));
          setCheck(c.roots.length ? c : null);
          if (c.hasErrors) {
            setStatus({ tone: 'error', text: 'Fix the scan roots marked ✗ before saving.' });
            return;
          }
          if (c.needsConfirmation) {
            setConsent({ open: true, agreed: false });
            return;
          }
          await save(false);
        } catch (err) {
          setStatus({ tone: 'error', text: (err as Error).message });
        }
      }}
    >
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
      <Section title="Scan locations">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Scan roots (one per line)</span>
            <textarea
              className="input min-h-28 font-mono text-xs"
              value={roots}
              onChange={(e) => setRoots(e.target.value)}
              placeholder="~/Projects"
            />
            <span className="muted text-xs">
              Empty: use common folders such as ~/Projects, ~/Developer, ~/code. Roots are checked
              when you save; links are not followed and system folders are not allowed.
            </span>
            {check && <RootCheckList check={check} home={home} />}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Excluded folders (one per line)</span>
            <textarea
              className="input min-h-28 font-mono text-xs"
              value={excl}
              onChange={(e) => setExcl(e.target.value)}
              placeholder="~/Projects/archive"
            />
            <span className="muted text-xs">
              Documents, Desktop, Downloads, Pictures, Music, Movies and ~/Library are always
              excluded from project discovery.
            </span>
          </label>
        </div>
      </Section>
      <Section title="Developer storage scanners">
        {scannerList(scanners.filter((s) => !s.optIn))}
      </Section>
      <Section
        title="Personal files (opt-in)"
        description="Off by default. These look at your own files (Downloads, Desktop, Documents, Movies, device backups). Results are reviewed separately and are never selected automatically."
      >
        {scannerList(scanners.filter((s) => s.optIn))}
      </Section>
      <Section title="Behaviour">
        <div className="grid gap-4 text-sm md:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Risk preference</span>
            <select
              aria-label="Risk preference"
              className="input"
              value={draft.riskPreference}
              onChange={(e) => set('riskPreference', e.target.value as Settings['riskPreference'])}
            >
              <option value="conservative">Conservative — CLI preselects low risk only</option>
              <option value="balanced">Balanced — CLI also preselects medium</option>
            </select>
            <span className="muted text-xs">
              Applies to <code>dsa clean</code>. The dashboard only ever recommends low risk;
              high-risk items are never preselected.
            </span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Default cleanup mode</span>
            <select
              aria-label="Default cleanup mode"
              className="input"
              value={draft.defaultCleanupMode}
              onChange={(e) =>
                set('defaultCleanupMode', e.target.value as Settings['defaultCleanupMode'])
              }
            >
              <option value="trash">Move to Trash</option>
              <option value="permanent">Delete permanently (still asks every time)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Filesystem concurrency</span>
            <input
              aria-label="Filesystem concurrency"
              className="input"
              type="number"
              min={1}
              max={32}
              value={draft.concurrency}
              onChange={(e) => set('concurrency', Number(e.target.value))}
            />
            <span className="muted text-xs">Lower values use less memory and I/O (default 8).</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Theme</span>
            <select
              aria-label="Theme"
              className="input"
              value={draft.theme}
              onChange={(e) => {
                set('theme', e.target.value as Settings['theme']);
                setTheme(e.target.value as Settings['theme']); // preview immediately
              }}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Keep history for (days)</span>
            <input
              aria-label="Keep history for (days)"
              className="input"
              type="number"
              min={1}
              max={3650}
              value={draft.historyRetentionDays}
              onChange={(e) => set('historyRetentionDays', Number(e.target.value))}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">Default dashboard port</span>
            <input
              aria-label="Default dashboard port"
              className="input"
              type="number"
              min={1024}
              max={65535}
              value={draft.port}
              onChange={(e) => set('port', Number(e.target.value))}
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.autoOpenBrowser}
              onChange={(e) => set('autoOpenBrowser', e.target.checked)}
            />
            <span className="font-medium">Open the browser automatically</span>
          </label>
        </div>
      </Section>
      <Section
        title="Scanning and recommendations"
        description="Scans are always read-only. Cleanup never starts on its own."
      >
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.autoScanOnLaunch}
              onChange={(e) => set('autoScanOnLaunch', e.target.checked)}
            />
            <span>
              <span className="font-medium">Scan automatically on launch</span>
              <span className="muted block text-xs">
                When the dashboard opens, scan the folders above (or ~/Projects, ~/Developer, ~/code
                and similar if you set none) and the standard developer cache locations. Excluded
                folders and disabled scanners are skipped. Personal-file scanners never run
                automatically.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.recommendSelection}
              onChange={(e) => set('recommendSelection', e.target.checked)}
            />
            <span>
              <span className="font-medium">Preselect recommended items after a scan</span>
              <span className="muted block text-xs">
                Only verified low-risk items that tools can regenerate and that go to the Trash. You
                still review the plan, can dry-run it, and must confirm. Items you deselect stay
                deselected on later scans.
              </span>
            </span>
          </label>
        </div>
      </Section>
      <Section title="Privacy" description="For screen sharing, screenshots and recordings.">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.privacyMode}
            onChange={(e) => set('privacyMode', e.target.checked)}
          />
          <span>
            <span className="font-medium">Privacy mode (presentation)</span>
            <span className="muted block text-xs">
              Masks your home folder, user names and e-mail addresses in every path the dashboard
              shows. Copy path still copies the real local path. Saved reports can be exported
              redacted from History. Off by default; file contents, credentials and environment
              variables are never shown either way.
            </span>
          </span>
        </label>
      </Section>
      <div>
        <button className="btn btn-primary" type="submit">
          Save settings
        </button>
      </div>
      <Modal
        open={consent.open}
        onClose={() => setConsent({ open: false, agreed: false })}
        title="Scan these folders?"
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => setConsent({ open: false, agreed: false })}
              autoFocus
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!consent.agreed}
              onClick={async () => {
                setConsent({ open: false, agreed: false });
                await save(true);
              }}
            >
              Save scan roots
            </button>
          </>
        }
      >
        <p>These roots include your home folder or personal folders that are normally skipped:</p>
        <ul className="my-2 list-disc ps-5 font-mono text-xs">
          {sensitive?.map((r) => (
            <li key={r.path}>{tildify(r.path!, home)}</li>
          ))}
        </ul>
        <p className="text-sm">
          Scanning only reads folder names and sizes, never file contents. Items found there follow
          the same safety rules as everywhere else: personal files, source code and credentials are
          never cleanup candidates. Scans can take much longer.
        </p>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={consent.agreed}
            onChange={(e) => setConsent({ open: true, agreed: e.target.checked })}
          />
          I want these folders scanned
        </label>
      </Modal>
    </form>
  );
}
