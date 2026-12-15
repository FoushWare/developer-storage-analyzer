import { describe, expect, it } from 'vitest';
import type { Candidate, ScanEvent } from '@dsa/contracts';
import {
  kindOf,
  newLive,
  reduceLive,
  replayLive,
  stepStates,
} from '../../apps/dashboard/src/liveScan.ts';

/** Progress panel state (#112): every scan starts empty; nothing leaks between scans. */
const started = (scanId: string, scanners = ['node-projects']): ScanEvent => ({
  type: 'scan-started',
  scanId,
  startedAt: '2026-12-14T10:00:00.000Z',
  roots: [],
  scanners,
});
const candidate = (scanId: string, bytes: number): ScanEvent => ({
  type: 'candidate',
  scanId,
  candidate: {
    displayName: `item-${bytes}`,
    category: 'node',
    sizes: { allocatedBytes: bytes },
  } as unknown as Candidate,
});

describe('live scan progress', () => {
  it('shows the storage measured so far during the inventory step, and resets per scan', () => {
    let l = reduceLive(null, started('a', ['node-projects', 'large-files']));
    l = reduceLive(l, { type: 'phase', scanId: 'a', phase: 'inventory' });
    expect(l!.inventoryStartedAt).not.toBeNull();
    const inv = {
      files: 1200,
      directories: 80,
      allocatedBytes: 5_000_000,
      unscanned: 2,
      byCategory: { documents: 4_000_000, other: 1_000_000 },
    };
    l = reduceLive(l, {
      type: 'progress',
      scanId: 'a',
      elapsedMs: 1000,
      directoriesVisited: 80,
      filesVisited: 1200,
      candidatesFound: 0,
      currentPath: null,
      currentScanner: 'Storage inventory',
      inventory: inv,
    });
    expect(l!.inventory).toEqual(inv);
    // A progress event without inventory figures keeps the last ones.
    l = reduceLive(l, {
      type: 'progress',
      scanId: 'a',
      elapsedMs: 1100,
      directoriesVisited: 81,
      filesVisited: 1200,
      candidatesFound: 0,
      currentPath: null,
      currentScanner: null,
    });
    expect(l!.inventory).toEqual(inv);
    const next = reduceLive(l, started('b'));
    expect(next!.inventory).toBeNull();
    expect(next!.inventoryStartedAt).toBeNull();
  });

  it('a new scan starts from an empty panel, whatever the previous scan found', () => {
    let l = reduceLive(null, started('a'));
    l = reduceLive(l, candidate('a', 500));
    l = reduceLive(l, { type: 'phase', scanId: 'a', phase: 'sizing' });
    expect(l!.bytesFound).toBe(500);
    const next = reduceLive(l, started('b'));
    expect(next!.scanId).toBe('b');
    expect(next!.bytesFound).toBe(0);
    expect(next!.recent).toEqual([]);
    expect(next!.byCategory).toEqual({});
    expect(next!.phasesSeen).toEqual([]);
  });

  it('ignores events of another scan', () => {
    const l = reduceLive(null, started('b'));
    const after = reduceLive(l, candidate('a', 999));
    expect(after).toBe(l);
    expect(
      reduceLive(l, { type: 'scan-finished', scanId: 'a', status: 'completed', durationMs: 1 }),
    ).toBe(l);
  });

  it('a finished scan never brings its panel back', () => {
    const finished = new Set(['a']);
    expect(reduceLive(null, candidate('a', 10), finished)).toBeNull();
    expect(reduceLive(null, started('a'), finished)).toBeNull();
    expect(
      reduceLive(null, { type: 'scan-finished', scanId: 'z', status: 'completed', durationMs: 1 }),
    ).toBeNull();
  });

  it('says what the scan covers, from its scanners', () => {
    expect(kindOf(['node-projects', 'xcode'])).toBe('developer');
    expect(kindOf(['large-files'])).toBe('media');
    expect(kindOf(['node-projects', 'large-files'])).toBe('full');
    expect(kindOf([])).toBe('unknown');
    expect(reduceLive(null, started('m', ['large-files']))!.kind).toBe('media');
  });

  it('shows steps as done, current and not started, and all done when finishing', () => {
    let l = reduceLive(null, started('a'))!;
    l = reduceLive(l, { type: 'phase', scanId: 'a', phase: 'projects' })!;
    const s = stepStates(l);
    expect(s.find((x) => x.phase === 'preparing')!.state).toBe('done');
    expect(s.find((x) => x.phase === 'projects')!.state).toBe('current');
    expect(s.find((x) => x.phase === 'sizing')!.state).toBe('todo');
    l = reduceLive(l, { type: 'scan-finished', scanId: 'a', status: 'completed', durationMs: 5 })!;
    expect(stepStates(l).every((x) => x.state === 'done')).toBe(true);
    expect(stepStates(newLive('x', 0)).every((x) => x.state === 'todo')).toBe(true);
  });

  it('rebuilds a running scan from the events the server kept', () => {
    const l = replayLive('a', '2026-12-14T10:00:00.000Z', [
      started('a', ['large-files', 'node-projects']),
      { type: 'phase', scanId: 'a', phase: 'known-locations' },
      candidate('old', 77), // another scan: ignored
    ]);
    expect(l.scanId).toBe('a');
    expect(l.kind).toBe('full');
    expect(l.phase).toBe('known-locations');
    expect(l.bytesFound).toBe(0);
  });
});
