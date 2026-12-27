import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  STATE_DIR_NAME,
  expandHome,
  findStateDir,
  readServerState,
  removeServerState,
  serverStatePath,
  writeServerState,
  type ServerState,
} from '../src/state.js';
import { makeTempDir, rmDir } from './helpers.js';

function sampleState(overrides: Partial<ServerState> = {}): ServerState {
  return {
    name: 'pocketagent',
    version: '0.1.0',
    pid: 4242,
    host: '127.0.0.1',
    port: 8765,
    token: 'state-test-token',
    localUrl: 'http://127.0.0.1:8765',
    primaryUrl: 'http://127.0.0.1:8765/?token=state-test-token',
    urls: ['http://127.0.0.1:8765/?token=state-test-token'],
    startedAt: 1_700_000_000_000,
    agent: 'sim',
    ...overrides,
  };
}

test('expandHome expands a leading ~ and ~/ or ~\\ only', () => {
  const home = os.homedir();
  assert.equal(expandHome('~'), home);
  assert.equal(expandHome('~/projects/app'), path.join(home, 'projects', 'app'));
  assert.equal(expandHome('~\\projects\\app'), path.join(home, 'projects', 'app'));
  assert.equal(expandHome('~someone/app'), '~someone/app');
  assert.equal(expandHome('./local/dir'), './local/dir');
  assert.equal(expandHome(''), '');
});

test('findStateDir walks up to the nearest existing .pocketagent directory', (t) => {
  const root = makeTempDir();
  t.after(() => rmDir(root));
  const stateDir = path.join(root, STATE_DIR_NAME);
  fs.mkdirSync(stateDir);
  const nested = path.join(root, 'a', 'b', 'c');
  fs.mkdirSync(nested, { recursive: true });

  assert.equal(findStateDir(nested), stateDir);
  assert.equal(findStateDir(root), stateDir);

  // A regular file with the same name is not a state directory; the walk keeps going.
  const other = path.join(root, 'other');
  fs.mkdirSync(path.join(other, 'deep'), { recursive: true });
  fs.writeFileSync(path.join(other, STATE_DIR_NAME), 'not a directory');
  assert.equal(findStateDir(path.join(other, 'deep')), path.join(root, STATE_DIR_NAME));
});

test('findStateDir falls back to a .pocketagent path under the starting directory', (t) => {
  const root = makeTempDir();
  t.after(() => rmDir(root));
  const nested = path.join(root, 'one', 'two');
  fs.mkdirSync(nested, { recursive: true });

  // No .pocketagent exists in the temp tree or any parent of it.
  assert.equal(findStateDir(nested), path.join(nested, STATE_DIR_NAME));
});

test('writeServerState writes readable JSON and creates the state directory', (t) => {
  const root = makeTempDir();
  t.after(() => rmDir(root));
  const stateDir = path.join(root, 'nested', 'state');
  const state = sampleState();

  const file = writeServerState(stateDir, state);
  assert.equal(file, serverStatePath(stateDir));
  assert.equal(file, path.join(path.resolve(stateDir), 'server.json'));

  const raw = fs.readFileSync(file, 'utf8');
  assert.equal(raw, `${JSON.stringify(state, null, 2)}\n`);
  assert.deepEqual(readServerState(stateDir), state);

  // Overwriting keeps a single file with the new contents.
  const updated = sampleState({ port: 9000, agent: 'claude' });
  writeServerState(stateDir, updated);
  assert.deepEqual(fs.readdirSync(stateDir), ['server.json']);
  assert.deepEqual(readServerState(stateDir), updated);
});

test('readServerState returns null for missing, corrupt or incomplete state files', (t) => {
  const root = makeTempDir();
  t.after(() => rmDir(root));
  assert.equal(readServerState(path.join(root, 'does-not-exist')), null);

  const stateDir = path.join(root, 'state');
  fs.mkdirSync(stateDir);
  const file = serverStatePath(stateDir);

  fs.writeFileSync(file, '{"token":', 'utf8');
  assert.equal(readServerState(stateDir), null);

  fs.writeFileSync(file, JSON.stringify({ port: 8765 }), 'utf8');
  assert.equal(readServerState(stateDir), null);

  fs.writeFileSync(file, JSON.stringify({ token: 'abc', port: '8765' }), 'utf8');
  assert.equal(readServerState(stateDir), null);

  // Empty/blank tokens and ports that cannot form a reachable URL are rejected too.
  fs.writeFileSync(file, JSON.stringify({ token: '', port: 8765 }), 'utf8');
  assert.equal(readServerState(stateDir), null);

  fs.writeFileSync(file, JSON.stringify({ token: '   ', port: 8765 }), 'utf8');
  assert.equal(readServerState(stateDir), null);

  for (const port of [0, -1, 70000, 8765.5]) {
    fs.writeFileSync(file, JSON.stringify({ token: 'abc', port }), 'utf8');
    assert.equal(readServerState(stateDir), null, `port ${port} must be rejected`);
  }

  // Boundary ports are valid TCP ports and should still load.
  for (const port of [1, 65535]) {
    fs.writeFileSync(file, JSON.stringify({ token: 'abc', port }), 'utf8');
    assert.equal(readServerState(stateDir)?.port, port);
  }

  fs.writeFileSync(file, 'null', 'utf8');
  assert.equal(readServerState(stateDir), null);
});

test('removeServerState only unlinks state that matches the pid and token', (t) => {
  const root = makeTempDir();
  t.after(() => rmDir(root));
  const stateDir = path.join(root, 'state');
  const file = writeServerState(stateDir, sampleState());

  assert.equal(removeServerState(stateDir, 9999), false);
  assert.equal(removeServerState(stateDir, 4242, 'another-token'), false);
  assert.equal(fs.existsSync(file), true, 'non-matching calls must leave server.json in place');

  assert.equal(removeServerState(stateDir, 4242, 'state-test-token'), true);
  assert.equal(fs.existsSync(file), false);
  assert.equal(removeServerState(stateDir, 4242, 'state-test-token'), false);
});
