import fs from 'node:fs/promises';
import net from 'node:net';
import { createInterface } from 'node:readline/promises';
import { Command, CommanderError, InvalidArgumentError } from 'commander';
import { App, AppError } from '@dsa/app';
import {
  CATEGORIES,
  EXIT_CODES,
  NEVER_AUTO_SELECT_CATEGORIES,
  redactPath,
  type Candidate,
  type Category,
  type CleanupMode,
  type ScanEvent,
  type ScanResult,
} from '@dsa/contracts';
import {
  createPlatformAdapter,
  PLATFORM_NAMES,
  formatBytes,
  redactHome,
  type CommandRunner,
  type PlatformAdapter,
} from '@dsa/core';
import {
  createStyle,
  formatSignedBytes,
  pad,
  renderPlan,
  renderReport,
  renderScanSummary,
  riskLabel,
  sizeOf,
  type Display,
} from './format.ts';
import { parseSelection } from './select.ts';

export interface CliIO {
  stdout: NodeJS.WritableStream & { isTTY?: boolean };
  stderr: NodeJS.WritableStream & { isTTY?: boolean };
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  env: NodeJS.ProcessEnv;
  /** Installs a SIGINT handler; returns a disposer. */
  onInterrupt?: (handler: () => void) => () => void;
}

export interface DashboardLauncher {
  (
    app: App,
    opts: {
      port: number;
      open: boolean;
      io: CliIO;
      signal: AbortSignal;
      /** Recording preset: dark theme and privacy masking for this session only. */
      presentation?: boolean;
    },
  ): Promise<number>;
}

export interface CliDeps {
  version: string;
  platform?: PlatformAdapter;
  runner?: CommandRunner;
  launchDashboard?: DashboardLauncher;
  /** Overrides process.platform detection (tests). */
  hostPlatform?: NodeJS.Platform;
  isRoot?: boolean;
}

