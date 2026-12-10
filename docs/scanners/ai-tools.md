# AI developer tool storage: rule catalogue (#30)

Read-only catalogue of what the `ai-tools` scanner reports and why. The scanner reads **no file contents** in these folders; it only checks whether directories exist, lists cache entry names, and runs `ollama list`.

| Tool               | Location                                                                   | What it holds                                      | Classification       | Action                                                                              |
| ------------------ | -------------------------------------------------------------------------- | -------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| Ollama             | models via `ollama list`                                                   | Model weights (shared layers)                      | High risk, per model | Report-only in the 0.1 beta; the `ollama rm <model>` adapter exists but is disabled |
| Ollama (no CLI)    | `~/.ollama/models`                                                         | Model store                                        | Protected            | Report only: install the CLI to manage models                                       |
| Hugging Face       | `~/.cache/huggingface/hub/{models,datasets,spaces}--*` (or `HF_HUB_CACHE`) | Downloaded repos                                   | High risk, per repo  | Move to Trash                                                                       |
| LM Studio          | `~/.lmstudio/models`, `~/.cache/lm-studio/models`                          | Downloaded models                                  | High risk            | Report only: manage in LM Studio                                                    |
| Claude Code        | `~/.claude`                                                                | Conversations, credentials, settings, agent config | Protected            | Report only                                                                         |
| Codex CLI          | `~/.codex`                                                                 | Sessions, auth, config                             | Protected            | Report only                                                                         |
| Gemini CLI         | `~/.gemini`                                                                | Auth, history, settings                            | Protected            | Report only                                                                         |
| Cursor             | `~/.cursor`                                                                | Extensions, settings, history                      | Protected            | Report only                                                                         |
| Continue           | `~/.continue`                                                              | Config, sessions, index                            | Protected            | Report only                                                                         |
| Codeium / Windsurf | `~/.codeium`                                                               | Auth, index, config                                | Protected            | Report only                                                                         |
| GitHub Copilot     | `~/.copilot`                                                               | Auth and config                                    | Protected            | Report only                                                                         |

## Rules

- **Credentials, transcripts and model state are never labelled disposable.** No assistant directory is eligible for cleanup, and `~/.claude` and `~/.codex` are also in the platform's protected-path list, so even a bug in a scanner could not make them eligible.
- No subfolder of an assistant directory is treated as a cache unless the tool's own documentation says it is safe to delete. None is today; this catalogue will list the evidence if that changes.
- Model weights are high risk (large, slow or gated downloads) and never preselected.
- Hugging Face entries are individual repos, so you choose exactly which models to remove.

## Error and platform behaviour

| Situation                             | Behaviour                                                            |
| ------------------------------------- | -------------------------------------------------------------------- |
| `ollama` not installed                | Falls back to reporting `~/.ollama/models` as protected              |
| `ollama list` fails (app not running) | `tool-error` warning; no Ollama candidates                           |
| Unexpected `ollama list` output       | Lines that do not match the model-name pattern are ignored           |
| Folder unreadable                     | Skipped; size reported as partial with a `permission-denied` warning |
| Linux                                 | Same rules (paths are home-relative)                                 |
