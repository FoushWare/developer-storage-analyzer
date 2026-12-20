/**
 * A simulated running Smart Scan for screenshots only (synthetic numbers, no real machine):
 * the dashboard is fed these events instead of a live scan.
 */
export const LIVE = (() => {
  const startedAt = new Date(Date.now() - 95_000).toISOString();
  const scanId = 'scan_demo_live';
  const ev = (e: Record<string, unknown>) => ({ scanId, ...e });
  return {
    scanId,
    startedAt,
    events: [
      ev({
        type: 'scan-started',
        startedAt,
        roots: [],
        scanners: ['node-projects', 'large-files'],
      }),
      ...['preparing', 'known-locations', 'projects', 'native-tools', 'sizing', 'classifying'].map(
        (phase) => ev({ type: 'phase', phase }),
      ),
      ev({ type: 'phase', phase: 'inventory' }),
      ev({
        type: 'progress',
        elapsedMs: 95_000,
        directoriesVisited: 61_240,
        filesVisited: 612_800,
        candidatesFound: 214,
        currentPath: null,
        currentScanner: 'Storage inventory',
        inventory: {
          files: 412_600,
          directories: 38_900,
          allocatedBytes: 48_300_000_000,
          unscanned: 37,
          byCategory: {
            'developer-projects': 12_400_000_000,
            dependencies: 9_800_000_000,
            'app-support': 7_100_000_000,
            'production-media': 6_200_000_000,
            installers: 4_900_000_000,
            images: 3_300_000_000,
            videos: 180_000_000,
            other: 4_600_000_000,
          },
        },
      }),
    ],
  };
})();
