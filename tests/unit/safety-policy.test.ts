import { describe, expect, it } from 'vitest';
import { createPlatformAdapter, type RawCandidate } from '@dsa/core';
import { checkPathPolicy, createSafetyPolicy, maxRisk } from '@dsa/safety';

const platform = createPlatformAdapter({
  platform: 'darwin',
  homeDir: '/Users/dev',
  dataDir: '/tmp/x',
});
const opts = { platform, allowedRoots: ['/Volumes/Work/code'] };
const raw = (over: Partial<RawCandidate>): RawCandidate => ({
  scannerId: 's',
  category: 'node',
  kind: 'directory',
  path: '/Users/dev/Projects/a/node_modules',
  resourceId: null,
  displayName: 'x',
  proposedRisk: 'low',
  method: 'trash',
  reason: 'r',
  evidence: [],
  regeneration: '',
  ...over,
});

describe('path policy', () => {
  it.each([
    ['/', 'outside'],
    ['/etc/hosts', 'outside'],
    ['/Users/dev', 'protected'],
    ['/Users/dev/Documents', 'protected'],
    ['/Users/dev/Library', 'protected'],
    ['/Users/dev/Library/Caches', 'protected'],
    ['/Users/dev/.Trash/project/node_modules', 'already moved'],
    ['/Volumes/Work/code/.Trashes/501/project/node_modules', 'external Trash'],
    ['/Users/dev/.ssh', 'protected'],
    ['/Users/dev/.ssh/keys-cache', 'credential'],
    ['/Users/dev/Projects/a/.git', 'protected name'],
    ['/Users/dev/Projects/a/.env.local', 'protected name'],
    ['/Users/dev/Projects/data.sqlite', 'protected name'],
    ['/Users/dev/Projects/../.ssh', 'traversal'],
    ['relative/path', 'absolute'],
    ['/Users/devil/x', 'outside'],
  ])('refuses %s', (p) => {
    expect(checkPathPolicy(p, opts).ok).toBe(false);
  });

  it.each([
    '/Users/dev/Projects/a/node_modules',
    '/Users/dev/Library/Caches/Homebrew',
    '/Users/dev/.npm/_cacache',
    '/Volumes/Work/code/x/target',
  ])('allows %s', (p) => {
    expect(checkPathPolicy(p, opts).ok).toBe(true);
  });

  it('refuses project roots and their ancestors', () => {
    const roots = new Set(['/Users/dev/Projects/a']);
    expect(checkPathPolicy('/Users/dev/Projects/a', opts, roots).ok).toBe(false);
    expect(checkPathPolicy('/Users/dev/Projects', opts, roots).ok).toBe(false);
    expect(checkPathPolicy('/Users/dev/Projects/a/node_modules', opts, roots).ok).toBe(true);
  });
});

describe('safety classification', () => {
  const policy = createSafetyPolicy(opts);
  const ctx = { knownScanner: true, projectRoots: new Set<string>() };

  it('raises protected paths to protected and makes them ineligible', () => {
    const d = policy.classify(raw({ path: '/Users/dev/Documents' }), ctx);
    expect(d.risk).toBe('protected');
    expect(d.eligible).toBe(false);
    expect(d.selectedByDefault).toBe(false);
  });
  it('treats unknown scanners as protected (fail closed)', () => {
    expect(policy.classify(raw({}), { ...ctx, knownScanner: false }).risk).toBe('protected');
  });
  it('never preselects high risk, even with a balanced preference', () => {
    const balanced = createSafetyPolicy({ ...opts, riskPreference: 'balanced' });
    expect(balanced.classify(raw({ proposedRisk: 'high' }), ctx).selectedByDefault).toBe(false);
    expect(balanced.classify(raw({ proposedRisk: 'medium' }), ctx).selectedByDefault).toBe(true);
    expect(policy.classify(raw({ proposedRisk: 'medium' }), ctx).selectedByDefault).toBe(false);
    expect(policy.classify(raw({ proposedRisk: 'low' }), ctx).selectedByDefault).toBe(true);
  });
  it('native cleanup without an adapter is high and ineligible', () => {
    const d = policy.classify(raw({ method: 'native', native: null }), ctx);
    expect(d.risk).toBe('high');
    expect(d.eligible).toBe(false);
  });
  it('beta-disabled native adapters are report-only and explain the manual command', () => {
    for (const [adapterId, params, preview] of [
      ['docker-container-prune', [], 'docker container prune --force'],
      ['ollama-rm', ['llama3.2:latest'], 'ollama rm llama3.2:latest'],
    ] as const) {
      const d = policy.classify(
        raw({
          kind: 'native',
          path: null,
          method: 'native',
          proposedRisk: 'medium',
          native: { adapterId, params: [...params], preview, description: preview },
        }),
        ctx,
      );
      expect(d.eligible).toBe(false);
      expect(d.selectedByDefault).toBe(false);
      expect(d.safetyNotes.join(' ')).toContain(`Disabled in this version`);
      expect(d.safetyNotes.join(' ')).toContain(preview);
    }
    const npm = policy.classify(
      raw({
        kind: 'native',
        path: null,
        method: 'native',
        proposedRisk: 'low',
        native: {
          adapterId: 'npm-cache-clean',
          params: [],
          preview: 'npm cache clean --force',
          description: 'npm cache',
        },
      }),
      ctx,
    );
    expect(npm.eligible).toBe(true);
  });
  it('unknown sizes cannot stay low', () => {
    const d = policy.classify(
      raw({
        sizes: {
          logicalBytes: null,
          allocatedBytes: null,
          reclaimableBytes: null,
          sharedBytes: 0,
          fileCount: null,
          unreadableEntries: 0,
          accuracy: 'unknown',
        },
      }),
      ctx,
    );
    expect(d.risk).toBe('medium');
  });
  it('risk can only be raised', () => {
    expect(maxRisk('low', 'high')).toBe('high');
    expect(maxRisk('protected', 'low')).toBe('protected');
  });
});
