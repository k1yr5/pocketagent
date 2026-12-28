import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  countDiffFiles,
  getDiffForCwd,
  getGitDiff,
  isGitRepo,
  mockDiffResult,
  truncateDiff,
} from '../src/diff.js';
import { MOCK_DIFF } from '../src/sim.js';
import { makeTempDir, rmDir } from './helpers.js';

function gitAvailable(): boolean {
  const r = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  return r.status === 0;
}

function git(cwd: string, args: string[]): void {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr}`);
}

test('mock diff is a realistic multi-file unified diff', () => {
  const mock = mockDiffResult();
  assert.equal(mock.source, 'mock');
  assert.equal(mock.isRepo, false);
  assert.equal(mock.truncated, false);
  assert.equal(mock.filesChanged, 2);
  assert.equal(mock.diff, MOCK_DIFF);
  assert.equal(countDiffFiles(mock.diff), 2);
  assert.ok(mock.diff.startsWith('diff --git a/src/greeting.ts b/src/greeting.ts'));
  assert.ok(mock.diff.includes('\n--- a/src/greeting.ts\n+++ b/src/greeting.ts\n'));
  assert.ok(mock.diff.includes('\n+export function greet(name: string, options: GreetOptions = {}): string {'));
  assert.ok(mock.diff.includes('diff --git a/test/greeting.test.ts b/test/greeting.test.ts'));
});

test('non-repository directories fall back to the mock diff', () => {
  const dir = makeTempDir();
  try {
    assert.equal(isGitRepo(dir), false);
    assert.equal(getGitDiff(dir), null);
    const result = getDiffForCwd(dir);
    assert.equal(result.source, 'mock');
    assert.equal(result.isRepo, false);
    assert.equal(result.diff, MOCK_DIFF);
  } finally {
    rmDir(dir);
  }
});

test('truncateDiff keeps output under the byte cap and flags truncation', () => {
  const small = 'a'.repeat(200);
  assert.deepEqual(truncateDiff(small, 1024), { diff: small, truncated: false });
  const big = Array.from({ length: 50 }, (_, i) => `line ${i} ${'x'.repeat(20)}`).join('\n');
  const cut = truncateDiff(big, 200);
  assert.equal(cut.truncated, true);
  assert.ok(Buffer.byteLength(cut.diff, 'utf8') < 400);
  assert.ok(cut.diff.includes('diff truncated by pocketagent'));
  assert.ok(big.startsWith(cut.diff.split('\n... (diff truncated')[0] ?? ''));
});

test('truncateDiff does not split a multi-byte UTF-8 character at the byte cap', () => {
  // One long line with no newline: 200 bytes lands inside the 67th 3-byte euro sign.
  const euros = truncateDiff('€'.repeat(120), 200);
  assert.equal(euros.truncated, true);
  assert.ok(!euros.diff.includes('\uFFFD'));
  const keptEuros = euros.diff.split('\n... (diff truncated')[0] ?? '';
  assert.equal(keptEuros, '€'.repeat(66));
  assert.equal(Buffer.byteLength(keptEuros, 'utf8'), 198);

  // A 4-byte emoji that straddles the cap is dropped whole as well.
  const emoji = truncateDiff('😀'.repeat(60), 10);
  const keptEmoji = emoji.diff.split('\n... (diff truncated')[0] ?? '';
  assert.equal(keptEmoji, '😀😀');
  assert.ok(!emoji.diff.includes('\uFFFD'));

  // Complete characters at the boundary are still kept.
  const exact = truncateDiff('é'.repeat(100), 20);
  assert.equal(exact.diff.split('\n... (diff truncated')[0] ?? '', 'é'.repeat(10));
});

test('truncateDiff leaves input untouched at the exact byte cap', () => {
  const ascii = 'abc\ndef';
  assert.deepEqual(truncateDiff(ascii, Buffer.byteLength(ascii)), { diff: ascii, truncated: false });
  const multibyte = '€€€';
  assert.deepEqual(truncateDiff(multibyte, 9), { diff: multibyte, truncated: false });
  // One byte under the cap forces truncation with no partial character kept.
  const short = truncateDiff(multibyte, 8);
  assert.equal(short.truncated, true);
  assert.equal(short.diff.split('\n... (diff truncated')[0] ?? '', '€€');
});

test('countDiffFiles only counts lines that start with the diff header', () => {
  const diff = [
    'diff --git a/one.txt b/one.txt',
    ' text diff --git a/not.txt b/not.txt',
    'diff --git',
    '+diff --git a/added.txt b/added.txt',
    'diff --git a/two.txt b/two.txt',
  ].join('\n');
  assert.equal(countDiffFiles(diff), 2);
  assert.equal(countDiffFiles(''), 0);
});

test('git repositories return real git diff (clean, modified, staged)', (t) => {
  if (!gitAvailable()) {
    t.skip('git is not installed');
    return;
  }
  const dir = makeTempDir();
  try {
    git(dir, ['init', '-q']);
    git(dir, ['config', 'user.email', 'test@pocketagent.local']);
    git(dir, ['config', 'user.name', 'PocketAgent Test']);
    git(dir, ['config', 'commit.gpgsign', 'false']);
    fs.writeFileSync(path.join(dir, 'hello.txt'), 'first line\n');
    git(dir, ['add', '.']);
    git(dir, ['commit', '-q', '-m', 'init']);

    assert.equal(isGitRepo(dir), true);
    const clean = getGitDiff(dir);
    assert.ok(clean);
    assert.equal(clean.source, 'git');
    assert.equal(clean.isRepo, true);
    assert.equal(clean.diff, '');
    assert.equal(clean.filesChanged, 0);

    fs.writeFileSync(path.join(dir, 'hello.txt'), 'first line\nsecond line\n');
    const modified = getGitDiff(dir);
    assert.ok(modified);
    assert.equal(modified.source, 'git');
    assert.equal(modified.filesChanged, 1);
    assert.equal(modified.truncated, false);
    assert.ok(modified.diff.includes('diff --git a/hello.txt b/hello.txt'));
    assert.ok(modified.diff.includes('\n+second line\n'));
    assert.ok(modified.diff.includes('\n-first line\n') === false);

    // Staged changes are included too (git diff HEAD compares against HEAD).
    git(dir, ['add', 'hello.txt']);
    const staged = getGitDiff(dir);
    assert.ok(staged);
    assert.equal(staged.filesChanged, 1);
    assert.ok(staged.diff.includes('\n+second line\n'));

    const viaCwd = getDiffForCwd(dir);
    assert.equal(viaCwd.source, 'git');
    assert.equal(viaCwd.filesChanged, 1);
  } finally {
    rmDir(dir);
  }
});

test('unborn repositories still produce a diff for staged files', (t) => {
  if (!gitAvailable()) {
    t.skip('git is not installed');
    return;
  }
  const dir = makeTempDir();
  try {
    git(dir, ['init', '-q']);
    fs.writeFileSync(path.join(dir, 'new-file.txt'), 'brand new\n');
    git(dir, ['add', 'new-file.txt']);
    const diff = getGitDiff(dir);
    assert.ok(diff);
    assert.equal(diff.source, 'git');
    assert.ok(diff.diff.includes('new-file.txt'));
    assert.ok(diff.diff.includes('+brand new'));
  } finally {
    rmDir(dir);
  }
});

test('truncateDiff prefers a line boundary and handles exact emoji caps and tiny caps', () => {
  // A cap that lands just after a newline drops that trailing newline before the marker.
  const lines = truncateDiff('abc\ndefgh', 4);
  assert.equal(lines.truncated, true);
  assert.equal(lines.diff, 'abc\n... (diff truncated by pocketagent at 0 KB)\n');
  // Two complete 4-byte emoji fit in 8 bytes; the cut keeps both whole.
  const two = truncateDiff('😀😀😀', 8);
  assert.equal(two.truncated, true);
  assert.equal(two.diff.split('\n... (diff truncated')[0], '😀😀');
  // A cap inside the very first multi-byte character keeps no partial bytes.
  assert.equal(truncateDiff('€€', 1).diff, '\n... (diff truncated by pocketagent at 0 KB)\n');
  // A zero-byte cap still returns the truncation marker, not the input.
  const zero = truncateDiff('abc', 0);
  assert.equal(zero.truncated, true);
  assert.equal(zero.diff, '\n... (diff truncated by pocketagent at 0 KB)\n');
});
