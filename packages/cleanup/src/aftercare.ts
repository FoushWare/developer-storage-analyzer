import type { CommandRunner } from '@dsa/core';

// Fixed macOS actions only. rrst asks loginwindow for the native confirmation
// dialog. Never use the immediate restart event or empty the Trash.
export async function openAftercare(action: 'trash' | 'restart', runner: CommandRunner) {
  const result =
    action === 'trash'
      ? await runner.run(
          '/usr/bin/osascript',
          [
            '-e',
            'tell application "Finder" to open trash',
            '-e',
            'tell application "Finder" to activate',
          ],
          { timeoutMs: 5000 },
        )
      : await runner.run(
          '/usr/bin/osascript',
          ['-e', 'tell application "loginwindow" to «event aevtrrst»'],
          { timeoutMs: 10000 },
        );
  return result.exitCode === 0;
}
