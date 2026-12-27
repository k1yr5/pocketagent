import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { buildWindowsCommandLine, resolveAgentProfile, truncateCodeUnits, type AgentProfile } from './agents.js';
import { ansiToHtml, stripAnsi } from './ansi.js';
import { countDiffFiles, getGitDiff, isGitRepo, mockDiffResult } from './diff.js';
import { PocketAgentError, SessionNotFoundError } from './errors.js';
import { safeUnlink, writeFileAtomicSync } from './fsutil.js';
import { buildSimScript, DEFAULT_SIM_DELAY_MS, MOCK_DIFF } from './sim.js';
import { expandHome } from './state.js';
import type {
  AgentKind,
  CreateSessionInput,
  DiffResponse,
  LineStream,
  OutputLine,
  PromptResult,
  SessionDetail,
  SessionEvent,
  SessionListener,
  SessionSnapshot,
  SessionStatus,
  StopResult,
} from './types.js';

export const DEFAULT_MAX_BUFFER_LINES = 2000;
export const DEFAULT_INTERACTIVE_IDLE_MS = 4000;
export const DEFAULT_INTERACTIVE_STARTUP_MS = 15000;
export const MAX_PROMPT_CHARS = 32_000;

export interface SessionManagerOptions {
  /** Directory that stores `sessions/` (default `<cwd>/.pocketagent`). */
  stateDir?: string;
  /** Default working directory for new sessions (default `process.cwd()`). */
  defaultCwd?: string;
  /** Agent used when createSession() gets no agent (default "sim"). */
  defaultAgent?: string;
  /** Strip ANSI from output instead of producing HTML spans (default false). */
  stripAnsi?: boolean;
  /** Ring buffer size per session (default 2000 lines). */
  maxBufferLines?: number;
  /** Delay between sim agent lines in ms (default 70). */
  simDelayMs?: number;
  /** Quiet window after which an interactive agent prompt is considered done. */
  interactiveIdleMs?: number;
  /** How long to wait for the first output of a freshly spawned interactive agent. */
  interactiveStartupMs?: number;
  /** Load persisted sessions from `stateDir/sessions` on construction (default true). */
  loadPersisted?: boolean;
  /**
   * Defer interrupted-session recovery (restart warning append + status write) until
   * `applyStartupRecovery()` is called. The server enables this so a failed bind never
   * mutates persisted state belonging to a live instance.
   */
  deferRecovery?: boolean;
}

interface PromptJob {
  id: string;
  text: string;
  enqueuedAt: number;
}

interface SessionRecord {
  id: string;
  name: string;
  cwd: string;
  agent: AgentKind;
  agentSpec: string;
  agentLabel: string;
  status: SessionStatus;
  started: number;
  lastActivity: number;
  exitCode: number | null;
  stripAnsi: boolean;
  promptCount: number;
  lines: OutputLine[];
  nextSeq: number;
  queue: PromptJob[];
  activeJob: PromptJob | null;
  busy: boolean;
  child: ChildProcess | null;
  profile: AgentProfile;
  /** Generation counter; bumped on stop/delete so stale child events are ignored. */
  epoch: number;
  logPath: string;
  metaPath: string;
  diffPath: string;
  subscribers: Set<SessionListener>;
  persistTimer: NodeJS.Timeout | null;
  idleTimer: NodeJS.Timeout | null;
  jobOutputSeen: boolean;
  deleted: boolean;
  simDiffWritten: boolean;
  splitters: { stdout: LineSplitter; stderr: LineSplitter };
  /** Loaded as interrupted; recovery is applied once the server is ready to own the state dir. */
  pendingRecovery: boolean;
  /** Whether in-memory state has changed since the last successful metadata write. */
  needsPersist: boolean;
}

const VALID_STATUSES: ReadonlySet<string> = new Set(['idle', 'working', 'stopped', 'exited', 'error']);
const VALID_STREAMS: ReadonlySet<string> = new Set(['stdout', 'stderr', 'system', 'prompt']);

const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Session ids are used in file names, so only accept a conservative safe alphabet. */
export function isValidSessionId(id: unknown): id is string {
  return typeof id === 'string' && SESSION_ID_RE.test(id);
}

