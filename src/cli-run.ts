import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { describeAgentProfile, KNOWN_PROFILES, resolveAgentProfile } from './agents.js';
import { PocketAgentError } from './errors.js';
import { isDirectory } from './fsutil.js';
import { isValidSessionId } from './manager.js';
import { isWildcardHost, listNetworkAddresses } from './network.js';
import { indentLines, renderQr } from './qr.js';
import { startServer } from './server.js';
import { expandHome, findStateDir, readServerState, serverStatePath, type ServerState } from './state.js';
import { NAME, TAGLINE, VERSION } from './version.js';

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

const defaultIo: CliIo = {
  out: (line) => {
    process.stdout.write(`${line}\n`);
  },
  err: (line) => {
    process.stderr.write(`${line}\n`);
  },
};

class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

interface FlagSpec {
  booleans: string[];
  values: string[];
  aliases?: Record<string, string>;
}

interface ParsedArgs {
  flags: Record<string, string | boolean>;
  positionals: string[];
}

function parseArgs(argv: string[], spec: FlagSpec): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  let i = 0;
  let endFlags = false;

  while (i < argv.length) {
    const arg = argv[i] ?? '';
    if (!endFlags && arg === '--') {
      endFlags = true;
      i += 1;
      continue;
    }
    if (!endFlags && (arg.startsWith('--') || (arg.startsWith('-') && arg.length === 2 && arg !== '-'))) {
      let rawName = arg;
      let inlineValue: string | undefined;
      const eq = arg.indexOf('=');
      if (arg.startsWith('--') && eq !== -1) {
        rawName = arg.slice(0, eq);
        inlineValue = arg.slice(eq + 1);
      }
      let key = rawName.replace(/^--?/, '');
      if (spec.aliases && spec.aliases[key]) key = spec.aliases[key] as string;

      if (spec.booleans.includes(key)) {
        if (inlineValue !== undefined) throw new CliUsageError(`Flag --${key} does not take a value.`);
        flags[key] = true;
        i += 1;
        continue;
      }
      if (spec.values.includes(key)) {
        let value: string;
        if (inlineValue !== undefined) {
          value = inlineValue;
          i += 1;
        } else {
          const next = argv[i + 1];
          if (next === undefined) throw new CliUsageError(`Flag --${key} requires a value.`);
          value = next;
          i += 2;
        }
        flags[key] = value;
        continue;
      }
      throw new CliUsageError(`Unknown flag: ${rawName}`);
    }
    positionals.push(arg);
    i += 1;
  }
  return { flags, positionals };
}

function stringFlag(parsed: ParsedArgs, key: string): string | undefined {
  const value = parsed.flags[key];
  return typeof value === 'string' ? value : undefined;
}

function intFlag(parsed: ParsedArgs, key: string, fallback: number, min: number, max: number): number {
  const raw = parsed.flags[key];
  if (raw === undefined) return fallback;
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!/^-?\d+$/.test(text)) throw new CliUsageError(`--${key} must be an integer.`);
  const value = Number.parseInt(text, 10);
  if (value < min || value > max) throw new CliUsageError(`--${key} must be between ${min} and ${max}.`);
  return value;
}

