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
  close,
}: {
  root: string;
  scan: ScanResult;
  c?: Checkout;
  close: () => void;
}) {
  const { dir } = useI18n(),
    dp = useDisplayPath(),
    { rescan, session } = useStore();
  const m = (a: string, b: string) => (dir === 'rtl' ? b : a);
  const [result, set] = useState<Awaited<ReturnType<typeof api.checkout>>>();
  const [busy, wait] = useState(false),
    [error, failed] = useState(false),
    [text, type] = useState('');
  const phrase = 'TRASH ' + root.split('/').pop();
  async function run(key?: string) {
    wait(true);
    failed(false);
    try {
      const r = await api.checkout(root, scan.scanId, key, key ? text : undefined);
      set(r);
      type('');
      if (r.moved) {
        close();
        await rescan('full');
      }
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
          'High risk · Trash keeps using space until emptied. Restore from Trash before emptying.',
          'خطر مرتفع · تظل المساحة مستخدمة حتى إفراغ السلة. يمكنك الاستعادة قبل إفراغها.',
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
          {busy ? '…' : m('Remove local checkout · dry run', 'إزالة المشروع المحلي · محاكاة')}
        </button>
      )}
      {error && (
        <p role="alert">
          {m(
            'Cannot verify or move this checkout. Rescan and check boundaries.',
            'تعذر التحقق أو النقل. راجع حدود المشروع وأعد الفحص.',
          )}
        </p>
      )}
      {result?.key && (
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
            {result.count} · {result.remote ?? m('Remote unknown', 'المستودع البعيد غير معروف')}
          </p>
          <label className="block">
            {m('Type to confirm', 'اكتب للتأكيد')} <bdi>{phrase}</bdi>
            <input className="input" value={text} onChange={(e) => type(e.target.value)} />
          </label>
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              set(undefined);
              type('');
            }}
          >
            {m('Cancel', 'إلغاء')}
          </button>
          <button
            className="btn btn-primary"
            disabled={text !== phrase || busy}
            onClick={() => run(result.key)}
          >
            {m('Move entire project to Trash', 'نقل المشروع بالكامل للسلة')}
          </button>
        </div>
      )}
    </div>
  );
}
