import {
  CATEGORY_LABELS,
  redactPath,
  scanIssues,
  storageAccounting,
  type Candidate,
  type CleanupPlan,
  type ExecutionReport,
  type ScanResult,
} from '@dsa/contracts';
import { formatBytes } from '@dsa/core';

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
  p ? (d.redact ? redactPath(p, d.home) : p) : '';

export function renderScanSummary(r: ScanResult, d: Display, verbose = false): string {
  const s = d.style;
  const lines: string[] = [];
  const status =
    r.status === 'completed'
      ? r.partial
        ? s.yellow('partial')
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
  lines.push(...renderCoverage(r, d));
  lines.push(
    `Found ${s.bold(String(r.totals.candidateCount))} items using ${s.bold(formatBytes(r.totals.allocatedBytes))} on disk · ` +
      `potential savings ${s.bold(s.green(formatBytes(r.totals.reclaimableBytes)))} (estimate) · ${r.projects.length} projects`,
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
  const developer = r.candidates.filter((c) => !c.personalData);
  const personal = r.candidates.filter((c) => c.personalData);
  const list = verbose ? developer : developer.slice(0, 15);
  list.forEach((c) => {
    lines.push(`  ${pad(sizeOf(c), 10, true)}  ${pad(riskLabel(c.risk, s), 9)}  ${c.displayName}`);
    if (verbose) {
      lines.push(s.dim(`              ${showPath(c.path, d) || c.resourceId}`));
      lines.push(s.dim(`              ${c.reason}`));
      lines.push(s.dim(`              Regenerate: ${c.regeneration}`));
    }
  });
  if (!verbose && developer.length > list.length)
    lines.push(s.dim(`  … ${developer.length - list.length} more (use --verbose or --json)`));
  if (personal.length) {
    lines.push('');
    lines.push(
      s.bold('Personal files (opt-in, reviewed separately)') +
        s.dim(
          ` ${personal.length} item(s), ${formatBytes(r.totals.personal.allocatedBytes)} on disk`,
        ),
    );
    for (const c of verbose ? personal : personal.slice(0, 10)) {
      lines.push(
        `  ${pad(sizeOf(c), 10, true)}  ${pad(riskLabel(c.risk, s), 9)}  ${c.displayName}`,
      );
      if (verbose) lines.push(s.dim(`              ${showPath(c.path, d) || c.resourceId}`));
    }
    lines.push(
      s.dim(
        '  Never selected automatically. Clean only with --include-personal and individual --select ids (Trash only).',
      ),
    );
  }
  const unavailable = r.scanners.filter((x) => x.status !== 'ok');
  if (unavailable.length) {
    lines.push('');
    lines.push(s.bold('Scanners not run'));
    for (const x of unavailable)
      lines.push(
        `  ${pad(x.name, 34)} ${s.dim(`${x.status}${x.message ? `: ${x.message}` : ''}`)}`,
      );
  }
  // Same terms and accounting as the dashboard: unreadable locations, locations skipped on
  // purpose, failed scanners and scanner warnings are listed apart, never added up.
  const iss = scanIssues(r);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const issueParts = [
    iss.unreadable &&
      plural(iss.unreadable, 'location could not be read', 'locations could not be read') +
        ' (permission denied)',
    iss.skippedTotal && plural(iss.skippedTotal, 'skipped on purpose', 'skipped on purpose'),
    iss.scannerErrors && plural(iss.scannerErrors, 'scanner failed', 'scanners failed'),
    iss.otherWarnings && plural(iss.otherWarnings, 'warning', 'warnings'),
    iss.notes && plural(iss.notes, 'note', 'notes'),
  ].filter((x): x is string => Boolean(x));
  if (issueParts.length) {
    lines.push('');
    lines.push(
      (r.partial
        ? s.yellow(`Not complete: ${issueParts.join(' · ')}`)
        : s.dim(issueParts.join(' · '))) +
        (verbose || !r.warnings.length ? '' : s.dim(' (use --verbose to list)')),
    );
    if (verbose)
      for (const w of r.warnings)
        lines.push(s.dim(`  [${w.code}] ${showPath(w.path, d)} ${w.message}`));
  }
  lines.push('');
  lines.push(s.dim('Potential savings is an estimate. Nothing has been deleted.'));
  return lines.join('\n');
}

const MODE_LABEL: Record<string, string> = {
  developer: 'Developer Scan (targeted: known caches, tools and projects only)',
  media: 'Media Scan (targeted: media locations only)',
  full: 'Smart Scan (every accessible file in your home folder, counted once)',
  disk: 'Full Disk Scan (every accessible file on the startup data volume)',
};
const REASON_LABEL: Record<string, string> = {
  'permission-denied': 'permission denied',
  excluded: 'excluded by you',
  'app-data-protected': "other apps' data (skipped to avoid a macOS prompt)",
  'other-filesystem': 'other volume',
  'system-protected': 'protected by macOS',
  missing: 'missing',
  cancelled: 'cancelled',
};

/** Scan mode, discovered storage, coverage and what was not analysed. */
export function renderCoverage(r: ScanResult, d: Display): string[] {
  const s = d.style;
  const a = storageAccounting(r);
  const out: string[] = [];
  out.push(`Scan mode: ${MODE_LABEL[r.mode ?? 'developer'] ?? r.mode}`);
  const pct = a.discoveryRatio === null ? null : Math.round(a.discoveryRatio * 1000) / 10;
  if (!a.inventoried) {
    out.push(
      s.dim(
        `Targeted scan: it measured ${formatBytes(a.discoveredBytes)} of cleanup items; it is not a measure of the whole disk. Run --mode full for a deep storage scan.`,
      ),
    );
    return out;
  }
  out.push(
    `Discovered ${s.bold(formatBytes(a.discoveredBytes))}` +
      (a.discoveredFiles !== null ? ` in ${a.discoveredFiles.toLocaleString('en-US')} files` : '') +
      (pct !== null ? ` · approx. ${pct}% of used storage` : '') +
      (a.unresolvedBytes !== null
        ? ` · ${s.yellow(formatBytes(a.unresolvedBytes))} used but not attributed`
        : ''),
  );
  if (a.trashBytes !== null) out.push(`Trash: ${formatBytes(a.trashBytes)}`);
  else out.push(s.dim('Trash: not measured (macOS did not allow listing it)'));
  if (a.notAnalysedTotal) {
    const parts = Object.entries(a.notAnalysed)
      .map(([k, n]) => `${n} ${REASON_LABEL[k] ?? k}`)
      .join(', ');
    out.push(s.dim(`Folders not analysed (sizes unknown, not estimated): ${parts}`));
  }
  out.push('');
  out.push(s.bold('Where your storage is (each file counted once)'));
  for (const c of a.byCategory.slice(0, 14))
    out.push(
      `  ${pad(c.category, 28)} ${pad(formatBytes(c.allocatedBytes), 10, true)}  ${s.dim(`${c.files.toLocaleString('en-US')} files`)}`,
    );
  if (a.extraCandidateBytes)
    out.push(
      `  ${pad('items outside the inventory', 28)} ${pad(formatBytes(a.extraCandidateBytes), 10, true)}`,
    );
  return out;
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
  if (r.dryRun) {
    lines.push(`Would affect an estimated ${formatBytes(r.estimatedBytes)}`);
  } else {
    const b = r.breakdown;
    if (b.movedToTrashBytes > 0)
      lines.push(
        `Moved to Trash:          ${formatBytes(b.movedToTrashBytes)} ${s.yellow('(not freed yet: still uses disk space until you empty the Trash)')}`,
      );
    if (b.deletedBytes > 0)
      lines.push(
        `Deleted permanently:     ${formatBytes(b.deletedBytes)} ${s.dim('(estimated space freed)')}`,
      );
    if (b.toolCleanedBytes > 0)
      lines.push(
        `Cleaned by tools:        ${formatBytes(b.toolCleanedBytes)} ${s.dim('(estimated)')}`,
      );
    lines.push(
      `Estimated space freed now: ${formatBytes(b.deletedBytes + b.toolCleanedBytes)} of ${formatBytes(r.estimatedBytes)} planned`,
    );
    if (r.disk)
      lines.push(
        `Measured change in free space: ${formatSignedBytes(r.disk.measuredRecoveredBytes)}`,
      );
  }
  for (const c of r.caveats) lines.push(s.dim(`  ${c}`));
  return lines.join('\n');
}

/** Signed free-space change; negative means other disk activity outweighed the cleanup. */
export function formatSignedBytes(n: number | null): string {
  if (n === null) return 'unknown';
  if (n === 0) return '0 B';
  return n > 0 ? `+${formatBytes(n)}` : `-${formatBytes(-n)} (other disk activity)`;
}