function helpText(): string {
  return [
    `${NAME} ${VERSION} — ${TAGLINE}`,
    '',
    'USAGE',
    '  pocketagent <command> [options]',
    '',
    'COMMANDS',
    '  serve      Start the server and print a QR code to pair your phone',
    '  pair       Print QR + URL + token for a running server (reads .pocketagent/server.json)',
    '  sessions   List recorded sessions [--json]',
    '  doctor     Check Node, git, agent CLIs, network and state directory health',
    '',
    'SERVE OPTIONS',
    '  --port <n>          Port to listen on (default 8787, 0 = random free port)',
    '  --agent <spec>      Default agent: sim | claude | codex | opencode | gemini | "cmd --args"',
    '  --cwd <dir>         Default working directory for sessions (default: current directory)',
    '  --host              Bind 0.0.0.0 (LAN / Tailscale). Default binding is 127.0.0.1 only',
    '  --bind <addr>       Bind a specific address (e.g. 127.0.0.1, 0.0.0.0, 100.x.y.z)',
    '  --public-url <url>  URL to put in the QR when behind Tailscale Serve / a reverse proxy',
    '  --strip-ansi        Store/emit ANSI-stripped plain text instead of colored HTML spans',
    '  --state-dir <dir>   State directory (default: ./.pocketagent)',
    '  --sim-delay <ms>    Delay between sim agent lines (default 70)',
    '  --idle-ms <ms>      Interactive custom agents: quiet time before a prompt counts as done',
    '  --max-buffer <n>    Output ring buffer size in lines per session (default 2000)',
    '  --no-qr             Do not print the QR code',
    '  --token <t>         Fixed access token (prefer POCKETAGENT_TOKEN env; flags show up in shell history)',
    '',
    'EXAMPLES',
    '  pocketagent serve --agent sim',
    '  pocketagent serve --host --agent claude --cwd ~/my-app',
    '  pocketagent serve --public-url https://mybox.tailnet.ts.net --agent codex',
    '  pocketagent serve --agent "node examples/line-bot.mjs"',
    '  pocketagent pair',
    '  pocketagent sessions --json',
    '',
    'ENVIRONMENT',
    '  POCKETAGENT_TOKEN   Fixed API token instead of a random one per run',
    '',
    'Docs: README.md · Security: token auth, localhost by default, opt-in --host, per-IP rate limit.',
  ].join('\n');
}

function fmtDateTime(ts: unknown): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '-';
  const d = new Date(ts);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

function resolveStateDirOption(flag: string | undefined): string {
  if (flag && flag.trim() !== '') return path.resolve(expandHome(flag.trim()));
  return findStateDir(process.cwd());
}

function waitForShutdown(): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      process.off('SIGINT', done);
      process.off('SIGTERM', done);
      if (process.platform === 'win32') process.off('SIGBREAK', done);
      resolve();
    };
    process.once('SIGINT', done);
    process.once('SIGTERM', done);
    if (process.platform === 'win32') process.once('SIGBREAK', done);
  });
}

// ---------------------------------------------------------------------------
// serve
// ---------------------------------------------------------------------------

