import { describe, expect, it } from 'vitest';
import { launchPlanText } from '../../packages/cli/src/dashboard.ts';

/** The terminal says what the automatic scan will read before the browser opens. */
describe('launch plan text', () => {
  const home = '/Users/me';
  it('full storage scan: project folders, media locations, read-only, nothing selected', () => {
    const s = launchPlanText(
      {
        enabled: true,
        mode: 'full',
        roots: ['/Users/me/Projects'],
        mediaRoots: ['/Users/me/Downloads', '/Users/me/Movies'],
      },
      home,
    );
    expect(s).toContain('read-only full storage scan');
    expect(s).toContain('~/Projects');
    expect(s).toContain('~/Downloads, ~/Movies');
    expect(s).toContain('Nothing is selected or deleted automatically');
    expect(s).not.toContain('/Users/me');
  });
  it('developer-only and off', () => {
    const dev = launchPlanText(
      { enabled: true, mode: 'developer', roots: [], mediaRoots: [] },
      home,
    );
    expect(dev).toContain('developer storage scan');
    expect(dev).not.toContain('media');
    expect(
      launchPlanText({ enabled: false, mode: 'full', roots: [], mediaRoots: [] }, home),
    ).toContain('off');
  });
});
