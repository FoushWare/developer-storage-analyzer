import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  ActionResult,
  Approval,
  CleanupEvent,
  CleanupPlan,
  ExecutionReport,
  PlanAction,
} from '@dsa/contracts';
import { SCHEMA_VERSION } from '@dsa/contracts';
import { PLATFORM_NAMES, randomId, type CommandRunner, type PlatformAdapter } from '@dsa/core';
import { verifyTarget, type PolicyOptions } from '@dsa/safety';
import { runNativeAdapter } from './native.ts';
import { checkApproval } from './plan.ts';
import { moveToTrash } from './trash.ts';

export class ApprovalError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApprovalError';
  }
}

export interface ExecuteDeps {
  platform: PlatformAdapter;
  runner: CommandRunner;
  policy: PolicyOptions;
  /** Project roots from the scan; never deletable. */
  projectRoots: ReadonlySet<string>;
  /** Plan ids already executed (non-dry-run); prevents replay. Mutated on success. */
  executedPlans: Set<string>;
  signal?: AbortSignal;
  onEvent?: (e: CleanupEvent) => void;
  now?: () => Date;
}

/**
 * Permanently delete a verified directory/file without following links:
 * rename to a random sibling, re-check identity, then remove the renamed tree.
 */
async function permanentDelete(
  target: string,
  expected: NonNullable<PlanAction['fingerprint']>,
): Promise<string | null> {
  const staged = path.join(path.dirname(target), `.dsa-deleting-${randomBytes(6).toString('hex')}`);
  await fs.rename(target, staged);
  const st = await fs.lstat(staged);
  if (st.dev !== expected.dev || st.ino !== expected.ino || st.isSymbolicLink()) {
    await fs.rename(staged, target).catch(() => undefined);
    return 'Identity changed during deletion; restored and skipped';
  }
  await fs.rm(staged, { recursive: true, force: false, maxRetries: 0 });
  return null;
}

function sumBy(results: ActionResult[], method: ActionResult['method']): number {
  return results
    .filter((r) => r.method === method)
    .reduce((a, r) => a + (r.estimatedBytes ?? 0), 0);
}