async function cmdServe(argv: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs(argv, {
    booleans: ['host', 'strip-ansi', 'no-qr', 'help'],
    values: ['port', 'agent', 'cwd', 'bind', 'state-dir', 'public-url', 'idle-ms', 'sim-delay', 'max-buffer', 'token'],
    aliases: { h: 'help' },
  });
  if (parsed.flags.help) {
    io.out(helpText());
    return 0;
  }
  if (parsed.positionals.length > 0) throw new CliUsageError(`Unexpected argument: ${parsed.positionals[0]}`);

  const port = intFlag(parsed, 'port', 8787, 0, 65535);
  const agent = stringFlag(parsed, 'agent')?.trim() || 'sim';
  const cwdRaw = stringFlag(parsed, 'cwd');
  const cwd = path.resolve(expandHome(cwdRaw && cwdRaw.trim() !== '' ? cwdRaw.trim() : process.cwd()));
  if (!isDirectory(cwd)) throw new PocketAgentError(`Working directory does not exist: ${cwd}`, 400, 'invalid_cwd');

  const bindFlag = stringFlag(parsed, 'bind');
  const bindHost = parsed.flags.host ? '0.0.0.0' : bindFlag && bindFlag.trim() !== '' ? bindFlag.trim() : '127.0.0.1';
  const stateDirRaw = stringFlag(parsed, 'state-dir');
  const stateDir = path.resolve(expandHome(stateDirRaw && stateDirRaw.trim() !== '' ? stateDirRaw.trim() : path.join(process.cwd(), '.pocketagent')));
  const publicUrl = stringFlag(parsed, 'public-url');
  const maxBufferLines = intFlag(parsed, 'max-buffer', 2000, 1, 100_000);
  const simDelayMs = intFlag(parsed, 'sim-delay', 70, 0, 10_000);
  const interactiveIdleMs = intFlag(parsed, 'idle-ms', 4000, 10, 600_000);
  const stripAnsi = parsed.flags['strip-ansi'] === true;
  const noQr = parsed.flags['no-qr'] === true;
  const token = stringFlag(parsed, 'token');

  const profile = resolveAgentProfile(agent, 'sim');

  let handle: Awaited<ReturnType<typeof startServer>>;
  try {
    handle = await startServer({
      port,
      host: bindHost,
      agent,
      cwd,
      stateDir,
      token,
      publicUrl,
      stripAnsi,
      maxBufferLines,
      simDelayMs,
      interactiveIdleMs,
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') {
      throw new PocketAgentError(`Port ${port} is already in use. Try --port ${port === 0 ? 8787 : port + 1}, or run "pocketagent pair" if pocketagent is already running.`);
    }
    if (code === 'EACCES') {
      throw new PocketAgentError(`Permission denied binding ${bindHost}:${port}. Try a port above 1024.`);
    }
    throw err;
  }

  const agentLine =
    profile.mode === 'sim'
      ? 'sim (built-in demo — no API key needed)'
      : profile.kind === 'custom'
        ? `${profile.label} (custom: ${profile.spec})`
        : `${profile.label} (${describeAgentProfile(agent)})`;

  io.out('');
  io.out(`  ${NAME} ${VERSION} — ${TAGLINE}`);
  io.out('');
  io.out(`  Agent     ${agentLine}`);
  io.out(`  Workdir   ${handle.manager.defaultCwd}`);
  io.out(`  State     ${handle.stateDir}`);
  io.out(`  Bound     ${bindHost}:${handle.port}${parsed.flags.host ? '  (all interfaces · LAN)' : ''}`);
  io.out('');
  if (handle.access.phoneReachable) {
    io.out('  Scan to pair your phone:');
  } else {
    io.out('  Local URL (this PC only):');
  }
  if (!noQr) {
    io.out(indentLines(renderQr(handle.url, true), '    '));
    io.out('');
  }
  io.out(`  URL       ${handle.url}`);
  if (handle.access.note) io.out(`  Local     ${handle.localUrl}`);
  io.out(`  Token     ${handle.token}`);
  if (handle.urls.length > 1) {
    io.out(`  Also      ${handle.urls.slice(1).join('\n            ')}`);
  }
  if (handle.access.note) {
    io.out('');
    io.out(`  ! ${handle.access.note}`);
  }
  io.out('');
  io.out('  Security: the token grants full control of your agents — keep the QR private.');
  if (isWildcardHost(bindHost)) {
    io.out('            Bound to all interfaces: anyone on this network with the token can send prompts.');
    io.out('            Prefer Tailscale on Wi-Fi you do not trust.');
  }
  io.out('  Press Ctrl+C to stop. Pair another device with `pocketagent pair`.');
  io.out('');

  await waitForShutdown();
  io.out('');
  io.out('  Shutting down…');
  await handle.close();
  io.out('  Bye.');
  return 0;
}

// ---------------------------------------------------------------------------
// pair
// ---------------------------------------------------------------------------

async function checkHealth(state: ServerState): Promise<boolean> {
  const base = state.localUrl || `http://127.0.0.1:${state.port}`;
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}/api/health`, {
      signal: AbortSignal.timeout(1500),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; name?: string };
    return data.ok === true && data.name === NAME;
  } catch {
    return false;
  }
}

async function cmdPair(argv: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs(argv, {
    booleans: ['json', 'no-qr', 'help'],
    values: ['state-dir'],
    aliases: { h: 'help' },
  });
  if (parsed.flags.help) {
    io.out(helpText());
    return 0;
  }
  if (parsed.positionals.length > 0) throw new CliUsageError(`Unexpected argument: ${parsed.positionals[0]}`);
  const json = parsed.flags.json === true;
  const noQr = parsed.flags['no-qr'] === true;
  const stateDir = resolveStateDirOption(stringFlag(parsed, 'state-dir'));
  const state = readServerState(stateDir);

  if (!state) {
    if (json) {
      io.out(JSON.stringify({ running: false, error: 'no_state_file', stateDir: path.resolve(stateDir) }, null, 2));
    } else {
      io.err(`No pocketagent server state found at ${serverStatePath(stateDir)}.`);
      io.err('Start one first: pocketagent serve --agent sim');
    }
    return 1;
  }

  const running = await checkHealth(state);
  const url =
    state.primaryUrl || state.urls?.[0] || `http://localhost:${state.port}/?token=${encodeURIComponent(state.token)}`;
  const urls = state.urls && state.urls.length > 0 ? state.urls : [url];

  if (json) {
    io.out(
      JSON.stringify(
        {
          running,
          url,
          urls,
          token: state.token,
          host: state.host,
          port: state.port,
          pid: state.pid,
          startedAt: state.startedAt,
          agent: state.agent,
          version: state.version,
          localUrl: state.localUrl || `http://127.0.0.1:${state.port}`,
          stateDir: path.resolve(stateDir),
        },
        null,
        2,
      ),
    );
    return running ? 0 : 1;
  }

  if (!running) {
    io.err('warning: a state file was found but the server health check failed — it may have exited (stale state).');
  }
  io.out('');
  io.out(
    running
      ? `  ${NAME} is running (pid ${state.pid}, port ${state.port}${state.agent ? `, agent ${state.agent}` : ''}).`
      : `  Last known ${NAME} instance (pid ${state.pid}, port ${state.port}) is not responding.`,
  );
  io.out('');
  if (!noQr) {
    io.out('  Scan to open on your phone:');
    io.out(indentLines(renderQr(url, true), '    '));
    io.out('');
  }
  io.out(`  URL    ${url}`);
  if (urls.length > 1) io.out(`  Also   ${urls.slice(1).join('\n         ')}`);
  io.out(`  Token  ${state.token}`);
  io.out(`  Local  ${state.localUrl || `http://127.0.0.1:${state.port}`}`);
  io.out('');
  io.out('  Keep this QR and token private: anyone holding them can control your agents.');
  io.out('');
  return running ? 0 : 1;
}

// ---------------------------------------------------------------------------
// sessions
// ---------------------------------------------------------------------------

interface PersistedSessionRow {
  id: string;
  name?: string;
  cwd?: string;
  agent?: string;
  agentLabel?: string;
  status?: string;
  started?: number;
  lastActivity?: number;
  exitCode?: number | null;
  running?: boolean;
  queueLength?: number;
  promptCount?: number;
  stripAnsi?: boolean;
  agentSpec?: string;
  version?: number;
}

function readPersistedSessions(stateDir: string): PersistedSessionRow[] {
  const sessionsDir = path.join(path.resolve(stateDir), 'sessions');
  let files: string[];
  try {
    files = fs.readdirSync(sessionsDir);
  } catch {
    return [];
  }
  const rows: PersistedSessionRow[] = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(sessionsDir, file), 'utf8')) as PersistedSessionRow;
      if (raw && isValidSessionId(raw.id) && file === `${raw.id}.json`) rows.push(raw);
    } catch {
      // skip corrupt meta files
    }
  }
  rows.sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0) || (a.started ?? 0) - (b.started ?? 0));
  return rows;
}

