import { expect, it } from 'vitest';
import { suggestedProjects } from '../../apps/dashboard/src/storageModel.ts';

it('suggests uncovered project folders by dependency size, skipping hidden and nested packages', () => {
  const dirs = [
    'Projects/app',
    'Projects-old/web',
    'Library/app',
    '.cache/app',
    'Other/web/node_modules/pkg',
    'Other/web',
    'Other/web',
  ].map((name, i) => ({ path: '/Users/me/' + name + '/node_modules', allocatedBytes: i + 1 }));
  expect(suggestedProjects(dirs, ['/Users/me/Projects/'])).toEqual([
    '/Users/me/Other/web',
    '/Users/me/Projects-old/web',
  ]);
  expect(suggestedProjects(dirs, ['/Users/me'])).toEqual([]);
});

it('supports multiple toolchains without suggesting home, covered projects or duplicate parents', () => {
  const dirs = ['.gradle', 'app/.venv', 'app/.next', 'java/.gradle', 'web/.next'].map((name) => ({
    path: '/home/dev/' + name,
    allocatedBytes: 1,
  }));
  expect(suggestedProjects(dirs, ['~/web'], '/home/dev')).toEqual([
    '/home/dev/app',
    '/home/dev/java',
  ]);
  expect(
    suggestedProjects(
      [{ path: 'C:\\Users\\dev\\app\\node_modules', allocatedBytes: 1 }],
      ['C:\\Users\\dev\\app'],
    ),
  ).toEqual([]);
});
