import { useState } from 'react';
import type { Checkout, ScanResult } from '@dsa/contracts';
import { useStore } from '../store';
import { useI18n } from '../i18n';
import { api } from '../api';
import { bytes } from '../format';
import { useDisplayPath } from '../privacy';

export function CheckoutReview({
  root,
  scan,
  c,
}: {
  root: string;
  scan: ScanResult;
  c?: Checkout;
}) {
  const { dir } = useI18n(),
    dp = useDisplayPath(),
    { session } = useStore();
  const m = (a: string, b: string) => (dir === 'rtl' ? b : a);
  const [result, set] = useState<Awaited<ReturnType<typeof api.inspectProject>>>();
  const [busy, wait] = useState(false),
    [error, failed] = useState(false);
  async function run() {
    wait(true);
    failed(false);
    try {
      set(await api.inspectProject(root, scan.scanId));
    } catch {
      set(undefined);
      failed(true);
    } finally {
      wait(false);
    }
  }
  const p = scan.projects.find((x) => x.root === root);
  return (
    <div className="panel-quiet space-y-2 p-3 text-sm">
      <bdi className="block break-all">{dp(root)}</bdi>
      {c?.size != null ? (
        <p>
          {m('Dependencies', 'الاعتماديات')} {bytes(c.dependencies)} · {m('Build', 'البناء')}{' '}
          {bytes(c.build)} · Git {bytes(c.git)} · {m('Source & other', 'المصدر وباقي الملفات')}{' '}
          {bytes(c.size - c.dependencies - c.build - c.git)}
        </p>
      ) : (
        <p>{m('Size unavailable · complete analysis required', 'الحجم غير متاح · أكمل التحليل')}</p>
      )}
      <p>
        {m('Modified', 'آخر تعديل')} ·{' '}
        {c ? new Date(c.modified).toLocaleString() : (p?.lastModifiedAt ?? '—')}
      </p>
      <p>
        {m(
          'Whole-project removal disabled. Local metadata cannot prove a complete backup.',
          'نقل المشروع بالكامل معطّل لأن البيانات المحلية لا تثبت وجود نسخة احتياطية كاملة.',
        )}
      </p>
      <p>
        {m(
          'Backup and sync unverified. Check uncommitted, untracked and ignored files, unpushed commits, branches, stashes, submodules and worktrees.',
          'النسخ والمزامنة غير مؤكدة. راجع التعديلات والملفات غير المتتبعة والمتجاهلة والتغييرات غير المرفوعة والفروع والمخبأ والوحدات الفرعية وأشجار العمل.',
        )}
      </p>
      {c?.size != null && !session?.presentation && session?.cleanupSupported && (
        <button className="btn" disabled={busy} onClick={() => run()}>
          {busy ? '…' : m('Inspect local metadata', 'فحص بيانات المشروع')}
        </button>
      )}
      {error && (
        <p role="alert">
          {m(
            'Cannot inspect this checkout. Rescan and check boundaries.',
            'تعذر الفحص. راجع حدود المشروع وأعد الفحص.',
          )}
        </p>
      )}
      {result && (
        <div className="space-y-2">
          <p>
            {c?.hasGit && (
              <span className="block">
                {m('Loose branch refs', 'مراجع فروع محلية')} · {result.branches} ·{' '}
                {result.stash
                  ? m('Stash detected', 'يوجد مخبأ')
                  : m('Stash unknown', 'المخبأ غير مؤكد')}
              </span>
            )}
            {result.count} ·{' '}
            {m(
              'Entries inspected · synchronization unknown',
              'عنصرًا تم فحصها · المزامنة غير مؤكدة',
            )}
          </p>
        </div>
      )}
    </div>
  );
}