function cmdSessions(argv: string[], io: CliIo): number {
  const parsed = parseArgs(argv, {
    booleans: ['json', 'help'],
    values: ['state-dir'],
    aliases: { h: 'help' },
  });
  if (parsed.flags.help) {
    io.out(helpText());
    return 0;
  }
  if (parsed.positionals.length > 0) throw new CliUsageError(`Unexpected argument: ${parsed.positionals[0]}`);
  const json = parsed.flags.json === true;
  const stateDir = resolveStateDirOption(stringFlag(parsed, 'state-dir'));
  const rows = readPersistedSessions(stateDir);

  if (json) {
    io.out(JSON.stringify(rows, null, 2));
    return 0;
  }
  if (rows.length === 0) {
    io.out(`No sessions recorded in ${path.join(path.resolve(stateDir), 'sessions')}.`);
    return 0;
  }
  const header = ['ID', 'STATUS', 'AGENT', 'NAME', 'STARTED', 'LAST ACTIVITY'];
  const widths = [10, 8, 12, 28, 16, 16];
  const fmt = (cols: string[]): string =>
    cols
      .map((col, idx) => (idx === cols.length - 1 ? col : col.padEnd(widths[idx] ?? 12)))
      .join('  ')
      .replace(/\s+$/, '');
  io.out(fmt(header));
  io.out(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of rows) {
    const status = row.status === 'idle' ? 'ready' : (row.status ?? 'unknown');
    io.out(
      fmt([
        truncate(row.id, widths[0] ?? 10),
        truncate(status, widths[1] ?? 8),
        truncate(row.agentLabel ?? row.agent ?? '-', widths[2] ?? 12),
        truncate(row.name ?? '-', widths[3] ?? 28),
        fmtDateTime(row.started),
        fmtDateTime(row.lastActivity),
      ]),
    );
  }
  return 0;
}

