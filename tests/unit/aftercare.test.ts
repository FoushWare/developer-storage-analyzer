import { expect, it } from 'vitest';
import { openAftercare } from '@dsa/cleanup';
import { fakeRunner } from '../helpers/fixtures.ts';
it('only opens the Trash and requests the restart dialog', async () => {
  const runner = fakeRunner({ osascript: (args) => ({ exitCode: args.length === 4 ? 0 : 1 }) });
  expect(await openAftercare('trash', runner)).toBe(true);
  expect(await openAftercare('restart', runner)).toBe(false);
  expect(runner.calls.map((c) => c.args)).toEqual([
    [
      '-e',
      'tell application "Finder" to open trash',
      '-e',
      'tell application "Finder" to activate',
    ],
    ['-e', 'tell application "loginwindow" to «event aevtrrst»'],
  ]);
});
