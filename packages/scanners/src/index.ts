import { ScannerRegistry } from '@dsa/core';
import { aiScanner } from './ai.ts';
import { dockerScanner } from './docker.ts';
import { goScanner, jvmScanner, pythonScanner, rubyScanner, rustScanner } from './ecosystems.ts';
import { androidScanner, homebrewScanner, ideScanner, xcodeScanner } from './macos.ts';
import { leftoversScanner } from './leftovers.ts';
import { jsBuildScanner, nodeCachesScanner, nodeProjectScanner } from './node.ts';
import { backupsScanner, largeFilesScanner } from './personal.ts';
import { runtimesScanner } from './runtimes.ts';

export const ALL_SCANNERS = [
  nodeProjectScanner,
  jsBuildScanner,
  nodeCachesScanner,
  pythonScanner,
  jvmScanner,
  rustScanner,
  goScanner,
  rubyScanner,
  xcodeScanner,
  homebrewScanner,
  ideScanner,
  androidScanner,
  dockerScanner,
  aiScanner,
  runtimesScanner,
  leftoversScanner,
  backupsScanner,
  largeFilesScanner,
];

export function createDefaultRegistry(): ScannerRegistry {
  const r = new ScannerRegistry();
  for (const s of ALL_SCANNERS) r.register(s);
  return r;
}

export * from './ai.ts';
export * from './applications.ts';
export * from './docker.ts';
export * from './ecosystems.ts';
export * from './helpers.ts';
export * from './leftovers.ts';
export * from './matrix.ts';
export * from './macos.ts';
export * from './node.ts';
export * from './personal.ts';
export * from './runtimes.ts';
