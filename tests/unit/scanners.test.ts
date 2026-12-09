import { describe, expect, it } from 'vitest';
import {
  createDefaultRegistry,
  parseDockerDf,
  parseOllamaList,
  OLLAMA_MODEL_NAME,
  scanDocker,
} from '@dsa/scanners';
import { createPlatformAdapter } from '@dsa/core';
import { fakeRunner } from '../helpers/fixtures.ts';
import path from 'node:path';

describe('scanner registry', () => {
  it('every scanner declares the full metadata contract', () => {
    for (const s of createDefaultRegistry().list()) {
      for (const k of [
        'id',
        'name',
        'category',
        'description',
        'detection',
        'permissions',
        'riskPolicy',
        'cleanupStrategy',
        'regeneration',
        'cancellation',
        'errorHandling',
      ] as const) {
        expect(String(s[k]).length, `${s.id}.${k}`).toBeGreaterThan(0);
      }
      expect(s.platforms.length).toBeGreaterThan(0);
    }
  });
});

describe('docker parsing', () => {
  it('parses `docker system df --format {{json .}}`', () => {
    const out = [
      '{"Active":"2","Reclaimable":"1.2GB (50%)","Size":"2.4GB","TotalCount":"5","Type":"Images"}',
      '{"Active":"1","Reclaimable":"10MB (100%)","Size":"12MB","TotalCount":"3","Type":"Containers"}',
      'garbage',
      '{"Active":"1","Reclaimable":"0B","Size":"3GB","TotalCount":"2","Type":"Local Volumes"}',
      '{"Active":"0","Reclaimable":"800MB","Size":"800MB","TotalCount":"40","Type":"Build Cache"}',
    ].join('\n');
    const rows = parseDockerDf(out);
    expect(rows).toHaveLength(4);
  });

  it('maps df rows to candidates with conservative risks; volumes protected', async () => {
    const runner = fakeRunner({
      docker: () => ({
        stdout: [
          '{"Active":"2","Reclaimable":"1.2GB (50%)","Size":"2.4GB","TotalCount":"5","Type":"Images"}',
          '{"Active":"1","Reclaimable":"10MB (100%)","Size":"12MB","TotalCount":"3","Type":"Containers"}',
          '{"Active":"1","Reclaimable":"0B","Size":"3GB","TotalCount":"2","Type":"Local Volumes"}',
          '{"Active":"0","Reclaimable":"800MB","Size":"800MB","TotalCount":"40","Type":"Build Cache"}',
        ].join('\n'),
      }),
    });
    const platform = createPlatformAdapter({ platform: 'linux', homeDir: '/nonexistent-home' });
    const ctx = {
      platform,
      runner,
      signal: new AbortController().signal,
      home: (...s: string[]) => path.join('/nonexistent-home', ...s),
      warn: () => {},
      exists: async () => null,
    };
    const c = await scanDocker(ctx);
    const by = (id: string) => c.find((x) => x.resourceId === id)!;
    expect(by('docker:build-cache').proposedRisk).toBe('low');
    expect(by('docker:build-cache').sizes!.reclaimableBytes).toBe(800_000_000);
    expect(by('docker:stopped-containers').proposedRisk).toBe('high');
    expect(by('docker:volumes').proposedRisk).toBe('protected');
    expect(by('docker:volumes').method).toBe('none');
    expect(by('docker:dangling-images').sizes!.accuracy).toBe('unknown');
    expect(runner.calls[0]!.args).toEqual(['system', 'df', '--format', '{{json .}}']);
  });

  it('marks docker unavailable when the daemon is not running', async () => {
    const runner = fakeRunner({
      docker: () => ({ exitCode: 1, stderr: 'Cannot connect to the Docker daemon' }),
    });
    const platform = createPlatformAdapter({ platform: 'linux', homeDir: '/x' });
    await expect(
      scanDocker({
        platform,
        runner,
        signal: new AbortController().signal,
        home: (...s) => path.join('/x', ...s),
        warn: () => {},
        exists: async () => null,
      }),
    ).rejects.toThrow(/not reachable/);
  });
});

describe('ollama parsing', () => {
  it('parses `ollama list` and rejects unsafe names', () => {
    const out =
      'NAME                ID              SIZE      MODIFIED\nllama3.2:latest     a80c4f17acd5    2.0 GB    3 weeks ago\nbad;rm -rf          xxx             1 GB      now\n';
    const models = parseOllamaList(out);
    expect(models).toEqual([
      { name: 'llama3.2:latest', id: 'a80c4f17acd5', size: 2_000_000_000, modified: '3 weeks ago' },
    ]);
    expect(OLLAMA_MODEL_NAME.test('$(whoami)')).toBe(false);
    expect(OLLAMA_MODEL_NAME.test('-rf')).toBe(false);
  });
});