function isContainedPath(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Splits streamed chunks into lines, preserving partial lines between chunks
 * and decoding multi-byte UTF-8 safely across chunk boundaries.
 */
export class LineSplitter {
  private decoder = new StringDecoder('utf8');
  private rest = '';

  push(chunk: Buffer | string): string[] {
    this.rest += typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    if (!this.rest.includes('\n')) return [];
    const parts = this.rest.split('\n');
    this.rest = parts.pop() ?? '';
    return parts.map((part) => (part.endsWith('\r') ? part.slice(0, -1) : part));
  }

  flush(): string[] {
    this.rest += this.decoder.end();
    if (this.rest === '') return [];
    const line = this.rest.endsWith('\r') ? this.rest.slice(0, -1) : this.rest;
    this.rest = '';
    return [line];
  }

  reset(): void {
    this.decoder = new StringDecoder('utf8');
    this.rest = '';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function clockLabel(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function sanitizeSessionName(name: unknown): string {
  if (typeof name !== 'string') return '';
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // The 80-unit cap must not split an emoji or other astral character in half.
  return truncateCodeUnits(cleaned, 80);
}

function isOutputLine(value: unknown): value is OutputLine {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.seq === 'number' &&
    Number.isFinite(v.seq) &&
    typeof v.ts === 'number' &&
    typeof v.stream === 'string' &&
    VALID_STREAMS.has(v.stream) &&
    typeof v.text === 'string'
  );
}

function clearTimer(timer: NodeJS.Timeout | null): null {
  if (timer) clearTimeout(timer);
  return null;
}

function waitForExit(child: ChildProcess, ms: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off('close', finish);
      child.off('exit', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    child.once('close', finish);
    child.once('exit', finish);
  });
}

/**
 * Owns every agent session: process spawning, stdin prompt queueing, output
 * line ring buffers, persistence under `.pocketagent/sessions/`, and
 * subscriptions for SSE fan-out.
 */
export class SessionManager {
  readonly stateDir: string;
  readonly sessionsDir: string;
  readonly defaultCwd: string;
  readonly defaultAgent: string;
  readonly stripAnsi: boolean;
  readonly maxBufferLines: number;
  readonly simDelayMs: number;
  readonly interactiveIdleMs: number;
  readonly interactiveStartupMs: number;

  private readonly sessions = new Map<string, SessionRecord>();
  private readonly deferRecovery: boolean;
  private closed = false;

  constructor(options: SessionManagerOptions = {}) {
    this.stateDir = path.resolve(options.stateDir ?? path.join(process.cwd(), '.pocketagent'));
    this.sessionsDir = path.join(this.stateDir, 'sessions');
    this.defaultCwd = path.resolve(expandHome(options.defaultCwd ?? process.cwd()));
    this.defaultAgent = options.defaultAgent?.trim() || 'sim';
    this.stripAnsi = options.stripAnsi ?? false;
    this.maxBufferLines = Math.max(1, Math.floor(options.maxBufferLines ?? DEFAULT_MAX_BUFFER_LINES));
    this.simDelayMs = Math.max(0, options.simDelayMs ?? DEFAULT_SIM_DELAY_MS);
    this.interactiveIdleMs = Math.max(10, options.interactiveIdleMs ?? DEFAULT_INTERACTIVE_IDLE_MS);
    this.interactiveStartupMs = Math.max(
      this.interactiveIdleMs,
      options.interactiveStartupMs ?? DEFAULT_INTERACTIVE_STARTUP_MS,
    );

    // Fail fast on a malformed default agent spec.
    resolveAgentProfile(this.defaultAgent, 'sim');

    this.deferRecovery = options.deferRecovery === true;
    fs.mkdirSync(this.sessionsDir, { recursive: true });
    if (options.loadPersisted !== false) {
      this.loadPersisted();
      if (!this.deferRecovery) this.applyStartupRecovery();
    }
  }

  /**
   * Marks sessions that were `working` when the previous process died as `exited` and
   * appends the restart warning. Must only run once this instance owns the state dir.
   */
  applyStartupRecovery(): void {
    for (const s of this.sessions.values()) {
      if (!s.pendingRecovery) continue;
      s.pendingRecovery = false;
      this.emitLine(s, 'system', '⚠ Server restarted while a prompt was running — output may be incomplete.');
      this.setStatus(s, 'exited');
    }
  }

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  listSessions(): SessionSnapshot[] {
    return [...this.sessions.values()]
      .sort((a, b) => b.lastActivity - a.lastActivity || a.started - b.started)
      .map((s) => this.snapshot(s));
  }

  getSession(id: string): SessionSnapshot | undefined {
    const s = this.sessions.get(id);
    return s ? this.snapshot(s) : undefined;
  }

  detail(id: string, since = 0): SessionDetail | null {
    const s = this.sessions.get(id);
    if (!s) return null;
    const lines = since > 0 ? s.lines.filter((line) => line.seq > since) : [...s.lines];
    return { session: this.snapshot(s), lines };
  }

  linesSince(id: string, since = 0): OutputLine[] | null {
    const s = this.sessions.get(id);
    if (!s) return null;
    return s.lines.filter((line) => line.seq > since);
  }

  subscribe(id: string, listener: SessionListener): (() => void) | null {
    const s = this.sessions.get(id);
    if (!s) return null;
    s.subscribers.add(listener);
    return () => {
      s.subscribers.delete(listener);
    };
  }

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------

  createSession(input: CreateSessionInput = {}): SessionSnapshot {
    const requested = typeof input.agent === 'string' && input.agent.trim() !== '' ? input.agent.trim() : this.defaultAgent;
    const profile = resolveAgentProfile(requested, this.defaultAgent);
    const cwd = this.resolveCwd(input.cwd);
    const now = Date.now();

    let id = '';
    do {
      id = crypto.randomBytes(5).toString('hex');
    } while (this.sessions.has(id) || fs.existsSync(path.join(this.sessionsDir, `${id}.json`)));

    const name = sanitizeSessionName(input.name) || `${profile.label} · ${clockLabel(now)}`;
    const metaPath = path.join(this.sessionsDir, `${id}.json`);
    const logPath = path.join(this.sessionsDir, `${id}.jsonl`);
    const diffPath = path.join(this.sessionsDir, `${id}.diff`);

    const record: SessionRecord = {
      id,
      name,
      cwd,
      agent: profile.kind,
      agentSpec: profile.spec,
      agentLabel: profile.label,
      status: 'idle',
      started: now,
      lastActivity: now,
      exitCode: null,
      stripAnsi: input.stripAnsi ?? this.stripAnsi,
      promptCount: 0,
      lines: [],
      nextSeq: 1,
      queue: [],
      activeJob: null,
      busy: false,
      child: null,
      profile,
      epoch: 0,
      logPath,
      metaPath,
      diffPath,
      subscribers: new Set(),
      persistTimer: null,
      idleTimer: null,
      jobOutputSeen: false,
      deleted: false,
      simDiffWritten: false,
      splitters: { stdout: new LineSplitter(), stderr: new LineSplitter() },
      pendingRecovery: false,
      needsPersist: true,
    };

    try {
      fs.writeFileSync(logPath, '');
    } catch {
      // log file is created on first append if this fails
    }
    this.sessions.set(id, record);
    this.persist(record);
    return this.snapshot(record);
  }

  /**
   * Enqueues a prompt. If the session is idle it starts immediately
   * (position 0); otherwise it waits behind the active prompt in FIFO order.
   */
  prompt(id: string, text: unknown): PromptResult {
    const s = this.require(id);
    if (typeof text !== 'string') {
      throw new PocketAgentError('Prompt must be a non-empty string.', 400, 'invalid_prompt');
    }
    const clean = text.trim();
    if (clean === '') {
      throw new PocketAgentError('Prompt must be a non-empty string.', 400, 'invalid_prompt');
    }
    if (clean.length > MAX_PROMPT_CHARS) {
      throw new PocketAgentError(`Prompt is too long (${clean.length} characters, max ${MAX_PROMPT_CHARS}).`, 413, 'prompt_too_long');
    }

    const job: PromptJob = {
      id: `p_${crypto.randomUUID().slice(0, 8)}`,
      text: clean,
      enqueuedAt: Date.now(),
    };
    s.queue.push(job);

    if (!s.busy) {
      this.pump(s);
    } else {
      this.notifyState(s);
    }

    const queueIndex = s.queue.findIndex((q) => q.id === job.id);
    const position = s.activeJob?.id === job.id ? 0 : queueIndex + 1;
    return {
      promptId: job.id,
      position,
      queued: s.queue.length,
      session: this.snapshot(s),
    };
  }

  /** Stops the active prompt (killing the process tree), clears the queue, status = stopped. */
  async stopSession(id: string): Promise<StopResult> {
    const s = this.require(id);
    const child = s.child;
    s.child = null;
    s.epoch += 1;
    s.idleTimer = clearTimer(s.idleTimer);
    s.busy = false;
    s.activeJob = null;
    s.jobOutputSeen = false;
    s.splitters.stdout.reset();
    s.splitters.stderr.reset();
    const cleared = s.queue.length;
    s.queue = [];

    this.emitLine(s, 'system', '■ Stopped by user.');
    this.setStatus(s, 'stopped');

    let killed = false;
    if (child) killed = await this.killProcessTree(child);
    return { killed, cleared, session: this.snapshot(s) };
  }

  /** Deletes a session, kills its process, removes its persisted files. */
  async deleteSession(id: string): Promise<boolean> {
    const s = this.sessions.get(id);
    if (!s) return false;
    s.deleted = true;
    s.epoch += 1;
    const child = s.child;
    s.child = null;
    s.idleTimer = clearTimer(s.idleTimer);
    s.persistTimer = clearTimer(s.persistTimer);
    s.busy = false;
    s.activeJob = null;
    s.queue = [];
    s.splitters.stdout.reset();
    s.splitters.stderr.reset();

    this.notify(s, { type: 'deleted', id });
    s.subscribers.clear();
    this.sessions.delete(id);

    safeUnlink(s.metaPath);
    safeUnlink(s.logPath);
    safeUnlink(s.diffPath);

    if (child) await this.killProcessTree(child);
    return true;
  }

  async stopAll(): Promise<void> {
    const tasks: Promise<unknown>[] = [];
    for (const s of this.sessions.values()) {
      const child = s.child;
      if (child) {
        s.child = null;
        s.epoch += 1;
        tasks.push(this.killProcessTree(child));
      }
    }
    await Promise.allSettled(tasks);
  }

  /** Flushes throttled session metadata to disk immediately. */
  flush(): void {
    for (const s of this.sessions.values()) {
      if (!s.pendingRecovery) this.persist(s);
    }
  }

  /** Force-flushes metadata (kept as an alias for tests/embedders). */
  saveAll(): void {
    this.flush();
  }

  /** Persists everything, kills running processes and clears timers. Idempotent. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const tasks: Promise<unknown>[] = [];
    for (const s of this.sessions.values()) {
      s.epoch += 1;
      s.idleTimer = clearTimer(s.idleTimer);
      s.persistTimer = clearTimer(s.persistTimer);
      const child = s.child;
      s.child = null;
      s.busy = false;
      s.activeJob = null;
      s.queue = [];
      s.splitters.stdout.reset();
      s.splitters.stderr.reset();
      // Loaded records that were never touched (e.g. a failed bind) must not rewrite
      // the live instance's metadata; records pending recovery must be left untouched too.
      if (!s.pendingRecovery && s.needsPersist) this.persist(s);
      if (child) tasks.push(this.killProcessTree(child));
    }
    await Promise.allSettled(tasks);
    for (const s of this.sessions.values()) {
      s.subscribers.clear();
      s.idleTimer = clearTimer(s.idleTimer);
      s.persistTimer = clearTimer(s.persistTimer);
    }
  }

  // ---------------------------------------------------------------------------
  // Diff
  // ---------------------------------------------------------------------------

  /**
   * Sim sessions return the mock diff artifact they wrote (even inside a git repo).
   * Real agents return `git diff` when cwd is a repo, otherwise a mock diff.
   */
  getDiff(id: string): DiffResponse {
    const s = this.require(id);
    const generatedAt = Date.now();
    if (s.profile.mode === 'sim') {
      let diff = MOCK_DIFF;
      try {
        if (fs.existsSync(s.diffPath)) diff = fs.readFileSync(s.diffPath, 'utf8');
      } catch {
        // fall back to the built-in mock diff
      }
      return {
        sessionId: s.id,
        source: 'mock',
        cwd: s.cwd,
        isRepo: isGitRepo(s.cwd),
        diff,
        filesChanged: countDiffFiles(diff),
        truncated: false,
        generatedAt,
      };
    }
    const git = getGitDiff(s.cwd);
    if (git) {
      return {
        sessionId: s.id,
        source: 'git',
        cwd: s.cwd,
        isRepo: true,
        diff: git.diff,
        filesChanged: git.filesChanged,
        truncated: git.truncated,
        generatedAt,
      };
    }
    const mock = mockDiffResult();
    return {
      sessionId: s.id,
      source: 'mock',
      cwd: s.cwd,
      isRepo: false,
      diff: mock.diff,
      filesChanged: mock.filesChanged,
      truncated: mock.truncated,
      generatedAt,
    };
  }

  // ---------------------------------------------------------------------------
  // Internals: queue, sim agent, real processes
  // ---------------------------------------------------------------------------

  private snapshot(s: SessionRecord): SessionSnapshot {
    return {
      id: s.id,
      name: s.name,
      cwd: s.cwd,
      agent: s.agent,
      agentSpec: s.agentSpec,
      agentLabel: s.agentLabel,
      status: s.status,
      started: s.started,
      lastActivity: s.lastActivity,
      exitCode: s.exitCode,
      running: s.child !== null,
      queueLength: s.queue.length,
      stripAnsi: s.stripAnsi,
      promptCount: s.promptCount,
    };
  }

  private require(id: string): SessionRecord {
    const s = this.sessions.get(id);
    if (!s) throw new SessionNotFoundError(id);
    return s;
  }

  private resolveCwd(input?: string): string {
    const raw = typeof input === 'string' && input.trim() !== '' ? input.trim() : this.defaultCwd;
    const expanded = expandHome(raw);
    const resolved = path.isAbsolute(expanded) ? path.normalize(expanded) : path.resolve(this.defaultCwd, expanded);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new PocketAgentError(`Working directory does not exist: ${resolved}`, 400, 'invalid_cwd');
    }
    if (!stat.isDirectory()) {
      throw new PocketAgentError(`Working directory is not a directory: ${resolved}`, 400, 'invalid_cwd');
    }
    return resolved;
  }

  private pump(s: SessionRecord): void {
    if (s.deleted) return;
    if (s.busy || s.queue.length === 0) return;
    const job = s.queue.shift();
    if (!job) return;

    s.busy = true;
    s.activeJob = job;
    s.promptCount += 1;

    this.emitLine(s, 'prompt', job.text, { promptId: job.id });
    this.setStatus(s, 'working');

    if (s.profile.mode === 'sim') {
      this.runSimJob(s, job, s.epoch);
      return;
    }
    this.startProcessJob(s, job);
  }

  private runSimJob(s: SessionRecord, job: PromptJob, epoch: number): void {
    void (async () => {
      if (!s.simDiffWritten) {
        try {
          fs.writeFileSync(s.diffPath, MOCK_DIFF, 'utf8');
        } catch {
          // the diff endpoint falls back to the built-in mock diff
        }
        s.simDiffWritten = true;
      }

      const script = buildSimScript(job.text);
      for (const raw of script) {
        if (s.deleted || s.epoch !== epoch) return;
        this.emitLine(s, 'stdout', raw);
        if (this.simDelayMs > 0) await sleep(this.simDelayMs);
        else await Promise.resolve();
      }
      if (s.deleted || s.epoch !== epoch) return;
      if (!s.busy || s.activeJob?.id !== job.id) return;
      this.finishJob(s, 'idle');
    })();
  }

  private startProcessJob(s: SessionRecord, job: PromptJob): void {
    const mode = s.profile.mode;

    if (mode === 'arg-oneshot') {
      const child = this.spawnAgentProcess(s, job);
      if (child) {
        try {
          child.stdin?.end();
        } catch {
          // ignore
        }
      }
      return;
    }

    if (mode === 'stdin-oneshot') {
      const child = this.spawnAgentProcess(s, job);
      if (!child) return;
      this.writePrompt(s, child, job.text, true);
      return;
    }

    // Interactive: keep one long-lived child and write prompt lines to stdin.
    let child = s.child;
    const spawnedFresh = child === null;
    if (!child) child = this.spawnAgentProcess(s, job);
    if (!child) return;
    s.jobOutputSeen = false;
    this.writePrompt(s, child, job.text, false);
    this.armIdleTimer(s, spawnedFresh ? this.interactiveStartupMs : this.interactiveIdleMs);
  }

  private spawnAgentProcess(s: SessionRecord, job: PromptJob): ChildProcess | null {
    const profile = s.profile;
    const command = profile.command;
    if (!command) {
      this.failJob(s, 'Agent command is not configured.');
      return null;
    }

    let args = [...(profile.args ?? [])];
    if (profile.mode === 'arg-oneshot') {
      args = args.map((arg) => arg.split('{prompt}').join(job.text));
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      POCKETAGENT_SESSION_ID: s.id,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      FORCE_COLOR: '1',
    };
    delete env.NO_COLOR;

    const epoch = s.epoch;
    s.splitters.stdout.reset();
    s.splitters.stderr.reset();
    s.exitCode = null;

    let child: ChildProcess;
    try {
      if (process.platform === 'win32') {
        // npm-installed CLIs are .cmd shims on Windows, which require a shell.
        child = spawn(buildWindowsCommandLine(command, args), {
          cwd: s.cwd,
          env,
          shell: true,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } else {
        child = spawn(command, args, {
          cwd: s.cwd,
          env,
          detached: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      }
    } catch (err) {
      this.failJob(s, `Failed to start agent: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }

    s.child = child;

    child.on('error', (err) => {
      if (s.child !== child) return;
      s.child = null;
      this.failJob(s, `Failed to start agent: ${err.message}`);
    });

    child.on('close', (code, signal) => {
      if (s.child !== child) return;
      s.child = null;
      this.flushSplitter(s, epoch, 'stdout');
      this.flushSplitter(s, epoch, 'stderr');
      this.handleChildClose(s, code, signal);
    });

    child.stdout?.on('data', (chunk: Buffer) => this.handleChunk(s, epoch, 'stdout', chunk));
    child.stderr?.on('data', (chunk: Buffer) => this.handleChunk(s, epoch, 'stderr', chunk));
    child.stdin?.on('error', () => {
      // EPIPE when the agent exits before reading everything: the close handler reports it.
    });

    return child;
  }

  private writePrompt(_s: SessionRecord, child: ChildProcess, text: string, endStdin: boolean): void {
    const stdin = child.stdin;
    if (!stdin || stdin.destroyed || stdin.writableEnded) return;
    try {
      if (endStdin) stdin.end(`${text}\n`);
      else stdin.write(`${text}\n`);
    } catch {
      // If writing fails the exit handler completes or fails the job.
    }
  }

  private handleChunk(s: SessionRecord, epoch: number, stream: 'stdout' | 'stderr', chunk: Buffer): void {
    if (s.deleted || s.epoch !== epoch) return;
    const lines = s.splitters[stream].push(chunk);
    for (const line of lines) this.emitLine(s, stream, line);
    if (s.profile.mode === 'interactive' && s.activeJob && s.busy) {
      s.jobOutputSeen = true;
      this.armIdleTimer(s, this.interactiveIdleMs);
    }
  }

  private flushSplitter(s: SessionRecord, epoch: number, stream: 'stdout' | 'stderr'): void {
    if (s.deleted || s.epoch !== epoch) return;
    const lines = s.splitters[stream].flush();
    for (const line of lines) this.emitLine(s, stream, line);
  }

  private armIdleTimer(s: SessionRecord, ms: number): void {
    s.idleTimer = clearTimer(s.idleTimer);
    s.idleTimer = setTimeout(() => {
      s.idleTimer = null;
      this.completeInteractiveJob(s);
    }, ms);
    s.idleTimer.unref?.();
  }

  private completeInteractiveJob(s: SessionRecord): void {
    if (s.deleted || !s.busy || !s.activeJob) return;
    this.finishJob(s, 'idle');
  }

  /** Completes the active job; starts the next queued one or applies `idleStatus`. */
  private finishJob(s: SessionRecord, idleStatus: SessionStatus): void {
    s.busy = false;
    s.activeJob = null;
    s.jobOutputSeen = false;
    s.idleTimer = clearTimer(s.idleTimer);
    if (s.queue.length > 0) {
      this.pump(s);
    } else {
      this.setStatus(s, idleStatus);
    }
  }

  private handleChildClose(s: SessionRecord, code: number | null, signal: NodeJS.Signals | null): void {
    s.idleTimer = clearTimer(s.idleTimer);
    s.jobOutputSeen = false;
    const hadJob = s.activeJob !== null;
    s.busy = false;
    s.activeJob = null;
    s.exitCode = code;
    const oneShot = s.profile.mode === 'stdin-oneshot' || s.profile.mode === 'arg-oneshot';

    if (code === 0) {
      if (oneShot) {
        if (s.queue.length > 0) this.pump(s);
        else this.setStatus(s, 'idle');
        return;
      }
      this.emitLine(s, 'system', hadJob ? '■ Agent process exited (code 0).' : '■ Agent process exited.');
      if (s.queue.length > 0) this.pump(s);
      else this.setStatus(s, 'exited');
      return;
    }

    const label = code === null ? (signal ? `signal ${signal}` : 'an unknown status') : `code ${code}`;
    this.emitLine(s, 'system', `✖ Agent exited with ${label}.`);
    const dropped = s.queue.length;
    s.queue = [];
    if (dropped > 0) this.emitLine(s, 'system', `Cleared ${dropped} queued prompt(s).`);
    this.setStatus(s, 'error');
  }

  /** Reports a failure to start or configure the agent for the current job. */
  private failJob(s: SessionRecord, message: string): void {
    s.idleTimer = clearTimer(s.idleTimer);
    s.busy = false;
    s.activeJob = null;
    s.jobOutputSeen = false;
    this.emitLine(s, 'system', `✖ ${message}`);
    const dropped = s.queue.length;
    s.queue = [];
    if (dropped > 0) this.emitLine(s, 'system', `Cleared ${dropped} queued prompt(s).`);
    this.setStatus(s, 'error');
  }

  private async killProcessTree(child: ChildProcess): Promise<boolean> {
    const pid = child.pid;
    try {
      child.stdin?.end();
    } catch {
      // ignore
    }
    if (!pid) {
      try {
        child.kill();
      } catch {
        // ignore
      }
      return false;
    }

    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          timeout: 5000,
          stdio: 'ignore',
        });
      } catch {
        // fall through to child.kill()
      }
      try {
        child.kill();
      } catch {
        // ignore
      }
      await waitForExit(child, 800);
      return true;
    }

    let signalled = false;
    try {
      process.kill(-pid, 'SIGTERM');
      signalled = true;
    } catch {
      try {
        child.kill('SIGTERM');
        signalled = true;
      } catch {
        // already gone
      }
    }
    await waitForExit(child, 1500);
    if (child.exitCode === null && child.signalCode === null) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // already gone
        }
      }
      await waitForExit(child, 500);
    }
    return signalled;
  }

  // ---------------------------------------------------------------------------
  // Internals: output lines, events, persistence
  // ---------------------------------------------------------------------------

  private emitLine(s: SessionRecord, stream: LineStream, rawText: string, extra?: { promptId?: string }): OutputLine {
    const seq = s.nextSeq;
    s.nextSeq += 1;
    const ts = Date.now();
    let line: OutputLine;

    if (stream === 'prompt') {
      line = { seq, ts, stream, text: rawText };
      if (extra?.promptId) line.promptId = extra.promptId;
    } else if (s.stripAnsi) {
      line = { seq, ts, stream, text: stripAnsi(rawText) };
    } else {
      line = { seq, ts, stream, text: rawText, html: ansiToHtml(rawText) };
    }

    s.lines.push(line);
    if (s.lines.length > this.maxBufferLines) {
      s.lines.splice(0, s.lines.length - this.maxBufferLines);
    }
    s.lastActivity = ts;

    try {
      fs.appendFileSync(s.logPath, `${JSON.stringify(line)}\n`);
    } catch {
      // Persistence failure must never break live streaming.
    }
    s.needsPersist = true;
    this.schedulePersist(s);
    this.notify(s, { type: 'line', line });
    return line;
  }

  private setStatus(s: SessionRecord, status: SessionStatus): void {
    s.status = status;
    s.needsPersist = true;
    this.persist(s);
    this.notifyState(s);
  }

  private notifyState(s: SessionRecord): void {
    this.notify(s, { type: 'state', session: this.snapshot(s) });
  }

  private notify(s: SessionRecord, event: SessionEvent): void {
    for (const listener of [...s.subscribers]) {
      try {
        listener(event);
      } catch {
        // A broken subscriber must not affect other clients.
      }
    }
  }

  private schedulePersist(s: SessionRecord): void {
    if (s.persistTimer) return;
    s.persistTimer = setTimeout(() => {
      s.persistTimer = null;
      if (!s.deleted) this.persist(s);
    }, 150);
    s.persistTimer.unref?.();
  }

  private persist(s: SessionRecord): void {
    s.persistTimer = clearTimer(s.persistTimer);
    if (s.deleted) return;
    const data = {
      version: 1,
      ...this.snapshot(s),
      nextSeq: s.nextSeq,
    };
    try {
      writeFileAtomicSync(s.metaPath, `${JSON.stringify(data, null, 2)}\n`);
      s.needsPersist = false;
    } catch {
      // ignore transient write errors (e.g. AV lock on Windows); the next write retries
    }
  }

  private loadPersisted(): void {
    let files: string[];
    try {
      files = fs.readdirSync(this.sessionsDir);
    } catch {
      return;
    }

    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const metaPath = path.join(this.sessionsDir, file);
      let raw: Record<string, unknown>;
      try {
        raw = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!raw || typeof raw !== 'object') continue;
      const id = raw.id;
      const agentSpec = raw.agentSpec;
      const cwd = raw.cwd;
      if (typeof id !== 'string' || typeof agentSpec !== 'string' || typeof cwd !== 'string') continue;
      // Never trust persisted ids for filesystem paths: reject traversal/odd ids and
      // require the metadata filename to match the id exactly.
      if (!isValidSessionId(id) || file !== `${id}.json`) continue;
      if (this.sessions.has(id)) continue;

      const logPath = path.resolve(this.sessionsDir, `${id}.jsonl`);
      const diffPath = path.resolve(this.sessionsDir, `${id}.diff`);
      const expectedMetaPath = path.resolve(this.sessionsDir, `${id}.json`);
      if (
        !isContainedPath(this.sessionsDir, expectedMetaPath) ||
        !isContainedPath(this.sessionsDir, logPath) ||
        !isContainedPath(this.sessionsDir, diffPath)
      ) {
        continue;
      }

      let profile: AgentProfile;
      try {
        profile = resolveAgentProfile(agentSpec, 'sim');
      } catch {
        continue;
      }

      const allLines: OutputLine[] = [];
      try {
        if (fs.existsSync(logPath)) {
          for (const rawLine of fs.readFileSync(logPath, 'utf8').split('\n')) {
            if (rawLine.trim() === '') continue;
            try {
              const parsed: unknown = JSON.parse(rawLine);
              if (isOutputLine(parsed)) allLines.push(parsed);
            } catch {
              // skip corrupt log lines
            }
          }
        }
      } catch {
        // missing log file: session loads without history
      }
      allLines.sort((a, b) => a.seq - b.seq);
      const lines = allLines.length > this.maxBufferLines ? allLines.slice(allLines.length - this.maxBufferLines) : allLines;
      const maxSeq = allLines.reduce((max, line) => Math.max(max, line.seq), 0);

      const prevStatus = typeof raw.status === 'string' && VALID_STATUSES.has(raw.status) ? (raw.status as SessionStatus) : 'idle';
      const interrupted = prevStatus === 'working';
      const started = typeof raw.started === 'number' && Number.isFinite(raw.started) ? raw.started : Date.now();
      const lastActivity =
        typeof raw.lastActivity === 'number' && Number.isFinite(raw.lastActivity) ? raw.lastActivity : started;

      const record: SessionRecord = {
        id,
        name: sanitizeSessionName(raw.name) || `${profile.label} · ${clockLabel(started)}`,
        cwd,
        agent: profile.kind,
        agentSpec: profile.spec,
        agentLabel: profile.label,
        status: prevStatus,
        started,
        lastActivity,
        exitCode: typeof raw.exitCode === 'number' ? raw.exitCode : null,
        stripAnsi: raw.stripAnsi === true,
        promptCount: typeof raw.promptCount === 'number' && Number.isFinite(raw.promptCount) ? raw.promptCount : 0,
        lines,
        nextSeq: maxSeq + 1,
        queue: [],
        activeJob: null,
        busy: false,
        child: null,
        profile,
        epoch: 0,
        logPath,
        metaPath: expectedMetaPath,
        diffPath,
        subscribers: new Set(),
        persistTimer: null,
        idleTimer: null,
        jobOutputSeen: false,
        deleted: false,
        simDiffWritten: fs.existsSync(diffPath),
        splitters: { stdout: new LineSplitter(), stderr: new LineSplitter() },
        pendingRecovery: interrupted,
        needsPersist: false,
      };

      this.sessions.set(id, record);
    }
  }
}
