import { CATEGORY_LABELS } from '@dsa/contracts';
import type { ScannerDefinition } from '@dsa/core';

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Markdown support matrix generated from scanner metadata (docs/scanners/README.md). */
export function renderScannerMatrix(defs: readonly ScannerDefinition[]): string {
  const lines = [
    '# Scanner support matrix',
    '',
    '<!-- Generated from scanner metadata by tests/unit/docs.test.ts. Do not edit by hand: run `UPDATE_DOCS=1 pnpm vitest run tests/unit/docs.test.ts`. -->',
    '',
    '| Scanner | id | Category | macOS | Linux | Windows | Default | Risk policy |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const d of defs)
    lines.push(
      `| ${cell(d.name)} | \`${d.id}\` | ${CATEGORY_LABELS[d.category]} | ${d.platforms.includes('darwin') ? 'yes' : 'no'} | ${d.platforms.includes('linux') ? 'experimental' : 'no'} | ${d.platforms.includes('win32') ? 'report only' : 'no'} | ${d.optIn ? 'opt-in' : 'on'} | ${cell(d.riskPolicy)} |`,
    );
  lines.push('', '## Details', '');
  for (const d of defs) {
    lines.push(`### ${d.name} (\`${d.id}\`)`, '', d.description, '');
    lines.push(`- **Detection:** ${d.detection}`);
    lines.push(`- **Permissions:** ${d.permissions}`);
    lines.push(`- **Risk policy:** ${d.riskPolicy}`);
    lines.push(`- **Cleanup:** ${d.cleanupStrategy}`);
    lines.push(`- **Regeneration:** ${d.regeneration}`);
    lines.push(`- **Cancellation:** ${d.cancellation}`);
    lines.push(`- **Errors:** ${d.errorHandling}`, '');
  }
  return lines.join('\n');
}
