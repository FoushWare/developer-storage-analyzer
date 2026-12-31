import path from 'node:path';
import { recommendCandidates } from './recommend.ts';
import {
  BETA_DISABLED_NATIVE_ADAPTERS,
  NEVER_AUTO_SELECT_CATEGORIES,
  type RiskLevel,
} from '@dsa/contracts';
import {
  isWithin,
  normalizeAbsolute,
  PLATFORM_NAMES,
  type PlatformAdapter,
  type RawCandidate,
  type SafetyDecision,
  type SafetyPolicy,
} from '@dsa/core';

export const RISK_ORDER: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2, protected: 3 };

export function maxRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return RISK_ORDER[a] >= RISK_ORDER[b] ? a : b;
}

/** Base names that are never cleanup targets on their own, wherever they appear. */
export const PROTECTED_NAMES = new Set([
  '.git',
  '.hg',
  '.svn',
  '.ssh',
  '.gnupg',
  '.aws',
  '.kube',
  '.env',
  '.netrc',
  '.npmrc',
  '.pypirc',
  'id_rsa',
  'id_ed25519',
  'Keychains',
]);

const PROTECTED_NAME_PATTERNS = [
  /^\.env(\..*)?$/,
  /\.pem$/,
  /\.key$/,
  /\.(sqlite|sqlite3|db)$/,
  /credential/i,
  /secret/i,
];

/** Path segments that mark credential stores; nothing inside them is ever eligible. */
const CREDENTIAL_SEGMENTS = new Set([
  '.ssh',
  '.gnupg',
  '.aws',
  'Keychains',
  '.kube',
  '.password-store',
]);

export interface PolicyOptions {
  platform: PlatformAdapter;
  /** Additional roots inside which cleanup is permitted (scan roots). Home is always allowed. */
  allowedRoots?: string[];
  riskPreference?: 'conservative' | 'balanced';
}

export interface PathVerdict {
  ok: boolean;
  reason: string;
}

/**
 * Centralised path rules shared by classification (scan time) and revalidation
 * (execution time). Purely lexical; the execution guard adds filesystem checks.
 */
export function checkPathPolicy(
  p: string,
  opts: PolicyOptions,
  projectRoots: ReadonlySet<string> = new Set(),
): PathVerdict {
  let normalized: string;
  try {
    normalized = normalizeAbsolute(p);
  } catch (err) {
    return { ok: false, reason: (err as Error).message };
  }
  if (normalized !== p) return { ok: false, reason: 'Path is not in canonical form' };

  const trash = opts.platform.trashDir;
  if (
    (trash && (isWithin(normalized, trash) || isWithin(trash, normalized))) ||
    normalized.split(path.sep).some((part) => /^\.trash(es)?$/i.test(part))
  )
    return { ok: false, reason: 'Trash cannot be a cleanup target' };
  const allowed = [opts.platform.homeDir, ...(opts.allowedRoots ?? [])];
  if (!allowed.some((root) => isWithin(normalized, root) && normalized !== root)) {
    return { ok: false, reason: 'Outside the approved cleanup roots' };
  }
  for (const prot of opts.platform.protectedPaths()) {
    if (isWithin(prot, normalized)) {
      return {
        ok: false,
        reason: normalized === prot ? 'Protected location' : 'Contains a protected location',
      };
    }
  }
  const base = path.basename(normalized);
  if (PROTECTED_NAMES.has(base) || PROTECTED_NAME_PATTERNS.some((re) => re.test(base))) {
    return {
      ok: false,
      reason: `"${base}" is a protected name (source, VCS metadata, credentials or databases)`,
    };
  }
  const segments = normalized.split(path.sep);
  if (segments.some((s) => CREDENTIAL_SEGMENTS.has(s)))
    return { ok: false, reason: 'Inside a credential store' };
  for (const root of projectRoots) {
    if (isWithin(root, normalized))
      return { ok: false, reason: 'Is or contains a project root (source code)' };
  }
  return { ok: true, reason: 'Within approved roots' };
}

export function createSafetyPolicy(opts: PolicyOptions): SafetyPolicy {
  return {
    recommend: recommendCandidates,
    projectProtection(target, roots) {
      const verdict = checkPathPolicy(target, opts, roots);
      return verdict.ok ? null : verdict.reason;
    },
    classify(raw: RawCandidate, ctx): SafetyDecision {
      const notes = [...(raw.safetyNotes ?? [])];
      let risk: RiskLevel = raw.proposedRisk;
      let reason = raw.reason;

      if (!ctx.knownScanner) {
        return {
          risk: 'protected',
          eligible: false,
          reason: 'Unclassified resource (no registered scanner)',
          safetyNotes: notes,
          selectedByDefault: false,
        };
      }
      if (raw.path) {
        const verdict = checkPathPolicy(raw.path, opts, ctx.projectRoots);
        if (!verdict.ok) {
          risk = 'protected';
          reason = `${raw.reason} — protected: ${verdict.reason}`;
          notes.push(verdict.reason);
        }
      } else if (raw.kind !== 'native') {
        risk = 'protected';
        reason = 'Missing path for filesystem resource';
      }
      if (raw.method === 'native' && !raw.native) {
        risk = maxRisk(risk, 'high');
        notes.push('Native cleanup without an allowlisted adapter');
      }
      if (raw.sizes?.accuracy === 'unknown' && risk === 'low') {
        risk = 'medium';
        notes.push('Size could not be measured; raised to medium risk');
      }
      const betaDisabled =
        raw.method === 'native' &&
        Boolean(raw.native) &&
        BETA_DISABLED_NATIVE_ADAPTERS.includes(raw.native!.adapterId);
      if (betaDisabled)
        notes.push(
          `Disabled in this version: review it and run \`${raw.native!.preview}\` yourself if you want to remove it`,
        );
      // Windows stage 1 (#66): scan and report only. The executor refuses as well.
      const cleanupOff = !opts.platform.cleanupSupported;
      if (cleanupOff)
        notes.push(
          `Report only: cleanup is not available on ${PLATFORM_NAMES[opts.platform.platform]} in this version`,
        );
      const eligible =
        !cleanupOff &&
        !betaDisabled &&
        risk !== 'protected' &&
        raw.method !== 'none' &&
        (raw.method !== 'native' || Boolean(raw.native));
      const preselect =
        opts.riskPreference === 'balanced' ? risk === 'low' || risk === 'medium' : risk === 'low';
      return {
        risk,
        eligible,
        reason,
        safetyNotes: notes,
        selectedByDefault:
          eligible &&
          preselect &&
          RISK_ORDER[risk] < RISK_ORDER.high &&
          !raw.personalData &&
          !NEVER_AUTO_SELECT_CATEGORIES.includes(raw.category),
      };
    },
  };
}
