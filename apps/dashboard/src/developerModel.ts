import { storageAccounting, type Candidate, type ScanResult } from '@dsa/contracts';
import { isCleanupOpportunity, outermostOnly } from '@dsa/contracts/selection';

// Explicit scanner categories only. Project age is a review hint, never a safety rule.
const tools = new Set([
  'xcode',
  'homebrew',
  'ide',
  'android',
  'python',
  'jvm',
  'rust',
  'go',
  'ruby',
  'mobile',
  'languages',
  'test-tools',
  'devops',
  'runtimes',
]);
const docker = new Set([
  'docker:build-cache',
  'docker:dangling-images',
  'docker:stopped-containers',
]);
export function developerGroups(scan: Pick<ScanResult, 'projects' | 'candidates' | 'finishedAt'>) {
  const cutoff = Date.parse(scan.finishedAt ?? '') - 90 * 86400000;
  const older = new Set(
    scan.projects
      .filter((p) => p.lastModifiedAt && Date.parse(p.lastModifiedAt) < cutoff)
      .map((p) => p.id),
  );
  function group(c: Candidate) {
    if (c.category === 'docker') return docker.has(c.resourceId ?? '') ? 'docker' : null;
    if (c.category === 'package-cache') return 'packages';
    if (!tools.has(c.category) && c.category !== 'node' && c.category !== 'build-artifacts')
      return null;
    if (c.category === 'node' || c.artifactKind === 'dependencies')
      return c.project && older.has(c.project.id) ? 'older' : 'deps';
    if (c.category === 'build-artifacts' || c.artifactKind === 'build') return 'build';
    if (tools.has(c.category) || c.artifactKind === 'cache') return 'tools';
    return null;
  }
  const eligible = scan.candidates.filter(
    (c) => isCleanupOpportunity(c) && c.risk !== 'protected' && group(c),
  );
  const items = outermostOnly(eligible);
  const groups = new Map<NonNullable<ReturnType<typeof group>>, Candidate[]>();
  for (const item of items) {
    const key = group(item)!;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return { items, groups, eligible };
}

/** Broad coverage still describes only scanned locations, not every byte on disk. */
export function developerCoverage(scan: ScanResult): 'targeted' | 'partial' | 'broad' {
  if (!scan.inventory || scan.mode === 'media' || scan.mode === 'developer') return 'targeted';
  const accounting = storageAccounting(scan);
  return scan.status === 'completed' &&
    !scan.partial &&
    scan.inventory.complete &&
    accounting.notAnalysedTotal === 0 &&
    accounting.coverage === 'broad'
    ? 'broad'
    : 'partial';
}

/** Selection is global; only eligible developer opportunities contribute to this estimate. */
export function developerSelection(eligible: Candidate[], selection: ReadonlySet<string>) {
  const selected = eligible.filter((c) => selection.has(c.id));
  return { selected, otherCount: selection.size - selected.length };
}
