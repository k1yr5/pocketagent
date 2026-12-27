import path from 'node:path';
import { PocketAgentError } from './errors.js';
import type { AgentKind, AgentMode } from './types.js';

export interface AgentProfile {
  kind: AgentKind;
  label: string;
  /** Exact spec supplied by the caller (or the default). */
  spec: string;
  mode: AgentMode;
  command?: string;
  args?: string[];
}

export interface KnownAgent {
  command: string | null;
  args: string[];
  mode: AgentMode;
  label: string;
  blurb: string;
  install: string;
}

export const KNOWN_AGENTS = ['sim', 'claude', 'codex', 'opencode', 'gemini'] as const;

/**
 * Default command profiles. Flags move fast in CLI agents, so every profile can
 * be overridden with a custom command string, e.g. `--agent "claude -p --continue"`.
 */
export const KNOWN_PROFILES: Record<string, KnownAgent> = {
  sim: {
    command: null,
    args: [],
    mode: 'sim',
    label: 'sim',
    blurb: 'Built-in demo agent. No API key or CLI needed; streams a scripted coding session and writes a mock diff.',
    install: 'built in',
  },
  claude: {
    command: 'claude',
    args: ['-p', '--permission-mode', 'acceptEdits'],
    mode: 'stdin-oneshot',
    label: 'claude',
    blurb: 'Claude Code headless print mode; the prompt is written to stdin and stdin is closed.',
    install: 'npm install -g @anthropic-ai/claude-code',
  },
  codex: {
    command: 'codex',
    args: ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-'],
    mode: 'stdin-oneshot',
    label: 'codex',
    blurb: 'OpenAI Codex exec mode in a workspace-write sandbox; the prompt is written to stdin (`-`).',
    install: 'npm install -g @openai/codex',
  },
  opencode: {
    command: 'opencode',
    args: ['run', '--auto', '{prompt}'],
    mode: 'arg-oneshot',
    label: 'opencode',
    blurb: 'OpenCode one-shot `run --auto`; the prompt is substituted for {prompt}. Auto-approves actions that are not explicitly denied.',
    install: 'npm install -g opencode-ai',
  },
  gemini: {
    command: 'gemini',
    args: ['--output-format', 'text', '--approval-mode', 'auto_edit', '--skip-trust', '-p', '{prompt}'],
    mode: 'arg-oneshot',
    label: 'gemini',
    blurb: 'Gemini CLI one-shot with auto_edit approval and --skip-trust; the prompt is substituted for {prompt}. Shell commands stay blocked.',
    install: 'npm install -g @google/gemini-cli',
  },
};

/**
 * Splits a command line into tokens. Supports single and double quotes and
 * backslash escaping; Windows paths keep their backslashes unless they escape
 * whitespace, a quote or another backslash.
 */
export function parseCommandLine(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let started = false;
  let quote: '"' | "'" | null = null;
  const chars = [...input];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] ?? '';
    if (quote === "'") {
      if (ch === "'") quote = null;
      else current += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null;
        continue;
      }
      if (ch === '\\') {
        const nx = chars[i + 1];
        if (nx === '"' || nx === '\\') {
          current += nx;
          i += 1;
          continue;
        }
      }
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (started) {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    if (ch === '\\') {
      const nx = chars[i + 1];
      if (nx !== undefined && (/\s/.test(nx) || nx === '"' || nx === "'" || nx === '\\')) {
        current += nx;
        started = true;
        i += 1;
        continue;
      }
    }
    current += ch;
    started = true;
  }

  if (quote !== null) {
    throw new PocketAgentError('Unterminated quote in agent command.', 400, 'invalid_agent');
  }
  if (started) tokens.push(current);
  return tokens;
}

/** Quotes one argument for cmd.exe (used only on Windows where .cmd shims need a shell). */
export function quoteWindowsArg(arg: string): string {
  const escaped = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

export function buildWindowsCommandLine(command: string, args: string[]): string {
  return [command, ...args].map(quoteWindowsArg).join(' ');
}

/**
 * Cut `value` to at most `max` UTF-16 code units without leaving half a
 * surrogate pair. A cut that lands between the two halves of an emoji or other
 * astral character drops that character whole.
 */
export function truncateCodeUnits(value: string, max: number): string {
  if (value.length <= max) return value;
  let end = Math.max(0, Math.floor(max));
  const last = value.charCodeAt(end - 1);
  const next = value.charCodeAt(end);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) end -= 1;
  return value.slice(0, end);
}

function customLabel(tokens: string[]): string {
  const first = tokens[0] ?? 'custom';
  const base = path.basename(first).replace(/\.(exe|cmd|bat|com|mjs|cjs|js|ts|sh|py)$/i, '');
  return truncateCodeUnits(base || 'custom', 24);
}

/** Resolves an agent name or arbitrary command line into an execution profile. */
export function resolveAgentProfile(spec?: string, defaultAgent = 'sim'): AgentProfile {
  const raw = (spec ?? defaultAgent ?? 'sim').trim();
  const effective = raw === '' ? 'sim' : raw;
  const lower = effective.toLowerCase();

  if (lower === 'sim' || lower === 'echo') {
    return { kind: 'sim', label: 'sim', spec: 'sim', mode: 'sim' };
  }
  const knownEntry = Object.prototype.hasOwnProperty.call(KNOWN_PROFILES, lower) ? KNOWN_PROFILES[lower] : undefined;
  if (knownEntry && knownEntry.mode !== 'sim') {
    return {
      kind: lower as AgentKind,
      label: knownEntry.label,
      spec: lower,
      mode: knownEntry.mode,
      command: knownEntry.command ?? undefined,
      args: [...knownEntry.args],
    };
  }

  const tokens = parseCommandLine(effective);
  const command = tokens[0];
  if (!command) {
    throw new PocketAgentError('Agent command is empty.', 400, 'invalid_agent');
  }
  const args = tokens.slice(1);
  const hasPromptPlaceholder = tokens.some((t) => t.includes('{prompt}'));
  return {
    kind: 'custom',
    label: customLabel(tokens),
    spec: effective,
    mode: hasPromptPlaceholder ? 'arg-oneshot' : 'interactive',
    command,
    args,
  };
}

/** Human-readable description of the default command for `doctor` and docs. */
export function describeAgentProfile(spec?: string, defaultAgent = 'sim'): string {
  const profile = resolveAgentProfile(spec, defaultAgent);
  if (profile.mode === 'sim') return 'built-in sim agent';
  const parts = [profile.command ?? '', ...(profile.args ?? [])].filter(Boolean);
  return parts.join(' ');
}
