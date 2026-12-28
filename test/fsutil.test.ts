import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  dirnameSafe,
  ensureDir,
  isDirectory,
  readJsonFileSync,
  safeUnlink,
  writeFileAtomicSync,
} from '../src/fsutil.js';

function tempDir(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pocketagent-fsutil-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('writeFileAtomicSync writes strings and buffers and leaves no temp files behind', (t) => {
  const dir = tempDir(t);
  const textFile = path.join(dir, 'state.json');
  writeFileAtomicSync(textFile, '{"ok":true}\n');
  assert.equal(fs.readFileSync(textFile, 'utf8'), '{"ok":true}\n');

  const binFile = path.join(dir, 'blob.bin');
  const payload = Buffer.from([0x00, 0xff, 0x10, 0x80]);
  writeFileAtomicSync(binFile, payload);
  assert.deepEqual(fs.readFileSync(binFile), payload);

  assert.deepEqual(fs.readdirSync(dir).sort(), ['blob.bin', 'state.json']);
});

test('writeFileAtomicSync replaces an existing file with shorter content', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'record.txt');
  writeFileAtomicSync(file, 'first version that is fairly long');
  writeFileAtomicSync(file, 'short');
  assert.equal(fs.readFileSync(file, 'utf8'), 'short');
  assert.deepEqual(fs.readdirSync(dir), ['record.txt']);
});

test('writeFileAtomicSync removes its temp file when the target cannot be written', (t) => {
  const dir = tempDir(t);
  // A directory at the destination makes rename fail and the direct write fail too.
  const target = path.join(dir, 'occupied');
  fs.mkdirSync(target);
  assert.throws(() => writeFileAtomicSync(target, 'data'));
  assert.ok(fs.statSync(target).isDirectory(), 'the existing directory must be left untouched');
  assert.deepEqual(fs.readdirSync(dir), ['occupied'], 'no .tmp file may be left behind');
});

test('writeFileAtomicSync keeps the requested mode when the atomic rename fails', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'server.json');
  const originalRename = fs.renameSync;
  (fs as unknown as { renameSync: typeof fs.renameSync }).renameSync = (() => {
    const error = new Error('EPERM: simulated sharing violation') as NodeJS.ErrnoException;
    error.code = 'EPERM';
    throw error;
  }) as typeof fs.renameSync;
  try {
    writeFileAtomicSync(file, '{"token":"secret"}\n', 0o600);
  } finally {
    (fs as unknown as { renameSync: typeof fs.renameSync }).renameSync = originalRename;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), '{"token":"secret"}\n');
  assert.deepEqual(fs.readdirSync(dir), ['server.json'], 'no .tmp file may be left behind');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'fallback write must not widen permissions');
  }
});

test('readJsonFileSync parses valid JSON and returns null for missing or corrupt files', (t) => {
  const dir = tempDir(t);
  const good = path.join(dir, 'good.json');
  fs.writeFileSync(good, '{"a":[1,2,3],"b":"ok"}', 'utf8');
  assert.deepEqual(readJsonFileSync(good), { a: [1, 2, 3], b: 'ok' });

  assert.equal(readJsonFileSync(path.join(dir, 'missing.json')), null);

  const corrupt = path.join(dir, 'corrupt.json');
  fs.writeFileSync(corrupt, '{"a":', 'utf8');
  assert.equal(readJsonFileSync(corrupt), null);

  const empty = path.join(dir, 'empty.json');
  fs.writeFileSync(empty, '', 'utf8');
  assert.equal(readJsonFileSync(empty), null);
});

test('safeUnlink removes files and ignores missing paths', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'remove-me.txt');
  fs.writeFileSync(file, 'x');
  safeUnlink(file);
  assert.equal(fs.existsSync(file), false);

  assert.doesNotThrow(() => safeUnlink(file));
  assert.doesNotThrow(() => safeUnlink(path.join(dir, 'never-existed.txt')));
});

test('ensureDir creates nested directories and is idempotent', (t) => {
  const dir = tempDir(t);
  const nested = path.join(dir, 'a', 'b', 'c');
  ensureDir(nested);
  assert.ok(fs.statSync(nested).isDirectory());
  assert.doesNotThrow(() => ensureDir(nested));
  assert.ok(isDirectory(nested));
});

test('isDirectory is false for files and missing paths', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'plain.txt');
  fs.writeFileSync(file, 'x');
  assert.equal(isDirectory(file), false);
  assert.equal(isDirectory(path.join(dir, 'nope')), false);
  assert.equal(isDirectory(dir), true);
});

test('dirnameSafe returns the parent directory of a file path', () => {
  const file = path.join('some', 'nested', 'dir', 'file.txt');
  assert.equal(dirnameSafe(file), path.join('some', 'nested', 'dir'));
  assert.equal(dirnameSafe(path.join('root.txt')), '.');
});

test('writeFileAtomicSync rethrows the original error when both the rename and the fallback write fail', (t) => {
  const dir = tempDir(t);
  const missingParent = path.join(dir, 'no-such-dir');
  const target = path.join(missingParent, 'state.json');

  assert.throws(
    () => writeFileAtomicSync(target, 'payload', 0o600),
    (err: NodeJS.ErrnoException) => err.code === 'ENOENT',
    'the first failure (temp write) must surface, not the fallback failure',
  );
  // Neither the fallback file nor a stray temp file may be left behind.
  assert.equal(fs.existsSync(missingParent), false);
  assert.deepEqual(fs.readdirSync(dir), []);
});
