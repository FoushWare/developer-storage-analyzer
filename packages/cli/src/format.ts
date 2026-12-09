import {
  CATEGORY_LABELS,
  type Candidate,
  type CleanupPlan,
  type ExecutionReport,
  type ScanResult,
} from '@dsa/contracts';
import { formatBytes, redactHome } from '@dsa/core';

export interface Style {
  bold(s: string): string;
  dim(s: string): string;
  red(s: string): string;
  yellow(s: string): string;
  green(s: string): string;
  cyan(s: string): string;
}

export function createStyle(enabled: boolean): Style {
  const wrap = (open: number, close: number) => (s: string) =>
    enabled ? `\u001b[${open}m${s}\u001b[${close}m` : s;
  return {
    bold: wrap(1, 22),
    dim: wrap(2, 22),
    red: wrap(31, 39),
    yellow: wrap(33, 39),
    green: wrap(32, 39),
    cyan: wrap(36, 39),
  };
}

export const riskLabel = (risk: Candidate['risk'], s: Style) =>
  risk === 'low'
    ? s.green('low')
    : risk === 'medium'
      ? s.yellow('medium')
      : risk === 'high'
        ? s.red('HIGH')
        : s.dim('protected');

export function pad(str: string, width: number, right = false): string {
  // eslint-disable-next-line no-control-regex
  const visible = str.replace(/\u001b\[\d+m/g, '').length;
  const fill = ' '.repeat(Math.max(0, width - visible));
  return right ? fill + str : str + fill;
}

export function sizeOf(c: Candidate): string {
  const b = formatBytes(c.sizes.allocatedBytes);
  return c.sizes.accuracy === 'partial' ? `≥${b}` : c.sizes.accuracy === 'estimated' ? `~${b}` : b;
}

export interface Display {
  home: string;
  redact: boolean;
  style: Style;
}

export const showPath = (p: string | null, d: Display) =>
  p ? (d.redact ? redactHome(p, d.home) : p) : '';

export function renderScanSummary(r: ScanResult, d: Display, verbose = false): string {
  const s = d.style;
  const lines: string[] = [];
  const status =
    r.status === 'completed'
      ? r.partial
        ? s.yellow('completed with warnings')
        : s.green('completed')
      : s.yellow(r.status);
  lines.push(
    s.bold('Developer Storage Analyzer — scan ') +
      status +
      s.dim(` in ${(r.durationMs / 1000).toFixed(1)}s`),
  );
  if (r.disk)
    lines.push(
      `Disk: ${formatBytes(r.disk.usedBytes)} used of ${formatBytes(r.disk.totalBytes)} · ${formatBytes(r.disk.freeBytes)} available`,
    );
  lines.push(`Roots: ${r.roots.map((x) => showPath(x, d)).join(', ') || '(none)'}`);
  lines.push(
    `Found ${s.bold(String(r.totals.candidateCount))} items using ${s.bold(formatBytes(r.totals.allocatedBytes))} on disk · ` +
      `estimated reclaimable ${s.bold(s.green(formatBytes(r.totals.reclaimableBytes)))} · ${r.projects.length} projects`,
  );
  if (r.totals.unknownSizeCount)
    lines.push(
      s.dim(
        `${r.totals.unknownSizeCount} item(s) have unknown size and are not included in totals.`,
      ),
    );
  lines.push('');
  lines.push(s.bold('By category'));
  const cats = Object.entries(r.totals.byCategory).sort(
    (a, b) => b[1].allocatedBytes - a[1].allocatedBytes,
  );
  for (const [cat, t] of cats) {
    lines.push(
      `  ${pad(CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS] ?? cat, 28)} ${pad(formatBytes(t.allocatedBytes), 10, true)}  ${s.dim(`${t.count} item(s), reclaimable ${formatBytes(t.reclaimableBytes)}`)}`,
    );
  }
  lines.push('');
  lines.push(s.bold(verbose ? 'All items' : 'Largest items'));
  const list = verbose ? r.candidates : r.candidates.slice(0, 15);
  list.forEach((c) => {
    lines.push(`  ${pad(sizeOf(c), 10, true)}  ${pad(riskLabel(c.risk, s), 9)}  ${c.displayName}`);
    if (verbose) {
      lines.push(s.dim(`              ${showPath(c.path, d) || c.resourceId}`));
      lines.push(s.dim(`              ${c.reason}`));
      lines.push(s.dim(`              Regenerate: ${c.regeneration}`));
    }
  });
  if (!verbose && r.candidates.length > list.length)
    lines.push(s.dim(`  … ${r.candidates.length - list.length} more (use --verbose or --json)`));
  const unavailable = r.scanners.filter((x) => x.status !== 'ok');
  if (unavailable.length) {
    lines.push('');
    lines.push(s.bold('Scanners not run'));
    for (const x of unavailable)
      lines.push(
        `  ${pad(x.name, 34)} ${s.dim(`${x.status}${x.message ? `: ${x.message}` : ''}`)}`,
      );
  }
  if (r.warningCount) {
    lines.push('');
    lines.push(
      s.yellow(`${r.warningCount} warning(s)`) + (verbose ? '' : s.dim(' (use --verbose to list)')),
    );
    if (verbose)
      for (const w of r.warnings)
        lines.push(s.dim(`  [${w.code}] ${showPath(w.path, d)} ${w.message}`));
  }
  lines.push('');
  lines.push(s.dim('Estimated reclaimable space is an estimate. Nothing has been deleted.'));
  return lines.join('\n');
}

export function renderPlan(plan: CleanupPlan, d: Display): string {
  const s = d.style;
  const lines = [s.bold(`Cleanup plan ${plan.planId}`) + s.dim(` (expires ${plan.expiresAt})`)];
  for (const a of plan.actions) {
    const verb =
      a.method === 'trash'
        ? 'Move to Trash'
        : a.method === 'delete'
          ? s.red('DELETE permanently')
          : `Run ${a.native?.preview}`;
    lines.push(
      `  ${pad(formatBytes(a.estimatedBytes), 10, true)}  ${pad(riskLabel(a.risk, s), 9)}  ${a.displayName}`,
    );
    lines.push(s.dim(`              ${verb}${a.path ? ` · ${showPath(a.path, d)}` : ''}`));
  }
  for (const r of plan.rejected)
    lines.push(s.yellow(`  not planned: ${r.candidateId} — ${r.reason}`));
  lines.push(`Estimated reclaimable: ${s.bold(formatBytes(plan.estimatedBytes))}`);
  for (const w of plan.warnings) lines.push(s.yellow(`! ${w}`));
  return lines.join('\n');
}

export function renderReport(r: ExecutionReport, d: Display): string {
  const s = d.style;
  const lines = [s.bold(r.dryRun ? 'Dry run — nothing was changed' : `Cleanup ${r.status}`)];
  for (const x of r.results) {
    const st =
      x.status === 'succeeded'
        ? s.green('✓')
        : x.status === 'dry-run'
          ? s.cyan('•')
          : x.status === 'failed'
            ? s.red('✗')
            : s.yellow('–');
    lines.push(
      `  ${st} ${pad(x.status, 10)} ${x.displayName}${x.reason ? s.dim(` — ${x.reason}`) : ''}`,
    );
  }
  lines.push(
    `Estimated: ${formatBytes(r.estimatedSucceededBytes)} of ${formatBytes(r.estimatedBytes)} planned`,
  );
  if (r.disk)
    lines.push(`Measured change in free space: ${formatBytes(r.disk.measuredRecoveredBytes)}`);
  for (const c of r.caveats) lines.push(s.dim(`  ${c}`));
  return lines.join('\n');
}
