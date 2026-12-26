import { spawnSync } from 'node:child_process';
import { MOCK_DIFF } from './sim.js';

export interface GitDiffResult {
  source: 'git';
  diff: string;
  filesChanged: number;
  isRepo: true;
  truncated: boolean;
}

export interface MockDiffResult {
  source: 'mock';
  diff: string;
  filesChanged: number;
  isRepo: boolean;
  truncated: boolean;
}

export type DiffResult = GitDiffResult | MockDiffResult;

export const MAX_DIFF_BYTES = 512 * 1024;

export interface GitRunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  status: number | null;
}

/** Runs git in `cwd`; never throws. */
export function runGit(cwd: string, args: string[], timeoutMs = 8000, maxBuffer = 16 * 1024 * 1024): GitRunResult {
  const result = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer,
    windowsHide: true,
  });
  if (result.error) {
    return { ok: false, stdout: '', stderr: result.error.message, status: null };
  }
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    status: result.status,
  };
}

export function isGitRepo(cwd: string): boolean {
  const r = runGit(cwd, ['rev-parse', '--is-inside-work-tree']);
  return r.ok && r.stdout.trim() === 'true';
}

export function countDiffFiles(diff: string): number {
  const matches = diff.match(/^diff --git /gm);
  return matches ? matches.length : 0;
}

/**
 * Decode the first `maxBytes` bytes of a UTF-8 buffer without splitting a
 * multi-byte character. A cut that lands inside a sequence drops that whole
 * sequence, so the result never gains a trailing U+FFFD replacement character.
 */
function utf8Prefix(buf: Buffer, maxBytes: number): string {
  let end = Math.max(0, Math.min(maxBytes, buf.length));
  if (end === 0) return '';
  let start = end - 1;
  // Walk back over continuation bytes (10xxxxxx) to the sequence's lead byte.
  while (start > 0 && end - start < 4 && (buf[start]! & 0xc0) === 0x80) start -= 1;
  const lead = buf[start]!;
  const expected = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
  if (start + expected > end) end = start;
  return buf.subarray(0, end).toString('utf8');
}

export function truncateDiff(diff: string, maxBytes = MAX_DIFF_BYTES): { diff: string; truncated: boolean } {
  const bytes = Buffer.from(diff, 'utf8');
  if (bytes.length <= maxBytes) return { diff, truncated: false };
  let cut = utf8Prefix(bytes, maxBytes);
  // Prefer ending on a full line when the kept prefix contains a newline.
  const lastNewline = cut.lastIndexOf('\n');
  if (lastNewline > 0) cut = cut.slice(0, lastNewline);
  return { diff: `${cut}\n... (diff truncated by pocketagent at ${Math.round(maxBytes / 1024)} KB)\n`, truncated: true };
}

export function mockDiffResult(): MockDiffResult {
  return {
    source: 'mock',
    diff: MOCK_DIFF,
    filesChanged: countDiffFiles(MOCK_DIFF),
    isRepo: false,
    truncated: false,
  };
}

/** Returns the working-tree diff if `cwd` is inside a git repo, otherwise null. */
export function getGitDiff(cwd: string): GitDiffResult | null {
  if (!isGitRepo(cwd)) return null;

  let full = '';
  const head = runGit(cwd, ['diff', 'HEAD', '--no-color', '--no-ext-diff']);
  if (head.ok) {
    full = head.stdout;
  } else {
    // Unborn HEAD (no commits yet): combine unstaged and staged diffs.
    const worktree = runGit(cwd, ['diff', '--no-color', '--no-ext-diff']);
    const staged = runGit(cwd, ['diff', '--cached', '--no-color', '--no-ext-diff']);
    full = [worktree.stdout, staged.stdout].filter((part) => part.trim() !== '').join('\n');
  }

  const { diff, truncated } = truncateDiff(full);
  return {
    source: 'git',
    diff,
    filesChanged: countDiffFiles(full),
    isRepo: true,
    truncated,
  };
}

/** Git diff when `cwd` is a repo, mock diff otherwise. */
export function getDiffForCwd(cwd: string): DiffResult {
  return getGitDiff(cwd) ?? mockDiffResult();
}
