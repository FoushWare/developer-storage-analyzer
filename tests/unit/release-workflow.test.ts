import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Invariants of the release workflow (#58). The workflow cannot run in tests, so these
 * checks keep its safety properties from regressing silently in a later edit.
 */

const file = path.join(import.meta.dirname, '../../.github/workflows/release.yml');
const text = fs.readFileSync(file, 'utf8');

/** The body of one job: from "  <name>:" to the next job or the end. */
function job(name: string): string {
  const start = text.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(0);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

describe('release workflow', () => {
  it('only runs when started by hand, with no default permissions', () => {
    expect(text).toMatch(/^on:\n {2}workflow_dispatch:/m);
    expect(text).not.toMatch(/^ {2}(push|pull_request|release|schedule):/m);
    expect(text).toMatch(/^permissions: \{\}$/m);
    expect(text).toMatch(/concurrency:\n {2}group: release-npm\n {2}cancel-in-progress: false/);
  });

  it('pins every action to a full commit SHA', () => {
    const uses = [...text.matchAll(/uses: (\S+)/g)].map((m) => m[1]!);
    expect(uses.length).toBeGreaterThan(5);
    for (const u of uses) expect(u, u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });

  it('gives each job only the permissions it needs', () => {
    expect(job('verify')).toMatch(/permissions:\n {6}contents: read\n/);
    expect(job('publish')).toMatch(/permissions:\n {6}contents: read\n {6}id-token: write\n/);
    expect(job('github')).toMatch(/permissions:\n {6}contents: write\n/);
    expect(job('smoke')).toMatch(/permissions: \{\}/);
    for (const j of ['verify', 'github', 'smoke']) expect(job(j)).not.toMatch(/id-token/);
  });

  it('binds publishing to the npm-release environment and exposes the token only on request', () => {
    const publish = job('publish');
    expect(publish).toMatch(/environment: npm-release/);
    const tokenRefs = text.match(/secrets\.NPM_TOKEN/g) ?? [];
    expect(tokenRefs).toHaveLength(1);
    expect(publish).toContain(
      "NODE_AUTH_TOKEN: ${{ inputs.npm_auth == 'bootstrap-token' && secrets.NPM_TOKEN || '' }}",
    );
    for (const j of ['verify', 'github', 'smoke']) expect(job(j)).not.toMatch(/secrets\./);
    expect(text).toMatch(
      /npm_auth:[\s\S]*?default: oidc[\s\S]*?options: \[oidc, bootstrap-token\]/,
    );
  });

  it('removes the token file whatever happens and never writes it in the OIDC path', () => {
    const publish = job('publish');
    expect(publish).toContain(`trap 'rm -f "$HOME/.npmrc"' EXIT`);
    const oidc = publish.slice(
      publish.indexOf('          else\n            if [ "$EXISTS" = no ]'),
    );
    expect(oidc.slice(0, oidc.indexOf('npm publish'))).not.toMatch(/_authToken/);
  });

  it('publishes the verified tarball, never a rebuild, with the requested dist-tag', () => {
    const publish = job('publish');
    expect(publish).toMatch(/sha256sum -c -/);
    expect(publish).toContain('npm publish "./release/$FILE" --tag "$DIST_TAG"');
    expect(publish).not.toMatch(/pnpm (build|install)|npm pack/);
  });

  it('refuses a prerelease on latest and checks latest did not move', () => {
    expect(job('verify')).toMatch(/a prerelease cannot be published as latest/);
    expect(job('publish')).toMatch(/latest moved from \$LATEST_BEFORE/);
  });

  it('gates the package with the tested check script', () => {
    expect(job('verify')).toContain(
      'node scripts/check-release-package.mjs "$RUNNER_TEMP/release/$FILE" --version "$VERSION" --dist-tag "$DIST_TAG"',
    );
  });

  it('checks that README images load anonymously after publishing', () => {
    const smoke = job('smoke');
    // Registry propagation: the exact version is installed with retries, then the tag is checked.
    expect(smoke).toMatch(/for i in \$\(seq 1 10\)/);
    expect(smoke).toMatch(/"\$PACKAGE@\$VERSION"/);
    expect(smoke).toMatch(/npm view "\$PACKAGE@\$DIST_TAG" version/);
    expect(smoke).toMatch(/cdn\\\.jsdelivr\\\.net/);
    expect(smoke).toMatch(/"200 image\/"\*/);
    expect(smoke).not.toMatch(/Authorization|GH_TOKEN|NODE_AUTH_TOKEN/);
  });
});
