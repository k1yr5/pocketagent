export type SessionStatus = 'idle' | 'working' | 'stopped' | 'exited' | 'error';

export type LineStream = 'stdout' | 'stderr' | 'system' | 'prompt';

export type AgentKind = 'sim' | 'claude' | 'codex' | 'opencode' | 'gemini' | 'custom';

export type AgentMode = 'sim' | 'stdin-oneshot' | 'arg-oneshot' | 'interactive';

export interface OutputLine {
  /** Monotonically increasing sequence number within a session (starts at 1). */
  seq: number;
  /** Unix epoch milliseconds. */
  ts: number;
  stream: LineStream;
  /** Raw output, or ANSI-stripped plain text when the session has stripAnsi enabled. */
  text: string;
  /** Sanitized HTML with ANSI colors converted to spans. Absent for prompt/system lines and when stripAnsi is on. */
  html?: string;
  /** Present on prompt lines so clients can reconcile optimistic queue entries. */
  promptId?: string;
}

export interface SessionSnapshot {
  id: string;
  name: string;
  cwd: string;
  /** Canonical agent kind. */
  agent: AgentKind;
  /** Exact agent spec used to create the session ("sim", "claude", or a custom command line). */
  agentSpec: string;
  agentLabel: string;
  status: SessionStatus;
  started: number;
  lastActivity: number;
  exitCode: number | null;
  /** True while a real child process is alive. Sim sessions have no child process. */
  running: boolean;
  queueLength: number;
  stripAnsi: boolean;
  promptCount: number;
}

export interface SessionDetail {
  session: SessionSnapshot;
  lines: OutputLine[];
}

export type SessionEvent =
  | { type: 'line'; line: OutputLine }
  | { type: 'state'; session: SessionSnapshot }
  | { type: 'deleted'; id: string };

export type SessionListener = (event: SessionEvent) => void;

export interface CreateSessionInput {
  name?: string;
  cwd?: string;
  agent?: string;
  stripAnsi?: boolean;
}

export interface PromptResult {
  promptId: string;
  /** 0 when the prompt started immediately, otherwise its 1-based position in the queue. */
  position: number;
  queued: number;
  session: SessionSnapshot;
}

export interface StopResult {
  killed: boolean;
  cleared: number;
  session: SessionSnapshot;
}

export interface DiffResponse {
  sessionId: string;
  source: 'git' | 'mock';
  cwd: string;
  isRepo: boolean;
  diff: string;
  filesChanged: number;
  truncated: boolean;
  generatedAt: number;
}
