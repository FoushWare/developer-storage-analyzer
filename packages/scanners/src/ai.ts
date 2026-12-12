import fs from 'node:fs/promises';
import path from 'node:path';
import type { RawCandidate, ScanContext, ScannerDefinition } from '@dsa/core';
import { parseHumanSize } from '@dsa/core';

export { OLLAMA_NAME_PATTERN as OLLAMA_MODEL_NAME } from '@dsa/contracts';
import { OLLAMA_NAME_PATTERN as OLLAMA_MODEL_NAME } from '@dsa/contracts';

export function parseOllamaList(
  stdout: string,
): Array<{ name: string; id: string; size: number | null; modified: string }> {
  const lines = stdout
    .split('\n')
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (lines.length === 0 || !/^NAME\s+ID\s+SIZE/i.test(lines[0]!)) return [];
  const out = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(/\s{2,}|\t+/);
    const [name, id, size, modified] = cols;
    if (!name || !id || !OLLAMA_MODEL_NAME.test(name)) continue;
    out.push({
      name,
      id,
      size: size ? parseHumanSize(size.replace(/\s+/g, '')) : null,
      modified: modified ?? '',
    });
  }
  return out;
}

async function listDirs(p: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(p, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

async function scanAi(ctx: ScanContext): Promise<RawCandidate[]> {
  const out: RawCandidate[] = [];
  const base = { scannerId: 'ai-tools', category: 'ai' as const, resourceId: null, native: null };

  // Ollama: one candidate per model, removed only through `ollama rm <model>`.
  const ollama = await ctx.runner.which('ollama');
  if (ollama) {
    const res = await ctx.runner.run(ollama, ['list'], { timeoutMs: 15_000, signal: ctx.signal });
    if (res.exitCode === 0) {
      for (const m of parseOllamaList(res.stdout)) {
        out.push({
          ...base,
          kind: 'native',
          path: null,
          resourceId: `ollama:${m.name}`,
          displayName: `Ollama model ${m.name}`,
          proposedRisk: 'high',
          method: 'native',
          native: {
            adapterId: 'ollama-rm',
            params: [m.name],
            preview: `ollama rm ${m.name}`,
            description: `Remove the Ollama model ${m.name}`,
          },
          reason: 'Downloaded model weights',
          evidence: [
            `ollama list: ${m.name} (${m.id})`,
            m.modified ? `Modified ${m.modified}` : 'Modification time unknown',
          ],
          safetyNotes: [
            'Models are large to re-download and may be customised (Modelfiles)',
            'Layers shared between models are freed only when no model uses them',
          ],
          regeneration: `ollama pull ${m.name}`,
          sizes: {
            logicalBytes: m.size,
            allocatedBytes: m.size,
            reclaimableBytes: m.size,
            sharedBytes: 0,
            fileCount: null,
            unreadableEntries: 0,
            accuracy: m.size === null ? 'unknown' : 'estimated',
          },
          measure: false,
        });
      }
    } else {
      ctx.warn({
        code: 'tool-error',
        message: 'ollama list failed (is the Ollama app running?)',
        path: null,
      });
    }
  } else if ((await ctx.exists(ctx.home('.ollama/models'))) === 'directory') {
    out.push({
      ...base,
      kind: 'directory',
      path: ctx.home('.ollama/models'),
      displayName: 'Ollama models',
      proposedRisk: 'protected',
      method: 'none',
      reason: 'Ollama model store; install the ollama CLI to manage individual models',
      evidence: ['~/.ollama/models exists'],
      regeneration: 'ollama pull <model>',
    });
  }

  // Hugging Face hub cache: one candidate per cached repo.
  const hub = process.env.HF_HUB_CACHE ?? ctx.home('.cache/huggingface/hub');
  for (const name of await listDirs(hub)) {
    const m = /^(models|datasets|spaces)--(.+)$/.exec(name);
    if (!m) continue;
    const repo = m[2]!.replace(/--/g, '/');
    out.push({
      ...base,
      kind: 'directory',
      path: path.join(hub, name),
      displayName: `Hugging Face ${m[1]!.slice(0, -1)} ${repo}`,
      proposedRisk: 'high',
      method: 'trash',
      reason: 'Cached Hugging Face repository (model weights or dataset)',
      evidence: [`Hugging Face hub cache entry ${name}`],
      safetyNotes: [
        'Large downloads; gated models may require re-authentication to download again',
      ],
      regeneration: `Downloaded again on next use (huggingface-cli download ${repo})`,
    });
  }

  // LM Studio models.
  for (const p of ['.lmstudio/models', '.cache/lm-studio/models']) {
    if ((await ctx.exists(ctx.home(p))) === 'directory')
      out.push({
        ...base,
        kind: 'directory',
        path: ctx.home(p),
        displayName: 'LM Studio models',
        proposedRisk: 'high',
        method: 'none',
        reason: 'Downloaded local models; manage individual models from LM Studio',
        evidence: [`~/${p} exists`],
        regeneration: 'Re-download from LM Studio',
      });
  }

  // Other ML framework caches: model weights and datasets, high risk and never preselected (#83).
  const darwin = ctx.platform.platform === 'darwin';
  for (const [rel, label, regen, method] of [
    [
      '.cache/torch',
      'PyTorch hub cache',
      'Downloaded again by torch.hub / torchvision on next use',
      'trash',
    ],
    [
      '.cache/huggingface/datasets',
      'Hugging Face datasets cache',
      'Downloaded again by datasets.load_dataset',
      'trash',
    ],
    [
      '.cache/huggingface/xet',
      'Hugging Face Xet cache',
      'Downloaded again on the next hub download',
      'trash',
    ],
    ['.cache/whisper', 'Whisper models', 'Downloaded again by whisper on next use', 'trash'],
    ['.keras/models', 'Keras models', 'Downloaded again by keras.applications', 'trash'],
    ['.keras/datasets', 'Keras datasets', 'Downloaded again by keras.datasets', 'trash'],
    [
      darwin ? 'Library/Application Support/nomic.ai/GPT4All' : '.local/share/nomic.ai/GPT4All',
      'GPT4All models',
      'Re-download from GPT4All',
      'none',
    ],
  ] as const) {
    if ((await ctx.exists(ctx.home(rel))) !== 'directory') continue;
    out.push({
      ...base,
      kind: 'directory',
      path: ctx.home(rel),
      displayName: label,
      proposedRisk: 'high',
      method,
      reason:
        method === 'none'
          ? `${label}; manage individual models from the app`
          : `${label}: downloaded model weights or datasets`,
      evidence: [`~/${rel} exists`],
      safetyNotes: ['Large downloads; gated models may require re-authentication'],
      regeneration: regen,
    });
  }

  // AI coding assistants: report footprint only — contain conversations, credentials and configuration.
  for (const [dir, label] of [
    ['.claude', 'Claude Code'],
    ['.codex', 'Codex CLI'],
    ['.gemini', 'Gemini CLI'],
    ['.cursor', 'Cursor'],
    ['.continue', 'Continue'],
    ['.codeium', 'Codeium / Windsurf'],
    ['.copilot', 'GitHub Copilot'],
  ] as const) {
    if ((await ctx.exists(ctx.home(dir))) === 'directory')
      out.push({
        ...base,
        kind: 'directory',
        path: ctx.home(dir),
        displayName: `${label} data`,
        proposedRisk: 'protected',
        method: 'none',
        reason: `${label} local data: conversations, credentials, agent configuration and history. Reported for visibility only`,
        evidence: [`~/${dir} exists`],
        safetyNotes: ['Never cleaned by this tool; use the tool’s own settings to manage history'],
        regeneration: 'Not regenerable',
      });
  }
  return out;
}

export const aiScanner: ScannerDefinition = {
  id: 'ai-tools',
  name: 'AI tools & models',
  category: 'ai',
  description:
    'Ollama models, Hugging Face cache and datasets, LM Studio, PyTorch, Whisper, Keras and GPT4All models, and the footprint of AI coding assistants.',
  platforms: ['darwin', 'linux'],
  detection:
    '`ollama list`; Hugging Face hub cache directory names; known LM Studio and assistant directories. No file contents are read.',
  permissions: 'Read access to the home directory; ollama CLI for per-model management.',
  riskPolicy:
    'Model weights are high risk and never preselected; assistant data (conversations, credentials) is protected.',
  cleanupStrategy:
    'Ollama models are report-only in the 0.1 beta (run `ollama rm <model>` yourself); move to Trash for Hugging Face cache entries; LM Studio and assistant data are report-only.',
  regeneration: 'Models can be downloaded again (network, possibly authentication).',
  cancellation: 'Commands time out after 15 s and are killed on cancel.',
  errorHandling: 'Missing tools are skipped; tool errors become warnings.',
  scan: scanAi,
};