export async function executePlan(
  plan: CleanupPlan,
  approval: Approval,
  deps: ExecuteDeps,
): Promise<ExecutionReport> {
  const now = deps.now ?? (() => new Date());
  const check = checkApproval(plan, approval, now());
  if (!check.ok) throw new ApprovalError(check.code, check.reason);
  if (!approval.dryRun && deps.executedPlans.has(plan.planId))
    throw new ApprovalError('plan-already-executed', 'This plan has already been executed');
  if (!approval.dryRun) deps.executedPlans.add(plan.planId); // reserve before acting: no concurrent replays

  const executionId = randomId('exec');
  const emit = (e: CleanupEvent) => {
    try {
      deps.onEvent?.(e);
    } catch {
      /* ignore listener errors */
    }
  };
  const startedAt = now().toISOString();
  emit({
    type: 'execution-started',
    executionId,
    planId: plan.planId,
    actionCount: plan.actions.length,
    dryRun: approval.dryRun,
  });
  const before = approval.dryRun ? null : await deps.platform.diskUsage(deps.platform.homeDir);
  const results: ActionResult[] = [];
  const touched = new Set<string>();

  for (const action of plan.actions) {
    const t0 = Date.now();
    const base = {
      actionId: action.actionId,
      candidateId: action.candidateId,
      displayName: action.displayName,
      method: action.method,
      estimatedBytes: action.estimatedBytes,
      trashedTo: null as string | null,
    };
    const finish = (
      status: ActionResult['status'],
      reason: string | null,
      trashedTo: string | null = null,
    ) => {
      const r: ActionResult = { ...base, status, reason, trashedTo, durationMs: Date.now() - t0 };
      results.push(r);
      emit({ type: 'action-finished', executionId, result: r });
    };
    if (deps.signal?.aborted) {
      finish('cancelled', 'Cancelled before this action started');
      continue;
    }
    emit({
      type: 'action-started',
      executionId,
      actionId: action.actionId,
      displayName: action.displayName,
    });

    const key =
      action.path ?? `native:${action.native?.adapterId}:${action.native?.params.join(',')}`;
    if (touched.has(key)) {
      finish('skipped', 'Duplicate action');
      continue;
    }
    touched.add(key);

    // Windows stage 1 (#66): no cleanup of any kind, native commands included.
    if (!deps.platform.cleanupSupported) {
      finish(
        'skipped',
        `Cleanup is not available on ${PLATFORM_NAMES[deps.platform.platform]} in this version`,
      );
      continue;
    }

    try {
      if (action.method === 'native') {
        if (!action.native) {
          finish('failed', 'Missing native command');
          continue;
        }
        if (approval.dryRun) {
          finish('dry-run', `Would run: ${action.native.preview}`);
          continue;
        }
        const r = await runNativeAdapter(
          deps.runner,
          action.native.adapterId,
          action.native.params,
          {
            signal: deps.signal,
            isolatedHome: deps.platform.isolatedHome ? deps.platform.homeDir : null,
          },
        );
        finish(r.ok ? 'succeeded' : r.refused ? 'skipped' : 'failed', r.reason);
        continue;
      }

      // Filesystem actions: full revalidation immediately before acting.
      if (!action.path) {
        finish('failed', 'Missing path');
        continue;
      }
      const verdict = await verifyTarget(
        action.path,
        action.fingerprint,
        deps.policy,
        deps.projectRoots,
      );
      if (!verdict.ok) {
        finish('skipped', verdict.reason);
        continue;
      }
      if (approval.dryRun) {
        finish(
          'dry-run',
          action.method === 'trash' ? 'Would move to Trash' : 'Would permanently delete',
        );
        continue;
      }
      if (action.method === 'trash') {
        if (!deps.platform.trashDir) {
          finish('failed', 'Trash is not supported on this platform');
          continue;
        }
        const r = await moveToTrash(action.path, deps.platform.trashDir, now());
        finish(r.ok ? 'succeeded' : 'failed', r.reason, r.trashedTo);
      } else {
        const problem = await permanentDelete(action.path, action.fingerprint!);
        finish(problem ? 'skipped' : 'succeeded', problem);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      finish(
        'failed',
        code === 'EACCES' || code === 'EPERM'
          ? 'Permission denied'
          : `Failed: ${code ?? (err as Error).message}`,
      );
    }
  }

  const after = approval.dryRun ? null : await deps.platform.diskUsage(deps.platform.homeDir);
  const succeeded = results.filter((r) => r.status === 'succeeded');
  const failedOrSkipped = results.filter(
    (r) => r.status === 'failed' || r.status === 'skipped' || r.status === 'cancelled',
  );
  const caveats = [
    'Estimated sizes come from the scan; measured recovery is the change in free disk space and can be affected by other activity.',
    'APFS local snapshots and purgeable space can delay or hide recovered space.',
  ];
  if (succeeded.some((r) => r.method === 'trash'))
    caveats.unshift(
      'Items were moved to the Trash: space is released only after you empty the Trash.',
    );
  const status: ExecutionReport['status'] = approval.dryRun
    ? 'dry-run'
    : deps.signal?.aborted
      ? 'cancelled'
      : failedOrSkipped.length === 0
        ? 'completed'
        : succeeded.length === 0
          ? 'failed'
          : 'partial';
  const report: ExecutionReport = {
    schemaVersion: SCHEMA_VERSION,
    executionId,
    planId: plan.planId,
    scanId: plan.scanId,
    mode: plan.mode,
    dryRun: approval.dryRun,
    startedAt,
    finishedAt: now().toISOString(),
    status,
    results,
    estimatedBytes: plan.estimatedBytes,
    estimatedSucceededBytes: succeeded.reduce((a, r) => a + (r.estimatedBytes ?? 0), 0),
    breakdown: {
      movedToTrashBytes: sumBy(succeeded, 'trash'),
      deletedBytes: sumBy(succeeded, 'delete'),
      toolCleanedBytes: sumBy(succeeded, 'native'),
    },
    disk:
      before && after
        ? {
            freeBeforeBytes: before.freeBytes,
            freeAfterBytes: after.freeBytes,
            measuredRecoveredBytes: after.freeBytes - before.freeBytes,
          }
        : null,
    caveats,
  };
  emit({ type: 'execution-finished', executionId, report });
  return report;
}
