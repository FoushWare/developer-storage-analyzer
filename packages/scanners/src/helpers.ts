import path from 'node:path';
import type { CleanupMethod, NativeCommand, RiskLevel } from '@dsa/contracts';
import type { ArtifactContext, RawCandidate, ScanContext } from '@dsa/core';

export interface LocationSpec {
  /** Path relative to the home directory, or absolute. */
  path: string;
  displayName: string;
  risk: RiskLevel;
  reason: string;
  regeneration: string;
  method?: CleanupMethod;
  /** Native adapter to prefer when its tool is installed. */
  native?: { tool: string; command: Omit<NativeCommand, 'params'> & { params?: string[] } };
  safetyNotes?: string[];
  evidence?: string[];
}

/** Probe a list of fixed locations; emits a candidate for each that exists as a real directory. */
export async function probeLocations(
  ctx: ScanContext,
  specs: LocationSpec[],
): Promise<RawCandidate[]> {
  const out: RawCandidate[] = [];
  for (const spec of specs) {
    const abs = path.isAbsolute(spec.path) ? spec.path : ctx.home(spec.path);
    const kind = await ctx.exists(abs);
    if (kind === 'symlink') {
      ctx.warn({
        code: 'symlink-skipped',
        message: `${spec.displayName} is a symbolic link; not followed`,
        path: abs,
      });
      continue;
    }
    if (kind !== 'directory') continue;
    let method: CleanupMethod = spec.method ?? 'trash';
    let native: NativeCommand | null = null;
    const evidence = [...(spec.evidence ?? []), `Known ${spec.displayName} location exists`];
    if (spec.native) {
      const toolPath = await ctx.runner.which(spec.native.tool);
      if (toolPath) {
        method = 'native';
        native = { params: [], ...spec.native.command };
        evidence.push(`${spec.native.tool} found on PATH; using its own cleanup command`);
      }
    }
    out.push({
      scannerId: '',
      category: 'other',
      kind: 'directory',
      path: abs,
      resourceId: null,
      displayName: spec.displayName,
      proposedRisk: spec.risk,
      method,
      native,
      reason: spec.reason,
      evidence,
      safetyNotes: spec.safetyNotes ?? [],
      regeneration: spec.regeneration,
    });
  }
  return out;
}

/** Simple .gitignore check: does any pattern ignore a top-level directory `name`? */
export async function isGitIgnored(ctx: ArtifactContext, name: string): Promise<boolean> {
  const lines = await ctx.gitignore();
  return lines.some((raw) => {
    if (raw.startsWith('!')) return false;
    const l = raw
      .replace(/^\//, '')
      .replace(/\/$/, '')
      .replace(/\/\*\*$/, '');
    return l === name || l === `${name}/` || l === `**/${name}` || l === `*/${name}`;
  });
}

export const has = (ctx: ArtifactContext, ...names: string[]) =>
  names.some((n) => ctx.rootEntries.has(n));
export const hasMatching = (ctx: ArtifactContext, re: RegExp) =>
  [...ctx.rootEntries].some((n) => re.test(n));