class ExitError extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`);
  }
}

const collect = (v: string, prev: string[] = []) => [...prev, v];

export async function runCli(argv: string[], io: CliIO, deps: CliDeps): Promise<number> {
  const out = (s: string) => io.stdout.write(s + '\n');
  const err = (s: string) => io.stderr.write(s + '\n');
  const colorOk = !io.env.NO_COLOR && Boolean(io.stderr.isTTY) && io.env.TERM !== 'dumb';
  const style = createStyle(colorOk);
  const interactive = Boolean(io.stdin.isTTY && io.stdout.isTTY) && !io.env.CI;

  const hostPlatform = deps.hostPlatform ?? process.platform;
  if (!['darwin', 'linux', 'win32'].includes(hostPlatform)) {
    err(
      `Developer Storage Analyzer supports macOS (Linux and Windows experimental). ${hostPlatform} is not supported.`,
    );
    return EXIT_CODES.unsupportedPlatform;
  }

  let app: App | null = null;
  const getApp = () =>
    (app ??= new App({
      toolVersion: deps.version,
      platform: deps.platform ?? createPlatformAdapter(),
      runner: deps.runner,
    }));
  const experimentalBanner = () => {
    const p = getApp().platform;
    if (p.isolatedHome) err('Isolated home: results describe an alternate folder.');
    if (p.supportLevel === 'experimental')
      err(
        style.yellow(
          p.cleanupSupported
            ? `Note: ${p.platform} support is experimental and unverified; macOS-specific scanners are skipped.`
            : `Note: ${PLATFORM_NAMES[p.platform]} support is experimental and read-only: scans and reports work, cleanup is turned off, and macOS-specific scanners are skipped.`,
        ),
      );
  };

  const program = new Command();
  program
    .name('developer-storage-analyzer')
    .description(
      'Understand and safely reclaim developer disk space on macOS. Scans are read-only; nothing is deleted without an approved plan.',
    )
    .version(deps.version, '-v, --version')
    .exitOverride()
    .configureOutput({ writeOut: (s) => io.stdout.write(s), writeErr: (s) => io.stderr.write(s) })
    .showHelpAfterError();

  const addScanOptions = (cmd: Command) =>
    cmd
      .option(
        '-p, --path <dir>',
        'scan root (repeatable; default: settings or common project folders)',
        collect,
      )
      .option(
        '-c, --category <name>',
        `limit to a category (repeatable): ${CATEGORIES.join(', ')}`,
        (v: string, prev: string[] = []) => {
          if (!(CATEGORIES as readonly string[]).includes(v))
            throw new InvalidArgumentError(
              `Unknown category "${v}". Choose from: ${CATEGORIES.join(', ')}`,
            );
          return [...prev, v];
        },
      )
      .option('--scanner <id>', 'limit to a scanner id (repeatable)', collect)
      .option(
        '--mode <mode>',
        'developer (quick: projects, caches, tools), media (personal media and large files in your media locations), full (deep user storage: developer + media + every accessible file in your home folder) or disk (full disk analysis: also accessible storage outside your home folder)',
        (v: string) => {
          if (!['developer', 'media', 'full', 'disk'].includes(v))
            throw new InvalidArgumentError('Choose developer, media, full or disk');
          return v;
        },
      )
      .option('--redact', 'replace your home directory with ~ in output')
      .option('--no-progress', 'do not show progress on stderr');

  // ---------------------------------------------------------------- scan
  addScanOptions(
    program.command('scan').description('Scan for reclaimable developer storage (read-only)'),
  )
    .option('--json', 'print the full result as JSON on stdout (progress goes to stderr)')
    .option('--verbose', 'list every item with path, reason and regeneration, plus warnings')
    .action(async (opts) => {
      experimentalBanner();
      const result = await doScan(opts);
      const d: Display = {
        home: getApp().platform.homeDir,
        redact: Boolean(opts.redact),
        style: opts.json ? createStyle(false) : style,
      };
      if (opts.json)
        out(JSON.stringify(opts.redact ? redactResult(result, d.home) : result, null, 2));
      else out(renderScanSummary(result, d, Boolean(opts.verbose)));
      throw new ExitError(
        result.status === 'cancelled'
          ? EXIT_CODES.cancelled
          : result.status === 'failed'
            ? EXIT_CODES.error
            : result.partial
              ? EXIT_CODES.partial
              : EXIT_CODES.ok,
      );
    });

  // ---------------------------------------------------------------- clean
  addScanOptions(
    program.command('clean').description('Scan, select items and run an approved cleanup plan'),
  )
    .option('--dry-run', 'validate and show what would happen without changing anything')
    .option('--permanent', 'delete permanently instead of moving to Trash (requires confirmation)')
    .option(
      '--select <id>',
      'candidate id to select (repeatable; ids are shown by `scan --json`)',
      collect,
    )
    .option('--include-medium', 'also preselect medium-risk developer items')
    .option(
      '--include-personal',
      'offer personal files (opt-in scanners) for individual selection; never preselected, Trash only',
    )
    .option(
      '-y, --yes',
      'non-interactive: approve the plan without prompting (high risk and permanent still need their own flags)',
    )
    .option('--acknowledge-high-risk', 'non-interactive acknowledgement for high-risk items')
    .option('--acknowledge-permanent', 'non-interactive acknowledgement for permanent deletion')
    .option('--json', 'print the plan and report as JSON')
    .action(async (opts) => {
      experimentalBanner();
      if (!getApp().platform.cleanupSupported) {
        err(
          `Cleanup is not available on ${PLATFORM_NAMES[getApp().platform.platform]} in this version. Use \`scan\`, \`report\` or the dashboard to review what takes space.`,
        );
        throw new ExitError(EXIT_CODES.unsupportedPlatform);
      }
      if ((deps.isRoot ?? process.getuid?.() === 0) && !opts.dryRun) {
        err('Refusing to clean as root. Run as your normal user; this tool never needs sudo.');
        throw new ExitError(EXIT_CODES.refused);
      }
      const d: Display = { home: getApp().platform.homeDir, redact: Boolean(opts.redact), style };
      const result = await doScan(opts);
      if (result.status === 'cancelled') throw new ExitError(EXIT_CODES.cancelled);
      // Personal files are a separate, explicit flow: never offered unless asked for.
      const eligible = result.candidates.filter(
        (c) => c.eligible && (!c.personalData || opts.includePersonal),
      );
      if (eligible.length === 0) {
        err('Nothing eligible for cleanup was found.');
        throw new ExitError(EXIT_CODES.ok);
      }
      let selected: Candidate[];
      if (opts.select?.length) {
        selected = eligible.filter((c) => opts.select.includes(c.id));
        const missing = (opts.select as string[]).filter(
          (id) => !selected.some((c) => c.id === id),
        );
        if (missing.length)
          err(style.yellow(`Ignored ids not eligible in this scan: ${missing.join(', ')}`));
      } else {
        selected = eligible.filter(
          (c) =>
            c.selectedByDefault ||
            (opts.includeMedium &&
              c.risk === 'medium' &&
              !c.personalData &&
              !NEVER_AUTO_SELECT_CATEGORIES.includes(c.category)),
        );
      }
      if (interactive && !opts.yes) selected = await interactiveSelect(eligible, selected, d);
      if (selected.length === 0) {
        err('No items selected; nothing to do.');
        throw new ExitError(EXIT_CODES.ok);
      }
      const mode: CleanupMode = opts.permanent ? 'permanent' : 'trash';
      const plan = await getApp().createPlan({
        scanId: result.scanId,
        candidateIds: selected.map((c) => c.id),
        mode,
      });
      if (!opts.json) err(renderPlan(plan, d));
      if (plan.actions.length === 0) {
        err('No actions could be planned.');
        throw new ExitError(EXIT_CODES.refused);
      }
      let ackHigh = Boolean(opts.acknowledgeHighRisk);
      let ackPermanent = Boolean(opts.acknowledgePermanent);
      if (!opts.dryRun) {
        if (interactive && !opts.yes) {
          if (plan.requiresHighRiskAcknowledgement)
            ackHigh = await confirmPhrase(
              'This plan includes HIGH-risk items. Type "high-risk" to acknowledge',
              'high-risk',
            );
          if (ackHigh || !plan.requiresHighRiskAcknowledgement) {
            if (plan.requiresPermanentAcknowledgement)
              ackPermanent = await confirmPhrase(
                'Items will be PERMANENTLY deleted and cannot be restored. Type "delete" to continue',
                'delete',
              );
            const go = await confirmPhrase(
              `Proceed with ${plan.actions.length} action(s)? Type "yes"`,
              'yes',
            );
            if (!go) {
              err('Cancelled. Nothing was changed.');
              throw new ExitError(EXIT_CODES.cancelled);
            }
          }
        } else if (!opts.yes) {
          err(
            'Refusing to change anything without confirmation in a non-interactive session. Re-run with --dry-run to preview or --yes to approve.',
          );
          throw new ExitError(EXIT_CODES.refused);
        }
        if (plan.requiresHighRiskAcknowledgement && !ackHigh) {
          err(
            'High-risk items need explicit acknowledgement (--acknowledge-high-risk). Nothing was changed.',
          );
          throw new ExitError(EXIT_CODES.refused);
        }
        if (plan.requiresPermanentAcknowledgement && !ackPermanent) {
          err(
            'Permanent deletion needs explicit acknowledgement (--acknowledge-permanent). Nothing was changed.',
          );
          throw new ExitError(EXIT_CODES.refused);
        }
      }
      const ac = new AbortController();
      const dispose = io.onInterrupt?.(() => {
        err(style.yellow('Stopping after the current action…'));
        ac.abort();
      });
      try {
        const report = await getApp().executePlan(
          {
            planId: plan.planId,
            planHash: plan.hash,
            dryRun: Boolean(opts.dryRun),
            acknowledgeHighRisk: ackHigh,
            acknowledgePermanent: ackPermanent,
          },
          {
            signal: ac.signal,
            onEvent: (e) =>
              e.type === 'action-started' && !opts.json && err(style.dim(`  … ${e.displayName}`)),
          },
        );
        if (opts.json) out(JSON.stringify({ plan, report }, null, 2));
        else out(renderReport(report, d));
        throw new ExitError(
          report.status === 'completed' || report.status === 'dry-run'
            ? EXIT_CODES.ok
            : report.status === 'cancelled'
              ? EXIT_CODES.cancelled
              : EXIT_CODES.partial,
        );
      } finally {
        dispose?.();
      }
    });

  // ---------------------------------------------------------------- report
  program
    .command('report')
    .description('Show the most recent scan and cleanup history (no new scan)')
    .option('--json', 'print as JSON')
    .option('--redact', 'replace your home directory with ~')
    .option('--verbose', 'list every item')
    .action(async (opts) => {
      const a = getApp();
      const last = await a.getLastScan();
      const history = await a.getHistory();
      const d: Display = {
        home: a.platform.homeDir,
        redact: Boolean(opts.redact),
        style: opts.json ? createStyle(false) : style,
      };
      if (opts.json) {
        out(
          JSON.stringify(
            {
              lastScan: last && opts.redact ? redactResult(last, d.home) : last,
              history: opts.redact ? redactJson(history, d.home) : history,
            },
            null,
            2,
          ),
        );
        throw new ExitError(EXIT_CODES.ok);
      }
      if (!last) {
        out('No scan recorded yet. Run `developer-storage-analyzer scan`.');
        throw new ExitError(EXIT_CODES.ok);
      }
      out(renderScanSummary(last, d, Boolean(opts.verbose)));
      if (history.cleanups.length) {
        out('');
        out(style.bold('Recent cleanups'));
        for (const c of history.cleanups.slice(-10).reverse()) {
          out(
            `  ${c.startedAt.slice(0, 16).replace('T', ' ')}  ${pad(c.dryRun ? 'dry-run' : c.status, 10)} ${c.succeeded}/${c.actionCount} ok · to Trash ${formatBytes(c.breakdown.movedToTrashBytes)} (not freed) · freed est. ${formatBytes(c.breakdown.deletedBytes + c.breakdown.toolCleanedBytes)} · measured ${formatSignedBytes(c.measuredRecoveredBytes)}`,
          );
        }
      }
      throw new ExitError(EXIT_CODES.ok);
    });

  // ---------------------------------------------------------------- doctor
  program
    .command('doctor')
    .description(
      'Check the environment: platform, Node.js, data folder, Trash access, tools and port',
    )
    .option('--json', 'print as JSON')
    .action(async (opts) => {
      const a = getApp();
      const checks: Array<{ name: string; status: 'ok' | 'warn' | 'fail'; detail: string }> = [];
      const node = process.versions.node.split('.').map(Number);
      checks.push({
        name: 'Node.js',
        status: node[0]! > 22 || (node[0] === 22 && node[1]! >= 12) ? 'ok' : 'fail',
        detail: `v${process.versions.node} (requires >=22.12)`,
      });
      checks.push({
        name: 'Platform',
        status: a.platform.supportLevel === 'supported' ? 'ok' : 'warn',
        detail: `${a.platform.platform}/${process.arch} — ${a.platform.supportLevel}`,
      });
      try {
        await a.ensureDataDir();
        const probe = `${a.platform.dataDir}/.doctor-${process.pid}`;
        await fs.writeFile(probe, 'ok', { mode: 0o600 });
        await fs.rm(probe);
        checks.push({
          name: 'Data folder',
          status: 'ok',
          detail: redactHome(a.platform.dataDir, a.platform.homeDir),
        });
      } catch (e) {
        checks.push({
          name: 'Data folder',
          status: 'fail',
          detail: `not writable: ${(e as Error).message}`,
        });
      }
      if (a.platform.trashDir) {
        try {
          await fs.readdir(a.platform.trashDir);
          checks.push({ name: 'Trash access', status: 'ok', detail: 'readable' });
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code;
          checks.push({
            name: 'Trash access',
            status: 'warn',
            detail:
              code === 'ENOENT'
                ? 'Trash folder does not exist yet'
                : `not accessible (${code}); grant Full Disk Access to your terminal to use Move to Trash`,
          });
        }
      }
      for (const tool of ['docker', 'npm', 'pnpm', 'yarn', 'brew', 'xcrun', 'go', 'uv', 'ollama']) {
        const p = await a.runner.which(tool);
        checks.push({
          name: `Tool: ${tool}`,
          status: 'ok',
          detail: p ? 'found' : 'not found (related scanner will be skipped)',
        });
      }
      const settings = await a.getSettings();
      const free = await portFree(settings.port);
      checks.push({
        name: 'Dashboard port',
        status: free ? 'ok' : 'warn',
        detail: `${settings.port} ${free ? 'available' : 'in use (a free port will be chosen)'}`,
      });
      for (const n of a.notices) checks.push({ name: 'Notice', status: 'warn', detail: n });
      if (opts.json) out(JSON.stringify({ version: deps.version, checks }, null, 2));
      else
        for (const c of checks)
          out(
            `${c.status === 'ok' ? style.green('✓') : c.status === 'warn' ? style.yellow('!') : style.red('✗')} ${pad(c.name, 18)} ${c.detail}`,
          );
      throw new ExitError(
        checks.some((c) => c.status === 'fail') ? EXIT_CODES.error : EXIT_CODES.ok,
      );
    });

  // ---------------------------------------------------------------- dashboard
  program
    .command('dashboard', { isDefault: false })
    .description('Start the local dashboard (127.0.0.1 only) and open it in your browser')
    .option('--port <port>', 'port to listen on (default from settings, 4874)', (v) => {
      const n = Number(v);
      if (!Number.isInteger(n) || (n !== 0 && (n < 1024 || n > 65535)))
        throw new InvalidArgumentError(
          'Port must be 0 (any free port) or an integer between 1024 and 65535',
        );
      return n;
    })
    .option('--no-open', 'do not open a browser')
    .option(
      '--presentation',
      'recording preset for this session only: dark theme and privacy masking (settings unchanged)',
    )
    .action(async (opts) => {
      experimentalBanner();
      const a = getApp();
      if (!deps.launchDashboard) {
        err('The dashboard is not available in this build.');
        throw new ExitError(EXIT_CODES.error);
      }
      const settings = await a.getSettings();
      const ac = new AbortController();
      const dispose = io.onInterrupt?.(() => ac.abort());
      try {
        const code = await deps.launchDashboard(a, {
          port: opts.port ?? settings.port,
          open: opts.open !== false && settings.autoOpenBrowser && interactive,
          io,
          signal: ac.signal,
          presentation: Boolean(opts.presentation) || process.env.DSA_PRESENTATION === '1',
        });
        throw new ExitError(code);
      } finally {
        dispose?.();
      }
    });

  // ---------------------------------------------------------------- helpers
  async function doScan(opts: {
    path?: string[];
    category?: Category[];
    scanner?: string[];
    mode?: 'developer' | 'media' | 'full' | 'disk';
    progress?: boolean;
    json?: boolean;
  }): Promise<ScanResult> {
    const a = getApp();
    const showProgress = opts.progress !== false && Boolean(io.stderr.isTTY);
    const ac = new AbortController();
    let interrupted = 0;
    const dispose = io.onInterrupt?.(() => {
      interrupted++;
      if (interrupted === 1) {
        err(style.yellow('\nCancelling scan… (press Ctrl-C again to force quit)'));
        ac.abort();
      } else throw new ExitError(EXIT_CODES.cancelled);
    });
    let last = '';
    const onEvent = (e: ScanEvent) => {
      if (!showProgress) return;
      if (e.type === 'progress') {
        const line = `  scanning… ${(e.elapsedMs / 1000).toFixed(1)}s · ${e.directoriesVisited} folders · ${e.candidatesFound} items${e.currentScanner ? ` · ${e.currentScanner}` : ''}`;
        if (line !== last) io.stderr.write(`\r\u001b[K${line.slice(0, 120)}`);
        last = line;
      }
    };
    try {
      const { done } = await a.startScan(
        {
          roots: opts.path,
          categories: opts.category,
          scanners: opts.scanner,
          mode: opts.mode,
        },
        { signal: ac.signal, onEvent },
      );
      const result = await done;
      if (showProgress) io.stderr.write('\r\u001b[K');
      return result;
    } finally {
      dispose?.();
    }
  }

  // One line reader for the whole session (multiple readline interfaces would race for buffered input).
  let lineIter: AsyncIterator<string> | null = null;
  const session: { rl: ReturnType<typeof createInterface> | null } = { rl: null };
  async function ask(question: string): Promise<string> {
    if (!lineIter) {
      session.rl = createInterface({ input: io.stdin, terminal: false });
      lineIter = session.rl[Symbol.asyncIterator]();
    }
    io.stderr.write(question);
    const next = await lineIter.next();
    return next.done ? '' : next.value;
  }

  async function confirmPhrase(question: string, phrase: string): Promise<boolean> {
    const answer = await ask(`${question}: `);
    return answer.trim().toLowerCase() === phrase;
  }

  async function interactiveSelect(
    eligible: Candidate[],
    preselected: Candidate[],
    d: Display,
  ): Promise<Candidate[]> {
    const chosen = new Set(preselected.map((c) => c.id));
    {
      for (;;) {
        err('');
        err(
          style.bold('Select items to clean') +
            style.dim(
              '  (numbers/ranges toggle, "a" all low-risk, "n" none, "d N" details, Enter to continue, "q" quit)',
            ),
        );
        eligible.forEach((c, i) => {
          err(
            `  ${chosen.has(c.id) ? style.green('[x]') : '[ ]'} ${pad(String(i + 1), 3, true)}  ${pad(sizeOf(c), 10, true)}  ${pad(riskLabel(c.risk, style), 9)}  ${c.displayName}`,
          );
        });
        const total = eligible
          .filter((c) => chosen.has(c.id))
          .reduce((a, c) => a + (c.sizes.reclaimableBytes ?? 0), 0);
        err(style.dim(`  Selected ${chosen.size} item(s), estimated ${formatBytes(total)}`));
        const ans = (await ask('> ')).trim();
        if (ans === '') break;
        if (ans === 'q') return [];
        if (ans === 'a')
          eligible
            .filter(
              (c) =>
                c.risk === 'low' &&
                !c.personalData &&
                !NEVER_AUTO_SELECT_CATEGORIES.includes(c.category),
            )
            .forEach((c) => chosen.add(c.id));
        else if (ans === 'n') chosen.clear();
        else if (/^d\s+\d+$/.test(ans)) {
          const c = eligible[Number(ans.slice(2)) - 1];
          if (c) {
            err(style.bold(c.displayName));
            err(
              `  Path: ${d.redact ? redactPath(c.path ?? '', d.home) : (c.path ?? c.resourceId)}`,
            );
            err(`  Risk: ${c.risk} — ${c.reason}`);
            err(`  Evidence: ${c.evidence.join('; ')}`);
            err(
              `  Cleanup: ${c.cleanup.method}${c.cleanup.native ? ` (${c.cleanup.native.preview})` : ''}`,
            );
            err(`  Regenerate: ${c.regeneration}`);
            for (const n of c.safetyNotes) err(style.yellow(`  ! ${n}`));
          }
        } else {
          const idx = parseSelection(ans, eligible.length);
          if (!idx) err(style.yellow('Could not parse selection.'));
          else {
            // Personal files can only be chosen one at a time, never through a range.
            const skipped = idx.length > 1 ? idx.filter((i) => eligible[i]!.personalData) : [];
            for (const i of idx) {
              if (skipped.includes(i)) continue;
              const cid = eligible[i]!.id;
              if (chosen.has(cid)) chosen.delete(cid);
              else chosen.add(cid);
            }
            if (skipped.length)
              err(
                style.yellow(
                  `Personal files are selected one at a time; skipped ${skipped.map((i) => i + 1).join(', ')}.`,
                ),
              );
          }
        }
      }
    }
    return eligible.filter((c) => chosen.has(c.id));
  }

  // Default action: dashboard when interactive, otherwise help.
  const args = argv.slice(2);
  const effective =
    args.length === 0 ? (interactive && deps.launchDashboard ? ['dashboard'] : ['--help']) : args;

  try {
    await program.parseAsync([argv[0] ?? 'node', argv[1] ?? 'dsa', ...effective]);
    return EXIT_CODES.ok;
  } catch (e) {
    if (e instanceof ExitError) return e.code;
    if (e instanceof CommanderError) {
      if (
        e.code === 'commander.helpDisplayed' ||
        e.code === 'commander.version' ||
        e.code === 'commander.help'
      )
        return EXIT_CODES.ok;
      return EXIT_CODES.usage;
    }
    if (e instanceof AppError) {
      err(style.red(`Error: ${e.message}`));
      return e.code === 'invalid-path' || e.code === 'unknown-scanner'
        ? EXIT_CODES.usage
        : EXIT_CODES.error;
    }
    err(style.red(`Unexpected error: ${(e as Error).message}`));
    if (io.env.DSA_DEBUG) err(String((e as Error).stack));
    return EXIT_CODES.error;
  } finally {
    session.rl?.close();
  }
}

/**
 * Masks personal information in every string of a JSON-serialisable value: the home
 * directory becomes `~`, other user folders `/Users/<user>`, e-mail addresses `<email>`.
 */
function redactJson<T>(value: T, home: string): T {
  return JSON.parse(JSON.stringify(value), (_k, v) =>
    typeof v === 'string' ? redactPath(v, home) : v,
  ) as T;
}
const redactResult = (r: ScanResult, home: string): ScanResult => redactJson(r, home);

export function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(true)));
  });
}
