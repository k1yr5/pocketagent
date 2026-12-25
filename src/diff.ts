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

export function truncateDiff(diff: string, maxBytes = MAX_DIFF_BYTES): { diff: string; truncated: boolean } {
  if (Buffer.byteLength(diff, 'utf8') <= maxBytes) return { diff, truncated: false };
  let cut = Buffer.from(diff, 'utf8').subarray(0, maxBytes).toString('utf8');
  // Drop a possibly broken UTF-8 replacement char / partial last line.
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
