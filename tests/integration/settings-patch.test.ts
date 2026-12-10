import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@dsa/app';
import { SettingsPatch } from '@dsa/contracts';
import { createFixture, fakeRunner, type Fixture } from '../helpers/fixtures.ts';

/** Saving one setting must never reset the others to their defaults. */

let fx: Fixture;
let app: App;
beforeEach(async () => {
  fx = await createFixture();
  app = new App({ platform: fx.platform, runner: fakeRunner({}), toolVersion: 'test' });
});
afterEach(async () => fx.cleanup());

describe('settings patches', () => {
  it('parses only the fields that were sent', () => {
    expect(SettingsPatch.parse({ privacyMode: true })).toEqual({ privacyMode: true });
    expect(() => SettingsPatch.parse({ port: 1 })).toThrow();
  });

  it('keeps every other saved setting when one is changed', async () => {
    await app.updateSettings({
      autoScanOnLaunch: false,
      recommendSelection: false,
      scanRoots: [fx.projects],
      exclusions: [fx.home + '/Projects/keep'],
      disabledScanners: ['docker'],
      theme: 'dark',
    });
    // The dashboard's Privacy button, for example, sends just this one field.
    await app.updateSettings(SettingsPatch.parse({ privacyMode: true }));
    const s = await app.getSettings();
    expect(s.privacyMode).toBe(true);
    expect(s.autoScanOnLaunch).toBe(false);
    expect(s.recommendSelection).toBe(false);
    expect(s.scanRoots).toEqual([fx.projects]);
    expect(s.exclusions).toEqual([fx.home + '/Projects/keep']);
    expect(s.disabledScanners).toEqual(['docker']);
    expect(s.theme).toBe('dark');
  });

  it('refuses relative or pattern entries for saved folders, so nothing depends on the working folder', async () => {
    for (const bad of ['**/x/**', 'node_modules', './Projects'])
      await expect(app.updateSettings({ exclusions: [bad] })).rejects.toMatchObject({
        code: 'invalid-path',
      });
    await expect(app.updateSettings({ scanRoots: ['Projects'] })).rejects.toMatchObject({
      code: 'invalid-path',
    });
    const s = await app.updateSettings({ exclusions: ['~/Projects/keep'] });
    expect(s.exclusions).toEqual([fx.home + '/Projects/keep']);
  });
});
