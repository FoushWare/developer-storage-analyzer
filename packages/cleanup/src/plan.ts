import type {
  Approval,
  Candidate,
  CleanupMode,
  CleanupPlan,
  PlanAction,
  ScanResult,
} from '@dsa/contracts';
import { BETA_DISABLED_NATIVE_ADAPTERS, SCHEMA_VERSION } from '@dsa/contracts';
import { canonicalJson, deepFreeze, isStrictlyWithin, randomId, sha256 } from '@dsa/core';
import { checkPathPolicy, fingerprint, type PolicyOptions } from '@dsa/safety';
import { NATIVE_ADAPTERS } from './native.ts';

export const PLAN_TTL_MS = 15 * 60 * 1000;

export interface CreatePlanInput {
  scan: ScanResult;
  candidateIds: string[];
  mode: CleanupMode;
  policy: PolicyOptions;
  now?: Date;
  ttlMs?: number;
}

function consequences(c: Candidate, mode: CleanupMode, method: PlanAction['method']): string[] {
  const out: string[] = [];
  if (method === 'trash')
    out.push('Moved to the Trash. Disk space is only released when you empty the Trash yourself.');
  if (method === 'delete') out.push('Permanently deleted. This cannot be undone.');
  if (method === 'native')
    out.push(`Runs \`${c.cleanup.native?.preview}\`. Tool-managed cleanups cannot be undone.`);
  if (c.risk === 'high')
    out.push('High risk: may remove data that is slow or impossible to regenerate.');
  if (c.regeneration) out.push(`To regenerate: ${c.regeneration}`);
  out.push(...c.safetyNotes);
  if (mode === 'permanent' && method === 'native')
    out.push('Permanent mode does not change how native tools clean up.');
  return out;
}

export function computePlanHash(plan: Omit<CleanupPlan, 'hash'> | CleanupPlan): string {
  const { hash: _ignored, ...body } = plan as CleanupPlan;
  return sha256(canonicalJson(body));
}

/**
 * Build an immutable cleanup plan from explicit user selections. Every selected id is
 * either turned into an action or listed in `rejected` with a reason — nothing is
 * silently dropped, and nothing outside the selection is ever added.
 */
