import {
  CATEGORY_GROUP,
  type Candidate,
  type ScanResult,
  type StorageGroup,
  type StorageCategory,
} from '@dsa/contracts';
import { outermostOnly, reclaimableTotal } from '@dsa/contracts/selection';

export const labels = {
  projects: ['Local projects', 'المشاريع المحلية'],
  git: ['Git repositories', 'مستودعات Git'],
  ai: ['AI models', 'نماذج الذكاء الاصطناعي'],
  packages: ['Package manager caches', 'ذاكرة مديري الحزم'],
  deps: ['Project dependencies', 'اعتماديات المشاريع'],
  build: ['Build outputs', 'مخرجات البناء'],
  tools: ['Developer tools & caches', 'أدوات التطوير والذاكرة المؤقتة'],
  docker: ['Docker resources', 'موارد Docker'],
  media: ['Media & personal files', 'الوسائط والملفات الشخصية'],
  applications: ['Applications', 'التطبيقات'],
  system: ['System & caches', 'النظام والذاكرة المؤقتة'],
  other: ['Other files & Trash', 'ملفات أخرى والسلة'],
};
export type Group = keyof typeof labels;
export type Row = {
  id: string;
  name: string;
  path: string | null;
  group: Group;
  project?: string;
  size: number | null;
  c?: Candidate;
  category?: StorageCategory;
  folder?: boolean;
  reason?: string;
};
export const selectable = (c?: Candidate) =>
  !!c && c.eligible && c.risk !== 'protected' && c.cleanup.method !== 'none';
export function section(c: Candidate): Group {
  if (c.personalData || c.category === 'backups' || c.category === 'large-files') return 'media';
  if (c.category === 'ai') return 'ai';
  if (c.category === 'docker') return 'docker';
  if (c.category === 'package-cache') return 'packages';
  if (c.artifactKind === 'dependencies' || c.category === 'node') return 'deps';
  if (c.artifactKind === 'build' || c.category === 'build-artifacts') return 'build';
  if (c.category === 'app-leftovers') return 'applications';
  if (c.category === 'browser-caches') return 'system';
  if (c.category === 'other' || c.category === 'design') return 'other';
  return 'tools';
}
export function inventoryGroup(k: StorageCategory): Group {
  if (k === 'git') return 'git';
  if (k === 'ai-models') return 'ai';
  if (k === 'developer-projects') return 'projects';
  const g = CATEGORY_GROUP[k];
  if (g === 'personal') return 'media';
  if (g !== 'developer') return g;
  return k === 'dependencies'
    ? 'deps'
    : k === 'package-caches'
      ? 'packages'
      : k === 'build-outputs'
        ? 'build'
        : k === 'containers'
          ? 'docker'
          : 'tools';
}
export function storageGroup(c: Candidate): StorageGroup {
  const g = section(c);
  if (g === 'media')
    return ['video', 'image', 'audio', 'screenshot', 'screen-recording'].includes(
      c.media?.kind ?? '',
    )
      ? 'media'
      : 'personal';
  return g === 'system' || g === 'applications' || g === 'other' ? g : 'developer';
}
export function treeRows(scan: ScanResult) {
  const rows: Row[] = scan.candidates.map((c) => ({
    id: c.id,
    name: c.displayName,
    path: c.path,
    c,
    group: section(c),
    project: c.project?.root,
    size: c.sizes.allocatedBytes,
    folder: c.kind === 'directory',
  }));
  const inv = scan.inventory;
  const paths = new Set(rows.map((r) => r.path));
  function add(path: string, size: number | null, group: Group, folder: boolean, reason?: string) {
    if (paths.has(path)) return;
    paths.add(path);
    rows.push({
      id: 'path:' + path,
      name: path.split('/').pop() || path,
      path,
      group,
      size,
      folder,
      reason,
    });
  }
  for (const p of inv?.checkouts ?? []) add(p.root, p.size, 'projects', true);
  for (const p of scan.projects) add(p.root, null, 'projects', true);
  if (inv) {
    for (const f of inv.largestFiles)
      add(f.path, f.allocatedBytes, inventoryGroup(f.category), false);
    for (const d of inv.directories)
      add(
        d.path,
        d.allocatedBytes,
        d.topCategory ? inventoryGroup(d.topCategory) : 'other',
        true,
        d.incomplete ? 'partial' : undefined,
      );
    for (const e of inv.unscanned) add(e.path, null, 'other', false, e.reason);
    for (const [key, v] of Object.entries(inv.categories)) {
      const category = key as StorageCategory;
      if (v.files || v.allocatedBytes)
        rows.push({
          id: 'inventory:' + key,
          name: key,
          path: null,
          size: v.allocatedBytes,
          category,
          group: inventoryGroup(category),
        });
    }
  }
  return rows;
}
export function estimateText(items: Candidate[], format: (n: number) => string, unknown: string) {
  const m = reclaimableTotal(items);
  return m.unknown ? (m.bytes ? format(m.bytes) + ' + ' : '') + unknown : format(m.bytes);
}

// Alternative review scopes, never additive with the generated-files estimate.
export function manualScope(scan: ScanResult) {
  const seen = new Set<string>();
  const targets = (scan.inventory?.checkouts ?? []).map((p) => ({
    id: p.root,
    path: p.root,
    size: p.size,
    project: true,
  }));
  for (const c of scan.candidates)
    if (selectable(c) && c.personalData && c.path)
      targets.push({ id: c.id, path: c.path, size: c.sizes.allocatedBytes, project: false });
  const distinct = outermostOnly(
    targets.filter((x) => {
      if (seen.has(x.path)) return false;
      seen.add(x.path);
      return true;
    }),
  );
  const total = (project: boolean) => {
    const list = distinct.filter((x) => x.project === project);
    return !list.length || list.some((x) => x.size == null)
      ? null
      : list.reduce((sum, x) => sum + x.size!, 0);
  };
  return { projects: total(true), personal: total(false) };
}
