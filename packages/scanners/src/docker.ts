import type { RawCandidate, ScanContext, ScannerDefinition } from '@dsa/core';
import { parseHumanSize, ToolUnavailableError } from '@dsa/core';

interface DfRow {
  Type: string;
  TotalCount: string;
  Active: string;
  Size: string;
  Reclaimable: string;
}

export function parseDockerDf(stdout: string): DfRow[] {
  const rows: DfRow[] = [];
  for (const line of stdout.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const obj = JSON.parse(t) as Partial<DfRow>;
      if (typeof obj.Type === 'string')
        rows.push({
          Type: obj.Type,
          TotalCount: String(obj.TotalCount ?? '0'),
          Active: String(obj.Active ?? '0'),
          Size: String(obj.Size ?? '0B'),
          Reclaimable: String(obj.Reclaimable ?? '0B'),
        });
    } catch {
      /* ignore non-JSON noise */
    }
  }
  return rows;
}

const reclaimable = (r: DfRow | undefined) =>
  r ? parseHumanSize(r.Reclaimable.replace(/\s*\(.*\)$/, '')) : null;
const total = (r: DfRow | undefined) => (r ? parseHumanSize(r.Size) : null);

function nativeCandidate(
  resourceId: string,
  displayName: string,
  size: number | null,
  partial: Omit<
    RawCandidate,
    'scannerId' | 'category' | 'kind' | 'path' | 'resourceId' | 'displayName' | 'sizes'
  >,
): RawCandidate {
  return {
    scannerId: 'docker',
    category: 'docker',
    kind: 'native',
    path: null,
    resourceId,
    displayName,
    sizes: {
      logicalBytes: size,
      allocatedBytes: size,
      reclaimableBytes: size,
      sharedBytes: 0,
      fileCount: null,
      unreadableEntries: 0,
      accuracy: size === null ? 'unknown' : 'estimated',
    },
    measure: false,
    ...partial,
  };
}

export async function scanDocker(ctx: ScanContext): Promise<RawCandidate[]> {
  const docker = await ctx.runner.which('docker');
  if (!docker) throw new ToolUnavailableError('Docker CLI not found on PATH');
  const res = await ctx.runner.run(docker, ['system', 'df', '--format', '{{json .}}'], {
    timeoutMs: 30_000,
    signal: ctx.signal,
  });
  if (res.exitCode !== 0)
    throw new ToolUnavailableError(
      `Docker daemon not reachable${res.stderr ? `: ${res.stderr.trim().split('\n')[0]}` : ''}`,
    );
  const rows = parseDockerDf(res.stdout);
  const byType = (t: string) => rows.find((r) => r.Type.toLowerCase().startsWith(t));
  const out: RawCandidate[] = [];
  const caveat =
    'Docker reports this estimate; on Docker Desktop the VM disk image does not shrink immediately, so free space on your Mac may not change';

  const build = byType('build cache');
  if (build && (reclaimable(build) ?? 0) > 0)
    out.push(
      nativeCandidate('docker:build-cache', 'Docker build cache', reclaimable(build), {
        proposedRisk: 'low',
        method: 'native',
        native: {
          adapterId: 'docker-builder-prune',
          params: [],
          preview: 'docker builder prune --force',
          description: 'Remove unused BuildKit cache',
        },
        reason: 'Unused BuildKit cache layers',
        evidence: [`docker system df: build cache ${build.Size}, reclaimable ${build.Reclaimable}`],
        safetyNotes: [caveat],
        regeneration: 'Rebuilt by the next docker build (slower first build)',
      }),
    );

  const images = byType('images');
  if (images && (reclaimable(images) ?? 0) > 0)
    out.push(
      nativeCandidate('docker:dangling-images', 'Dangling Docker images', null, {
        proposedRisk: 'low',
        method: 'native',
        native: {
          adapterId: 'docker-image-prune',
          params: [],
          preview: 'docker image prune --force',
          description: 'Remove dangling (untagged) images only',
        },
        reason: 'Untagged images not referenced by any container',
        evidence: [
          `docker system df: images ${images.Size}, reclaimable (all unused) ${images.Reclaimable}`,
        ],
        safetyNotes: [
          caveat,
          'Size unknown: Docker only reports reclaimable bytes for all unused images, which is more than dangling images alone',
        ],
        regeneration: 'Images can be pulled or rebuilt again',
      }),
    );

  const containers = byType('containers');
  if (containers && (reclaimable(containers) ?? 0) > 0)
    out.push(
      nativeCandidate(
        'docker:stopped-containers',
        'Stopped Docker containers',
        reclaimable(containers),
        {
          proposedRisk: 'high',
          method: 'native',
          native: {
            adapterId: 'docker-container-prune',
            params: [],
            preview: 'docker container prune --force',
            description: 'Remove all stopped containers',
          },
          reason: 'Stopped containers and their writable layers',
          evidence: [
            `docker system df: containers ${containers.TotalCount} total, ${containers.Active} active`,
          ],
          safetyNotes: [caveat, 'Stopped containers may contain data written inside the container'],
          regeneration:
            'Containers can be recreated from images, but data written inside them is lost',
        },
      ),
    );

  const volumes = byType('local volumes');
  if (volumes && (total(volumes) ?? 0) > 0)
    out.push(
      nativeCandidate('docker:volumes', 'Docker volumes', total(volumes), {
        proposedRisk: 'protected',
        method: 'none',
        native: null,
        reason: 'Volumes hold persistent data (databases, uploads); never cleaned automatically',
        evidence: [
          `docker system df: volumes ${volumes.TotalCount} total, ${volumes.Active} in use, ${volumes.Size}`,
        ],
        safetyNotes: [
          'Remove individual volumes yourself with `docker volume rm` after checking their contents',
        ],
        regeneration: 'Not regenerable',
      }),
    );

  if (ctx.platform.platform === 'darwin') {
    const raw = ctx.home('Library/Containers/com.docker.docker/Data/vms/0/data/Docker.raw');
    if ((await ctx.exists(raw)) === 'file')
      out.push({
        scannerId: 'docker',
        category: 'docker',
        kind: 'file',
        path: raw,
        resourceId: null,
        displayName: 'Docker Desktop disk image',
        proposedRisk: 'protected',
        method: 'none',
        native: null,
        reason:
          'Docker Desktop virtual disk (sparse file). Shown for information; manage it from Docker Desktop settings',
        evidence: ['Docker.raw present'],
        safetyNotes: ['Logical size is the disk limit; allocated size is the real usage'],
        regeneration: 'Not applicable',
      });
  }
  return out;
}

export const dockerScanner: ScannerDefinition = {
  id: 'docker',
  name: 'Docker',
  category: 'docker',
  description: 'Build cache, dangling images, stopped containers and volumes via the Docker CLI.',
  platforms: ['darwin', 'linux'],
  detection:
    '`docker system df --format {{json .}}` (machine-readable). Docker internal storage is never touched directly.',
  permissions: 'Access to the Docker daemon socket (Docker Desktop running).',
  riskPolicy: 'Build cache and dangling images low; stopped containers high; volumes protected.',
  cleanupStrategy:
    'Official docker prune commands only, each scoped narrowly. Volumes are never removed. In the 0.1 beta, stopped containers are report-only (the command is shown for you to run).',
  regeneration: 'Rebuild or pull images again.',
  cancellation: 'Command is killed if the scan is cancelled (30 s timeout).',
  errorHandling:
    'Missing CLI or stopped daemon marks the scanner unavailable; never an error for the whole scan.',
  scan: scanDocker,
};