// ---------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------

interface DoctorCheck {
  name: string;
  ok: boolean;
  required: boolean;
  detail: string;
  hint?: string;
}

export interface DoctorReport {
  name: string;
  version: string;
  ok: boolean;
  node: string;
  platform: string;
  arch: string;
  cwd: string;
  stateDir: string;
  gitRepo: boolean;
  agents: Record<string, string | null>;
  addresses: Array<{ iface: string; address: string; kind: string; url: string }>;
  checks: DoctorCheck[];
  recommendations: string[];
}

/** Finds an executable on PATH without spawning a shell. */
export function findExecutable(name: string): string | null {
  const pathEnv = process.env.PATH ?? process.env.Path ?? '';
  // Windows PATH entries are sometimes wrapped in double quotes (for example
  // C:\Program Files\...). path.join would keep the quote as part of the
  // directory name, so strip one matching pair around each entry.
  const dirs = pathEnv
    .split(path.delimiter)
    .map((entry) => {
      const trimmed = entry.trim();
      return trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1)
        : trimmed;
    })
    .filter(Boolean);
  const exts =
    process.platform === 'win32' ? (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  const candidates: string[] = [];
  for (const dir of dirs) {
    for (const ext of exts) candidates.push(path.join(dir, name + ext));
  }
  for (const candidate of candidates) {
    try {
      if (!fs.statSync(candidate).isFile()) continue;
      if (process.platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // keep looking
    }
  }
  return null;
}

function checkPortFree(port: number, host = '127.0.0.1'): Promise<'free' | 'busy' | 'error'> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (err: NodeJS.ErrnoException) => {
      resolve(err.code === 'EADDRINUSE' ? 'busy' : 'error');
    });
    srv.once('listening', () => {
      srv.close(() => resolve('free'));
    });
    srv.listen(port, host);
  });
}