export async function createPlan(input: CreatePlanInput): Promise<CleanupPlan> {
  const now = input.now ?? new Date();
  const byId = new Map(input.scan.candidates.map((c) => [c.id, c]));
  const projectRoots = new Set(
    [...input.scan.projects, ...(input.scan.inventory?.checkouts ?? [])].map((p) => p.root),
  );
  const rejected: CleanupPlan['rejected'] = [];
  const actions: PlanAction[] = [];
  const seen = new Set<string>();
  const nativeSeen = new Set<string>();
  const warnings: string[] = [];

  const selected: Candidate[] = [];
  for (const id of input.candidateIds) {
    if (seen.has(id)) {
      rejected.push({ candidateId: id, reason: 'Duplicate selection' });
      continue;
    }
    seen.add(id);
    const c = byId.get(id);
    if (!c) {
      rejected.push({ candidateId: id, reason: 'Not part of this scan' });
      continue;
    }
    if (!c.eligible || c.risk === 'protected' || c.cleanup.method === 'none') {
      rejected.push({
        candidateId: id,
        reason: 'Not eligible for cleanup (protected or report-only)',
      });
      continue;
    }
    selected.push(c);
  }

  // Parent/child overlap among selections: keep the outer one only.
  const paths = selected.filter((c) => c.path).map((c) => c.path!);
  for (const c of selected) {
    if (c.path && paths.some((p) => isStrictlyWithin(c.path!, p))) {
      rejected.push({ candidateId: c.id, reason: 'Already covered by another selected item' });
      continue;
    }
    let method: PlanAction['method'];
    if (c.cleanup.method === 'native') {
      const n = c.cleanup.native;
      if (
        !n ||
        !Object.hasOwn(NATIVE_ADAPTERS, n.adapterId) ||
        !NATIVE_ADAPTERS[n.adapterId]!.validateParams(n.params)
      ) {
        rejected.push({ candidateId: c.id, reason: 'Native cleanup adapter is not allowlisted' });
        continue;
      }
      if (BETA_DISABLED_NATIVE_ADAPTERS.includes(n.adapterId)) {
        rejected.push({
          candidateId: c.id,
          reason: 'This cleanup command is disabled in this version',
        });
        continue;
      }
      const key = `${n.adapterId}:${n.params.join('\u0000')}`;
      if (nativeSeen.has(key)) {
        rejected.push({ candidateId: c.id, reason: 'Same native command already planned' });
        continue;
      }
      nativeSeen.add(key);
      method = 'native';
    } else if (c.personalData && input.mode === 'permanent') {
      rejected.push({
        candidateId: c.id,
        reason: 'Personal files can only be moved to the Trash, never deleted permanently',
      });
      continue;
    } else {
      method = input.mode === 'permanent' ? 'delete' : 'trash';
    }

    let fp = null;
    if (method !== 'native') {
      if (!c.path) {
        rejected.push({ candidateId: c.id, reason: 'Missing path' });
        continue;
      }
      const verdict = checkPathPolicy(c.path, input.policy, projectRoots);
      if (!verdict.ok) {
        rejected.push({ candidateId: c.id, reason: verdict.reason });
        continue;
      }
      fp = await fingerprint(c.path);
      if (!fp) {
        rejected.push({ candidateId: c.id, reason: 'Item no longer exists or is a symbolic link' });
        continue;
      }
    }

    actions.push({
      actionId: `a${actions.length + 1}`,
      candidateId: c.id,
      scannerId: c.scannerId,
      displayName: c.displayName,
      category: c.category,
      method,
      path: c.path,
      native: method === 'native' ? c.cleanup.native : null,
      risk: c.risk,
      estimatedBytes: c.sizes.reclaimableBytes,
      fingerprint: fp,
      regeneration: c.regeneration,
      consequences: consequences(c, input.mode, method),
    });
  }

  if (actions.some((a) => a.method === 'trash'))
    warnings.push(
      'Items moved to the Trash keep using disk space until you empty the Trash. This tool never empties it.',
    );
  if (actions.some((a) => a.method === 'native'))
    warnings.push(
      'Native tool cleanups report their own estimates; actual free-space change may differ (e.g. Docker Desktop disk image).',
    );
  if (actions.some((a) => a.estimatedBytes === null))
    warnings.push('Some items have unknown sizes; they are not included in the estimate.');

  const body: Omit<CleanupPlan, 'hash'> = {
    schemaVersion: SCHEMA_VERSION,
    planId: randomId('plan'),
    scanId: input.scan.scanId,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + (input.ttlMs ?? PLAN_TTL_MS)).toISOString(),
    mode: input.mode,
    actions,
    rejected,
    estimatedBytes: actions.reduce((a, x) => a + (x.estimatedBytes ?? 0), 0),
    requiresHighRiskAcknowledgement: actions.some((a) => a.risk === 'high'),
    requiresPermanentAcknowledgement: actions.some((a) => a.method === 'delete'),
    warnings,
  };
  return deepFreeze({ ...body, hash: computePlanHash(body) });
}

export type ApprovalCheck = { ok: true } | { ok: false; code: string; reason: string };

export function checkApproval(
  plan: CleanupPlan,
  approval: Approval,
  now = new Date(),
): ApprovalCheck {
  if (approval.planId !== plan.planId)
    return { ok: false, code: 'plan-mismatch', reason: 'Approval is for a different plan' };
  if (computePlanHash(plan) !== plan.hash)
    return { ok: false, code: 'plan-tampered', reason: 'Plan contents changed after creation' };
  if (approval.planHash !== plan.hash)
    return { ok: false, code: 'hash-mismatch', reason: 'Approved plan hash does not match' };
  if (now.getTime() > Date.parse(plan.expiresAt))
    return { ok: false, code: 'plan-expired', reason: 'Plan expired; review a fresh plan' };
  if (plan.actions.length === 0)
    return { ok: false, code: 'empty-plan', reason: 'Plan has no actions' };
  if (!approval.dryRun) {
    if (plan.requiresHighRiskAcknowledgement && !approval.acknowledgeHighRisk)
      return {
        ok: false,
        code: 'high-risk-ack-required',
        reason: 'High-risk items require explicit acknowledgement',
      };
    if (plan.requiresPermanentAcknowledgement && !approval.acknowledgePermanent)
      return {
        ok: false,
        code: 'permanent-ack-required',
        reason: 'Permanent deletion requires explicit acknowledgement',
      };
  }
  return { ok: true };
}
