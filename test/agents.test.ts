import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWindowsCommandLine,
  parseCommandLine,
  quoteWindowsArg,
  resolveAgentProfile,
} from '../src/agents.js';
import { PocketAgentError } from '../src/errors.js';

test('parseCommandLine splits tokens, quotes and escapes', () => {
  assert.deepEqual(parseCommandLine('claude -p --flag value'), ['claude', '-p', '--flag', 'value']);
  assert.deepEqual(parseCommandLine('node "C:\\my dir\\bot.mjs" --name \'a b\''), [
    'node',
    'C:\\my dir\\bot.mjs',
    '--name',
    'a b',
  ]);
  assert.deepEqual(parseCommandLine('node C:\\dev\\bot.mjs --x'), ['node', 'C:\\dev\\bot.mjs', '--x']);
  assert.deepEqual(parseCommandLine('tool a\\ b "say \\"hi\\""'), ['tool', 'a b', 'say "hi"']);
  assert.deepEqual(parseCommandLine('  spaced   out  '), ['spaced', 'out']);
  assert.deepEqual(parseCommandLine('""'), ['']);
  assert.deepEqual(parseCommandLine(''), []);
  assert.throws(
    () => parseCommandLine('bot "unterminated'),
    (err: unknown) => err instanceof PocketAgentError && err.code === 'invalid_agent',
  );
});

test('quoteWindowsArg and buildWindowsCommandLine quote every argument', () => {
  assert.equal(quoteWindowsArg('claude'), '"claude"');
  assert.equal(quoteWindowsArg('a b'), '"a b"');
  assert.equal(quoteWindowsArg('say "hi"'), '"say \\"hi\\""');
  assert.equal(quoteWindowsArg('dir\\'), '"dir\\\\"');
  assert.equal(
    buildWindowsCommandLine('node', ['C:\\my dir\\bot.mjs', '--flag']),
    '"node" "C:\\my dir\\bot.mjs" "--flag"',
  );
});

test('resolveAgentProfile maps known agents and echo alias', () => {
  const sim = resolveAgentProfile('sim');
  assert.equal(sim.kind, 'sim');
  assert.equal(sim.mode, 'sim');
  assert.equal(sim.label, 'sim');

  const echo = resolveAgentProfile('echo');
  assert.equal(echo.kind, 'sim');
  assert.equal(echo.spec, 'sim');

  const claude = resolveAgentProfile('Claude');
  assert.equal(claude.kind, 'claude');
  assert.equal(claude.command, 'claude');
  assert.deepEqual(claude.args, ['-p', '--permission-mode', 'acceptEdits']);
  assert.equal(claude.mode, 'stdin-oneshot');

  const codex = resolveAgentProfile('codex');
  assert.equal(codex.kind, 'codex');
  assert.equal(codex.mode, 'stdin-oneshot');
  assert.deepEqual(codex.args, ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-']);

  const opencode = resolveAgentProfile('opencode');
  assert.equal(opencode.kind, 'opencode');
  assert.equal(opencode.mode, 'arg-oneshot');
  assert.deepEqual(opencode.args, ['run', '--auto', '{prompt}']);

  const gemini = resolveAgentProfile('gemini');
  assert.equal(gemini.kind, 'gemini');
  assert.equal(gemini.mode, 'arg-oneshot');
  assert.deepEqual(gemini.args, ['--output-format', 'text', '--approval-mode', 'auto_edit', '--skip-trust', '-p', '{prompt}']);
});

test('resolveAgentProfile treats other specs as custom interactive or arg-oneshot', () => {
  const interactive = resolveAgentProfile('my-agent --fast "two words"');
  assert.equal(interactive.kind, 'custom');
  assert.equal(interactive.mode, 'interactive');
  assert.equal(interactive.label, 'my-agent');
  assert.equal(interactive.command, 'my-agent');
  assert.deepEqual(interactive.args, ['--fast', 'two words']);

  const argMode = resolveAgentProfile('opencode run {prompt}');
  assert.equal(argMode.kind, 'custom');
  assert.equal(argMode.mode, 'arg-oneshot');
  assert.equal(argMode.label, 'opencode');

  const argModeQuoted = resolveAgentProfile('node bot.mjs --prompt="{prompt}"');
  assert.equal(argModeQuoted.mode, 'arg-oneshot');
  assert.deepEqual(argModeQuoted.args, ['bot.mjs', '--prompt={prompt}']);

  const fallback = resolveAgentProfile(undefined, 'echo');
  assert.equal(fallback.kind, 'sim');

  const defaultCustom = resolveAgentProfile(undefined, 'line-bot --x');
  assert.equal(defaultCustom.kind, 'custom');
  assert.equal(defaultCustom.command, 'line-bot');

  assert.throws(
    () => resolveAgentProfile('"bad quote'),
    (err: unknown) => err instanceof PocketAgentError && err.statusCode === 400,
  );
});

test('resolveAgentProfile does not treat Object.prototype names as known agents', () => {
  const ctor = resolveAgentProfile('constructor');
  assert.equal(ctor.kind, 'custom');
  assert.equal(ctor.command, 'constructor');
  assert.equal(ctor.mode, 'interactive');
  assert.equal(ctor.label, 'constructor');

  const proto = resolveAgentProfile('__proto__');
  assert.equal(proto.kind, 'custom');
  assert.equal(proto.command, '__proto__');
  assert.equal(proto.mode, 'interactive');
  assert.equal(proto.label, '__proto__');
});