async function cmdDoctor(argv: string[], io: CliIo): Promise<number> {
  const parsed = parseArgs(argv, {
    booleans: ['json', 'help'],
    values: ['state-dir', 'cwd'],
    aliases: { h: 'help' },
  });
  if (parsed.flags.help) {
    io.out(helpText());
    return 0;
  }
  if (parsed.positionals.length > 0) throw new CliUsageError(`Unexpected argument: ${parsed.positionals[0]}`);
  const json = parsed.flags.json === true;
  const cwdRaw = stringFlag(parsed, 'cwd');
  const cwd = path.resolve(expandHome(cwdRaw && cwdRaw.trim() !== '' ? cwdRaw.trim() : process.cwd()));
  const stateDir = resolveStateDirOption(stringFlag(parsed, 'state-dir'));

  const checks: DoctorCheck[] = [];
  const recommendations: string[] = [];

  // Node version.
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  const nodeOk = nodeMajor >= 20;
  checks.push({
    name: 'node',
    ok: nodeOk,
    required: true,
    detail: `v${process.versions.node} (${process.platform} ${process.arch})`,
    ...(nodeOk ? {} : { hint: 'Upgrade to Node.js 20 or newer.' }),
  });

  // QR encoder dependency.
  let qrOk = false;
  try {
    qrOk = renderQr('pocketagent:doctor', true).length > 0;
  } catch {
    qrOk = false;
  }
  checks.push({
    name: 'qr',
    ok: qrOk,
    required: true,
    detail: qrOk ? 'qrcode-terminal renders UTF-8 QR codes' : 'qrcode-terminal failed to render',
    ...(qrOk ? {} : { hint: 'Run npm install to restore dependencies.' }),
  });

  // State directory writability.
  let stateOk = false;
  let stateDetail = '';
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    const probe = path.join(stateDir, `.doctor-${process.pid}.tmp`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    stateOk = true;
    stateDetail = `${path.resolve(stateDir)} is writable`;
  } catch (err) {
    stateDetail = `cannot write to ${path.resolve(stateDir)}: ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    name: 'state-dir',
    ok: stateOk,
    required: true,
    detail: stateDetail,
    ...(stateOk ? {} : { hint: 'Pass --state-dir <dir> pointing somewhere writable.' }),
  });

  // Git and repository status.
  const gitPath = findExecutable('git');
  let gitRepo = false;
  if (gitPath) {
    const version = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
    const gitVersion = version.status === 0 ? (version.stdout ?? '').trim() : 'git found';
    checks.push({ name: 'git', ok: true, required: false, detail: gitVersion || 'git found' });
    const repo = spawnSync('git', ['-C', cwd, 'rev-parse', '--is-inside-work-tree'], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
    });
    gitRepo = repo.status === 0 && (repo.stdout ?? '').trim() === 'true';
    checks.push({
      name: 'git-repo',
      ok: gitRepo,
      required: false,
      detail: gitRepo
        ? `${cwd} is a git repository — diffs come from git diff`
        : `${cwd} is not a git repository — diffs fall back to the mock diff`,
    });
  } else {
    checks.push({
      name: 'git',
      ok: false,
      required: false,
      detail: 'git not found on PATH',
      hint: 'Install git to enable real diffs; mock diffs still work.',
    });
  }

  // Agent CLIs.
  const agents: Record<string, string | null> = {};
  for (const agent of ['claude', 'codex', 'opencode', 'gemini']) {
    const found = findExecutable(agent);
    agents[agent] = found;
    const profile = KNOWN_PROFILES[agent];
    checks.push({
      name: `agent:${agent}`,
      ok: Boolean(found),
      required: false,
      detail: found ?? 'not found on PATH',
      ...(found ? {} : { hint: profile ? `Install: ${profile.install}` : 'Optional — sim and custom commands work without it.' }),
    });
  }

  // Port 8787 availability.
  const port = 8787;
  const portStatus = await checkPortFree(port);
  if (portStatus === 'free') {
    checks.push({ name: 'port-8787', ok: true, required: false, detail: `port ${port} is free` });
  } else if (portStatus === 'busy') {
    checks.push({
      name: 'port-8787',
      ok: false,
      required: false,
      detail: `port ${port} is already in use — pocketagent may already be running`,
      hint: 'Run `pocketagent pair` to get the existing URL, or serve with --port <other>.',
    });
  } else {
    checks.push({
      name: 'port-8787',
      ok: false,
      required: false,
      detail: `could not probe port ${port}`,
      hint: 'Choose another port with --port.',
    });
  }

  // Network interfaces.
  const addresses = listNetworkAddresses(8787).map((a) => ({
    iface: a.iface,
    address: a.address,
    kind: a.kind,
    url: a.url,
  }));
  const tailscale = addresses.filter((a) => a.kind === 'tailscale');
  const lan = addresses.filter((a) => a.kind === 'lan');

  // Recommendations.
  if (!nodeOk) recommendations.push('Upgrade Node.js to 20 or newer.');
  if (!qrOk) recommendations.push('Run `npm install` to restore qrcode-terminal.');
  const missingAgents = ['claude', 'codex', 'opencode', 'gemini'].filter((a) => !agents[a]);
  if (missingAgents.length === 4) {
    recommendations.push('No agent CLIs found on PATH — try `pocketagent serve --agent sim` for the built-in demo.');
  } else if (missingAgents.length > 0) {
    recommendations.push(`Optional CLIs not installed: ${missingAgents.join(', ')}. Use --agent "<cmd --args>" for anything custom.`);
  }
  if (tailscale.length > 0) {
    recommendations.push(`Tailscale detected (${tailscale.map((a) => a.address).join(', ')}): \`pocketagent serve --host\` puts a Tailscale URL in the QR code.`);
  } else if (lan.length > 0) {
    recommendations.push(`LAN address detected (${lan.map((a) => a.address).join(', ')}): \`pocketagent serve --host\` makes the QR reachable from your phone on the same Wi-Fi.`);
  } else {
    recommendations.push('No LAN/Tailscale IPv4 address found. Use Tailscale Serve with --public-url or another tunnel to reach the server from a phone.');
  }
  if (!gitPath) recommendations.push('Install git to see real diffs from your repository (otherwise pocketagent shows a mock diff).');
  if (!stateOk) recommendations.push('Use --state-dir to choose a writable state directory.');

  const ok = checks.filter((c) => c.required).every((c) => c.ok);
  const report: DoctorReport = {
    name: NAME,
    version: VERSION,
    ok,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    cwd,
    stateDir: path.resolve(stateDir),
    gitRepo,
    agents,
    addresses,
    checks,
    recommendations,
  };

  if (json) {
    io.out(JSON.stringify(report, null, 2));
    return ok ? 0 : 1;
  }

  io.out('');
  io.out(`  ${NAME} doctor — v${VERSION}`);
  io.out(`  node v${process.versions.node} · ${process.platform} ${process.arch} · cwd ${cwd}`);
  io.out(`  state ${path.resolve(stateDir)}`);
  io.out('');
  const labelWidth = 18;
  for (const check of checks) {
    const mark = check.ok ? '✓' : check.required ? '✗' : '!';
    io.out(`  ${mark} ${check.name.padEnd(labelWidth)} ${check.detail}`);
    if (!check.ok && check.hint) io.out(`    ${' '.repeat(labelWidth)} ↳ ${check.hint}`);
  }
  io.out('');
  io.out('  Network');
  if (addresses.length === 0) {
    io.out('    (no non-internal IPv4 interfaces found)');
  } else {
    for (const a of addresses) {
      const kind = a.kind === 'tailscale' ? 'tailscale' : a.kind === 'lan' ? 'lan      ' : 'other    ';
      io.out(`    ${kind} ${a.address.padEnd(15)} ${a.iface}`);
    }
  }
  io.out('');
  io.out('  Recommendations');
  for (const rec of recommendations) io.out(`    • ${rec}`);
  io.out('');
  io.out(`  Result: ${ok ? 'ready' : 'attention needed'}`);
  io.out('');
  return ok ? 0 : 1;
}

// ---------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------

export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number> {
  const first = argv[0];
  if (first === undefined || first === 'help' || first === '--help' || first === '-h') {
    io.out(helpText());
    return 0;
  }
  if (first === '--version' || first === '-v' || first === 'version') {
    io.out(`${NAME} ${VERSION}`);
    return 0;
  }

  const rest = argv.slice(1);
  try {
    switch (first) {
      case 'serve':
        return await cmdServe(rest, io);
      case 'pair':
        return await cmdPair(rest, io);
      case 'sessions':
        return cmdSessions(rest, io);
      case 'doctor':
        return await cmdDoctor(rest, io);
      default:
        io.err(`Unknown command: ${first}`);
        io.err(`Run "pocketagent --help" for usage.`);
        return 2;
    }
  } catch (err) {
    if (err instanceof CliUsageError) {
      io.err(`error: ${err.message}`);
      io.err('Run "pocketagent --help" for usage.');
      return 2;
    }
    if (err instanceof PocketAgentError) {
      io.err(`error: ${err.message}`);
      return 1;
    }
    io.err(`error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}
