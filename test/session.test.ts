import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { stripAnsi } from '../src/ansi.js';
import { PocketAgentError, SessionNotFoundError } from '../src/errors.js';
import { SessionManager, type SessionManagerOptions } from '../src/manager.js';
import type { OutputLine, SessionSnapshot } from '../src/types.js';
import { makeTempDir, rmDir, sleep, waitFor } from './helpers.js';

function simManager(dir: string, overrides: Partial<SessionManagerOptions> = {}): SessionManager {
  return new SessionManager({
    stateDir: path.join(dir, '.pocketagent'),
    defaultCwd: dir,
    simDelayMs: 1,
    ...overrides,
  });
}

const BOT_SOURCE = [
  "import readline from 'node:readline';",
  "const rl = readline.createInterface({ input: process.stdin });",
  "console.log('BOT READY \\x1b[32mgreen\\x1b[0m');",
  "process.stderr.write('bot stderr line\\n');",
  "rl.on('line', (line) => {",
  "  const text = line.trim();",
  "  if (text === 'exit') process.exit(0);",
  "  console.log('ECHO ' + text);",
  "  process.stdout.write('PARTIAL');",
  "  setTimeout(() => { process.stdout.write('-tail\\n'); console.log('DONE ' + text.toUpperCase()); }, 20);",
  "});",
  "process.on('SIGTERM', () => process.exit(0));",
].join('\n');

const ARG_BOT_SOURCE = [
  "const prompt = process.argv[2] ?? '';",
  "console.log('ARG GOT: ' + prompt);",
  "console.error('arg stderr line');",
].join('\n');

function nodeSpec(scriptPath: string, extra = ''): string {
  return `"${process.execPath}" "${scriptPath}"${extra ? ` ${extra}` : ''}`;
}

test('sim session: create, prompt, incremental stream, ANSI HTML, state and persistence', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir);
  try {
    const session = mgr.createSession({ name: 'Fix the greeting' });
    assert.equal(session.agent, 'sim');
    assert.equal(session.agentLabel, 'sim');
    assert.equal(session.status, 'idle');
    assert.equal(session.name, 'Fix the greeting');
    assert.equal(session.cwd, path.resolve(dir));
    assert.equal(session.running, false);
    assert.equal(session.queueLength, 0);
    assert.equal(session.exitCode, null);
    assert.match(session.id, /^[0-9a-f]{10}$/);

    const sessionsDir = path.join(dir, '.pocketagent', 'sessions');
    const metaPath = path.join(sessionsDir, `${session.id}.json`);
    const logPath = path.join(sessionsDir, `${session.id}.jsonl`);
    assert.ok(fs.existsSync(metaPath), 'meta file is written at create');
    assert.ok(fs.existsSync(logPath), 'log file is created at create');

    const lines: OutputLine[] = [];
    const states: SessionSnapshot[] = [];
    const unsubscribe = mgr.subscribe(session.id, (event) => {
      if (event.type === 'line') lines.push(event.line);
      else if (event.type === 'state') states.push(event.session);
    });
    assert.ok(unsubscribe);

    const result = mgr.prompt(session.id, '  Fix the greeting  ');
    assert.equal(result.position, 0);
    assert.equal(result.queued, 0);
    assert.equal(result.session.status, 'working');
    assert.match(result.promptId, /^p_[0-9a-f]{8}$/);

    // Output arrives incrementally while the sim agent is still working.
    await waitFor(() => lines.length >= 2, 3000, 5, 'first streamed lines');
    assert.equal(mgr.getSession(session.id)?.status, 'working');

    await waitFor(() => mgr.getSession(session.id)?.status === 'idle', 8000, 10, 'sim prompt completion');
    const detail = mgr.detail(session.id);
    assert.ok(detail);
    assert.equal(detail.session.status, 'idle');
    assert.equal(detail.session.promptCount, 1);
    assert.equal(detail.session.queueLength, 0);
    assert.equal(detail.session.exitCode, null);
    assert.equal(detail.lines.length, 18, '1 prompt line + 17 scripted lines');
    assert.equal(lines.length, detail.lines.length, 'every line was pushed to subscribers');

    const promptLine = detail.lines[0]!;
    assert.equal(promptLine.seq, 1);
    assert.equal(promptLine.stream, 'prompt');
    assert.equal(promptLine.text, 'Fix the greeting');
    assert.equal(promptLine.promptId, result.promptId);
    assert.equal(promptLine.html, undefined);

    const output = detail.lines.slice(1);
    assert.ok(output.every((line) => line.stream === 'stdout'));
    assert.ok(output.every((line) => typeof line.html === 'string' && line.html.includes('<span style=')));
    assert.ok(output.every((line) => line.text.includes('\x1b[')), 'raw ANSI is kept when stripAnsi is off');
    assert.equal(output[0]!.html!.startsWith('<span style="opacity:.65">'), true);
    assert.ok(output.some((line) => stripAnsi(line.text).includes('Reading prompt: "Fix the greeting"')));
    assert.ok(output.some((line) => stripAnsi(line.text).includes('Done')));
    assert.deepEqual(detail.lines.map((line) => line.seq), Array.from({ length: 18 }, (_, i) => i + 1));

    assert.deepEqual(
      states.map((s) => s.status).filter((s, i, arr) => i === 0 || arr[i - 1] !== s),
      ['working', 'idle'],
    );

    assert.ok(fs.existsSync(path.join(sessionsDir, `${session.id}.diff`)), 'sim wrote a fake diff artifact');
    assert.ok(fs.readFileSync(path.join(sessionsDir, `${session.id}.diff`), 'utf8').includes('diff --git'));

    // Metadata persisted at create is refreshed with promptCount/status.
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
    assert.equal(meta.id, session.id);
    assert.equal(meta.status, 'idle');
    assert.equal(meta.promptCount, 1);
    assert.equal(meta.name, 'Fix the greeting');

    const logLines = fs
      .readFileSync(logPath, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as OutputLine);
    assert.equal(logLines.length, 18);
    assert.equal(logLines[0]!.text, 'Fix the greeting');
    assert.equal(logLines[5]!.html, detail.lines[5]!.html);
    unsubscribe?.();
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('ring buffer keeps the newest N lines while the log keeps everything', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, { maxBufferLines: 5 });
  try {
    const session = mgr.createSession();
    mgr.prompt(session.id, 'trim test');
    await waitFor(() => mgr.getSession(session.id)?.status === 'idle' && mgr.getSession(session.id)?.promptCount === 1);

    const detail = mgr.detail(session.id)!;
    assert.equal(detail.lines.length, 5);
    assert.deepEqual(detail.lines.map((line) => line.seq), [14, 15, 16, 17, 18]);
    assert.deepEqual(mgr.linesSince(session.id, 15)!.map((line) => line.seq), [16, 17, 18]);
    assert.equal(mgr.linesSince(session.id, 18)!.length, 0);
    assert.deepEqual(mgr.detail(session.id, 16)!.lines.map((line) => line.seq), [17, 18]);

    const logFile = path.join(dir, '.pocketagent', 'sessions', `${session.id}.jsonl`);
    const logLines = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
    assert.equal(logLines.length, 18, 'full history stays in the persisted log');
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('sequential prompt queue preserves FIFO order and reports positions', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, { simDelayMs: 2 });
  try {
    const session = mgr.createSession();
    const r1 = mgr.prompt(session.id, 'one');
    const r2 = mgr.prompt(session.id, 'two');
    const r3 = mgr.prompt(session.id, 'three');

    assert.equal(r1.position, 0);
    assert.equal(r1.queued, 0);
    assert.equal(r2.position, 1);
    assert.equal(r2.queued, 1);
    assert.equal(r3.position, 2);
    assert.equal(r3.queued, 2);
    assert.equal(r3.session.queueLength, 2);
    assert.equal(r3.session.status, 'working');

    await waitFor(
      () => mgr.getSession(session.id)?.status === 'idle' && mgr.getSession(session.id)?.promptCount === 3,
      10000,
      10,
      'three queued prompts to finish',
    );
    const lines = mgr.detail(session.id)!.lines;
    const promptLines = lines.filter((line) => line.stream === 'prompt');
    assert.deepEqual(promptLines.map((line) => line.text), ['one', 'two', 'three']);
    assert.deepEqual(promptLines.map((line) => line.promptId), [r1.promptId, r2.promptId, r3.promptId]);
    assert.equal(lines.filter((line) => line.stream !== 'prompt' && stripAnsi(line.text).includes('✔ Done')).length, 3);

    const idxDone1 = lines.findIndex((line) => line.stream === 'stdout' && stripAnsi(line.text).includes('✔ Done'));
    const idxPrompt2 = lines.findIndex((line) => line.stream === 'prompt' && line.text === 'two');
    const idxPrompt3 = lines.findIndex((line) => line.stream === 'prompt' && line.text === 'three');
    assert.ok(idxPrompt2 > idxDone1, 'second prompt starts only after the first completes');
    assert.ok(idxPrompt3 > idxPrompt2);
    assert.equal(lines.length, 3 * 18);
    assert.equal(mgr.getSession(session.id)!.queueLength, 0);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('stop clears the queue, halts output and allows resuming with a new prompt', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, { simDelayMs: 15 });
  try {
    const session = mgr.createSession();
    mgr.prompt(session.id, 'first');
    mgr.prompt(session.id, 'second');
    mgr.prompt(session.id, 'third');
    await waitFor(() => (mgr.detail(session.id)?.lines.length ?? 0) >= 3, 3000, 5, 'sim output to start');

    const stopped = await mgr.stopSession(session.id);
    assert.equal(stopped.killed, false);
    assert.equal(stopped.cleared, 2);
    assert.equal(stopped.session.status, 'stopped');
    assert.equal(stopped.session.queueLength, 0);

    const afterStop = mgr.detail(session.id)!;
    const lastLine = afterStop.lines[afterStop.lines.length - 1]!;
    assert.equal(lastLine.stream, 'system');
    assert.ok(stripAnsi(lastLine.text).includes('Stopped by user'));

    const countAtStop = afterStop.lines.length;
    await sleep(120);
    assert.equal(mgr.detail(session.id)!.lines.length, countAtStop, 'no output leaks after stop');
    assert.equal(mgr.getSession(session.id)!.status, 'stopped');
    assert.equal(mgr.getSession(session.id)!.promptCount, 1);

    const resumed = mgr.prompt(session.id, 'after stop');
    assert.equal(resumed.position, 0);
    assert.equal(resumed.session.status, 'working');
    await waitFor(
      () => mgr.getSession(session.id)?.status === 'idle' && mgr.getSession(session.id)?.promptCount === 2,
      8000,
      10,
      'resumed sim prompt',
    );
    const lines = mgr.detail(session.id)!.lines;
    assert.deepEqual(
      lines.filter((line) => line.stream === 'prompt').map((line) => line.text),
      ['first', 'after stop'],
    );
    assert.equal(lines.filter((line) => line.stream !== 'prompt' && stripAnsi(line.text).includes('✔ Done')).length, 1);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('multiple sessions run concurrently and independently', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, { simDelayMs: 4 });
  try {
    const a = mgr.createSession({ name: 'A' });
    const b = mgr.createSession({ name: 'B', agent: 'echo' });
    assert.equal(b.agent, 'sim');
    assert.notEqual(a.id, b.id);
    assert.equal(mgr.listSessions().length, 2);

    mgr.prompt(a.id, 'alpha task');
    mgr.prompt(b.id, 'beta task');
    assert.equal(mgr.getSession(a.id)!.status, 'working');
    assert.equal(mgr.getSession(b.id)!.status, 'working');
    await waitFor(
      () =>
        mgr.getSession(a.id)?.status === 'idle' &&
        mgr.getSession(b.id)?.status === 'idle' &&
        (mgr.getSession(a.id)?.promptCount ?? 0) === 1 &&
        (mgr.getSession(b.id)?.promptCount ?? 0) === 1,
      8000,
      10,
      'both sessions to finish',
    );
    const detailA = mgr.detail(a.id)!;
    const detailB = mgr.detail(b.id)!;
    assert.ok(detailA.lines.some((line) => line.stream === 'stdout' && stripAnsi(line.text).includes('alpha task')));
    assert.ok(detailB.lines.some((line) => line.stream === 'stdout' && stripAnsi(line.text).includes('beta task')));
    assert.ok(!detailA.lines.some((line) => line.stream !== 'prompt' && stripAnsi(line.text).includes('beta task')));
    assert.equal(detailA.lines.length, 18);
    assert.equal(detailB.lines.length, 18);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('sessions persist across manager restarts and sequence numbers continue', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const mgr1 = simManager(dir, { stateDir });
  const session = mgr1.createSession({ name: 'persisted', agent: 'sim' });
  mgr1.prompt(session.id, 'remember me');
  await waitFor(() => mgr1.getSession(session.id)?.status === 'idle' && mgr1.getSession(session.id)?.promptCount === 1);
  const before = mgr1.detail(session.id)!;
  await mgr1.close();

  const mgr2 = simManager(dir, { stateDir });
  try {
    const loaded = mgr2.getSession(session.id);
    assert.ok(loaded, 'session is reloaded from .pocketagent/sessions');
    assert.equal(loaded.name, 'persisted');
    assert.equal(loaded.status, 'idle');
    assert.equal(loaded.promptCount, 1);
    assert.equal(loaded.running, false);
    assert.equal(loaded.queueLength, 0);

    const after = mgr2.detail(session.id)!;
    assert.equal(after.lines.length, before.lines.length);
    assert.deepEqual(after.lines.map((line) => line.seq), before.lines.map((line) => line.seq));
    assert.equal(after.lines[0]!.text, 'remember me');
    assert.equal(after.lines[1]!.html, before.lines[1]!.html);

    const second = mgr2.prompt(session.id, 'second run');
    assert.equal(second.position, 0);
    await waitFor(
      () => mgr2.getSession(session.id)?.status === 'idle' && mgr2.getSession(session.id)?.promptCount === 2,
      8000,
      10,
      'second persisted run',
    );
    const final = mgr2.detail(session.id)!;
    assert.equal(final.lines.length, 36);
    assert.equal(final.lines[17]!.seq, 18);
    assert.equal(final.lines[18]!.stream, 'prompt');
    assert.equal(final.lines[18]!.text, 'second run');
    assert.equal(final.lines[18]!.seq, 19);
    assert.equal(final.lines[35]!.seq, 36);

    // A session stopped in a previous run stays stopped after reload.
    await mgr2.stopSession(session.id);
  } finally {
    await mgr2.close();
  }

  const mgr3 = simManager(dir, { stateDir });
  try {
    assert.equal(mgr3.getSession(session.id)!.status, 'stopped');
  } finally {
    await mgr3.close();
    rmDir(dir);
  }
});

test('stripAnsi sessions emit plain text without HTML spans', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, { simDelayMs: 0 });
  try {
    const session = mgr.createSession({ stripAnsi: true });
    assert.equal(session.stripAnsi, true);
    mgr.prompt(session.id, 'plain please');
    await waitFor(() => mgr.getSession(session.id)?.status === 'idle' && mgr.getSession(session.id)?.promptCount === 1);
    const lines = mgr.detail(session.id)!.lines.filter((line) => line.stream === 'stdout');
    assert.equal(lines.length, 17);
    assert.ok(lines.every((line) => !line.text.includes('\x1b') && line.html === undefined));
    assert.ok(lines.some((line) => line.text.includes('Done')));
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('invalid inputs are rejected with typed errors', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, { simDelayMs: 0 });
  try {
    assert.throws(
      () => mgr.createSession({ cwd: path.join(dir, 'does-not-exist') }),
      (err: unknown) => err instanceof PocketAgentError && err.code === 'invalid_cwd' && err.statusCode === 400,
    );
    const filePath = path.join(dir, 'a-file.txt');
    fs.writeFileSync(filePath, 'x');
    assert.throws(
      () => mgr.createSession({ cwd: filePath }),
      (err: unknown) => err instanceof PocketAgentError && err.code === 'invalid_cwd',
    );
    assert.throws(
      () => mgr.createSession({ agent: 'bot "unterminated' }),
      (err: unknown) => err instanceof PocketAgentError && err.code === 'invalid_agent',
    );

    const session = mgr.createSession();
    for (const bad of ['', '   ', '\n\t', 42, null, undefined, { text: 'x' }]) {
      assert.throws(
        () => mgr.prompt(session.id, bad),
        (err: unknown) => err instanceof PocketAgentError && err.code === 'invalid_prompt' && err.statusCode === 400,
      );
    }
    assert.throws(
      () => mgr.prompt(session.id, 'x'.repeat(32_001)),
      (err: unknown) => err instanceof PocketAgentError && err.code === 'prompt_too_long' && err.statusCode === 413,
    );
    assert.throws(() => mgr.prompt('missing-id', 'hello'), SessionNotFoundError);
    assert.equal(mgr.detail('missing-id'), null);
    assert.equal(mgr.linesSince('missing-id'), null);
    assert.equal(mgr.getSession('missing-id'), undefined);
    assert.equal(mgr.subscribe('missing-id', () => {}), null);
    await assert.rejects(() => mgr.stopSession('missing-id'), SessionNotFoundError);
    assert.equal(await mgr.deleteSession('missing-id'), false);

    // Custom labels and relative cwd resolution.
    const relative = mgr.createSession({ cwd: '.', name: '   spaced\u0000 name   ', agent: '  echo  ' });
    assert.equal(relative.cwd, path.resolve(dir));
    assert.equal(relative.name, 'spaced name');
    assert.equal(relative.agent, 'sim');

    // Default name contains the agent label and a clock time.
    const unnamed = mgr.createSession();
    assert.match(unnamed.name, /^sim · \d{2}:\d{2}$/);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('interrupted working sessions recover as exited on next load', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const sessionsDir = path.join(stateDir, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  fs.writeFileSync(
    path.join(sessionsDir, 'crashed001.json'),
    JSON.stringify({
      version: 1,
      id: 'crashed001',
      name: 'Interrupted',
      cwd: dir,
      agent: 'sim',
      agentSpec: 'sim',
      status: 'working',
      started: Date.now() - 5000,
      lastActivity: Date.now() - 1000,
      exitCode: null,
      stripAnsi: false,
      promptCount: 1,
    }),
  );
  fs.writeFileSync(
    path.join(sessionsDir, 'crashed001.jsonl'),
    `${JSON.stringify({ seq: 1, ts: Date.now() - 2000, stream: 'prompt', text: 'long task' })}\n`,
  );
  fs.writeFileSync(path.join(sessionsDir, 'broken.json'), '{not json');

  const mgr = new SessionManager({ stateDir, defaultCwd: dir, simDelayMs: 0 });
  try {
    const loaded = mgr.getSession('crashed001');
    assert.ok(loaded);
    assert.equal(loaded.status, 'exited');
    const detail = mgr.detail('crashed001')!;
    assert.equal(detail.lines.length, 2);
    assert.equal(detail.lines[0]!.text, 'long task');
    assert.equal(detail.lines[1]!.stream, 'system');
    assert.ok(detail.lines[1]!.text.includes('Server restarted'));
    assert.equal(mgr.getSession('broken'), undefined);
    const persisted = JSON.parse(fs.readFileSync(path.join(sessionsDir, 'crashed001.json'), 'utf8')) as { status: string };
    assert.equal(persisted.status, 'exited');
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('custom interactive agent: spawn, stdin prompts, stdout/stderr, reuse and tree kill', async () => {
  const dir = makeTempDir();
  const botPath = path.join(dir, 'line-bot.mjs');
  fs.writeFileSync(botPath, BOT_SOURCE);
  const mgr = simManager(dir, { interactiveIdleMs: 220, interactiveStartupMs: 5000 });
  try {
    const session = mgr.createSession({ agent: nodeSpec(botPath), name: 'Custom bot' });
    assert.equal(session.agent, 'custom');
    assert.equal(session.agentSpec, nodeSpec(botPath));
    assert.equal(session.agentLabel, 'node');
    assert.equal(session.status, 'idle');
    assert.equal(session.running, false);

    const first = mgr.prompt(session.id, 'hello world');
    assert.equal(first.position, 0);
    await waitFor(
      () =>
        mgr.getSession(session.id)?.status === 'idle' &&
        mgr.getSession(session.id)?.running === true &&
        (mgr.detail(session.id)?.lines.filter((l) => l.stream === 'stdout').length ?? 0) >= 4,
      10000,
      15,
      'interactive bot first response',
    );

    let detail = mgr.detail(session.id)!;
    assert.equal(detail.session.status, 'idle');
    assert.equal(detail.session.running, true, 'interactive child stays alive between prompts');
    assert.equal(detail.session.promptCount, 1);
    const stdout1 = detail.lines.filter((l) => l.stream === 'stdout');
    const stderr1 = detail.lines.filter((l) => l.stream === 'stderr');
    assert.equal(stdout1[0]!.text, 'BOT READY \x1b[32mgreen\x1b[0m');
    assert.ok(stdout1[0]!.html!.includes('<span style="color:#4ade80">green</span>'));
    const stdoutText1 = stdout1.map((l) => l.text);
    assert.ok(stdoutText1.includes('ECHO hello world'));
    assert.ok(stdoutText1.includes('PARTIAL-tail'), 'partial stdout chunks are reassembled into lines');
    assert.ok(stdoutText1.includes('DONE HELLO WORLD'));
    assert.ok(stderr1.some((l) => l.text === 'bot stderr line'), 'stderr is streamed separately');

    const second = mgr.prompt(session.id, 'again');
    assert.equal(second.position, 0);
    await waitFor(
      () =>
        mgr.getSession(session.id)?.status === 'idle' &&
        (mgr.detail(session.id)?.lines.filter((l) => l.stream === 'prompt').length ?? 0) === 2 &&
        (mgr.detail(session.id)?.lines.some((l) => l.text === 'DONE AGAIN') ?? false),
      10000,
      15,
      'interactive bot second response',
    );
    // Give the idle timer a moment to settle status back to idle.
    await waitFor(() => mgr.getSession(session.id)?.status === 'idle', 3000, 15, 'idle after second prompt');
    detail = mgr.detail(session.id)!;
    assert.equal(detail.lines.filter((l) => l.text === 'BOT READY \x1b[32mgreen\x1b[0m').length, 1, 'same process reused');
    assert.equal(detail.session.promptCount, 2);
    assert.equal(detail.session.running, true);
    assert.equal(detail.session.exitCode, null);

    const stopped = await mgr.stopSession(session.id);
    assert.equal(stopped.killed, true);
    assert.equal(stopped.cleared, 0);
    assert.equal(stopped.session.status, 'stopped');
    assert.equal(stopped.session.running, false, 'process tree killed');
    await waitFor(() => mgr.getSession(session.id)?.running === false, 3000, 15, 'process exit');

    // A new prompt after stop respawns a fresh agent process.
    const third = mgr.prompt(session.id, 'third');
    assert.equal(third.position, 0);
    await waitFor(
      () =>
        mgr.getSession(session.id)?.running === true &&
        (mgr.getSession(session.id)?.promptCount ?? 0) === 3 &&
        (mgr.detail(session.id)?.lines.some((l) => l.text === 'DONE THIRD') ?? false) &&
        mgr.getSession(session.id)?.status === 'idle',
      10000,
      15,
      'respawned interactive bot',
    );
    detail = mgr.detail(session.id)!;
    assert.equal(detail.lines.filter((l) => l.text === 'BOT READY \x1b[32mgreen\x1b[0m').length, 2);

    const stoppedAgain = await mgr.stopSession(session.id);
    assert.equal(stoppedAgain.killed, true);
    assert.equal(stoppedAgain.session.status, 'stopped');

    const deleted = await mgr.deleteSession(session.id);
    assert.equal(deleted, true);
    assert.equal(mgr.getSession(session.id), undefined);
    assert.equal(fs.existsSync(path.join(dir, '.pocketagent', 'sessions', `${session.id}.json`)), false);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('custom arg-oneshot agent ({prompt}) gets the prompt as a single argument per run', async () => {
  const dir = makeTempDir();
  const botPath = path.join(dir, 'arg-bot.mjs');
  fs.writeFileSync(botPath, ARG_BOT_SOURCE);
  const mgr = simManager(dir, {});
  try {
    const spec = nodeSpec(botPath, '"{prompt}"');
    const session = mgr.createSession({ agent: spec, name: 'Arg bot' });
    assert.equal(session.agent, 'custom');
    assert.equal(session.agentLabel, 'node');

    const promptText = 'Fix the login bug with spaces';
    mgr.prompt(session.id, promptText);
    await waitFor(
      () => mgr.getSession(session.id)?.status === 'idle' && mgr.getSession(session.id)?.promptCount === 1,
      10000,
      15,
      'arg-oneshot agent run',
    );
    let detail = mgr.detail(session.id)!;
    const stdout = detail.lines.filter((l) => l.stream === 'stdout').map((l) => l.text);
    const stderr = detail.lines.filter((l) => l.stream === 'stderr').map((l) => l.text);
    assert.ok(stdout.includes(`ARG GOT: ${promptText}`), `argv received prompt; got: ${JSON.stringify(stdout)}`);
    assert.ok(stderr.includes('arg stderr line'));
    assert.equal(detail.session.exitCode, 0);
    assert.equal(detail.session.running, false);
    assert.equal(detail.session.status, 'idle');

    mgr.prompt(session.id, 'Second task');
    await waitFor(
      () => mgr.getSession(session.id)?.status === 'idle' && mgr.getSession(session.id)?.promptCount === 2,
      10000,
      15,
      'second arg-oneshot run',
    );
    detail = mgr.detail(session.id)!;
    const stdout2 = detail.lines.filter((l) => l.stream === 'stdout').map((l) => l.text);
    assert.deepEqual(stdout2, [`ARG GOT: ${promptText}`, 'ARG GOT: Second task']);
    assert.equal(detail.lines.filter((l) => l.stream === 'prompt').length, 2);
    assert.equal(detail.session.promptCount, 2);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('missing agent commands surface an error state and clear the queue', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir, {});
  try {
    const session = mgr.createSession({ agent: 'pocketagent-definitely-missing-cmd-xyz' });
    assert.equal(session.agent, 'custom');
    const r1 = mgr.prompt(session.id, 'first');
    const r2 = mgr.prompt(session.id, 'second');
    assert.equal(r1.position, 0);
    assert.equal(r2.position, 1);

    await waitFor(() => mgr.getSession(session.id)?.status === 'error', 10000, 15, 'agent failure state');
    const detail = mgr.detail(session.id)!;
    assert.equal(detail.session.status, 'error');
    assert.equal(detail.session.queueLength, 0);
    assert.equal(detail.session.running, false);
    assert.equal(detail.session.promptCount, 1, 'queued prompt was dropped after the failure');
    const text = detail.lines.map((l) => stripAnsi(l.text)).join('\n');
    assert.ok(text.includes('pocketagent-definitely-missing-cmd-xyz') || text.includes('Failed to start agent'));
    assert.ok(text.includes('Cleared 1 queued prompt(s).'));
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('persisted metadata ids are validated and cannot escape the sessions directory', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const sessionsDir = path.join(stateDir, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const now = Date.now();
  const line = (seq: number, text: string): string => JSON.stringify({ seq, ts: now, stream: 'stdout', text });
  fs.writeFileSync(path.join(stateDir, 'outside.jsonl'), `${line(1, 'LEAKED_FROM_OUTSIDE')}\n`);
  fs.writeFileSync(path.join(stateDir, 'outside.diff'), 'SECRET_DIFF_CONTENT');

  const planted: Array<[string, string, string]> = [
    ['aaaaaaaaaa.json', '../outside', 'idle'],
    ['bbbbbbbbbb.json', '../created', 'working'],
    ['cccccccccc.json', '..\\outside', 'idle'],
    ['dddddddddd.json', 'a/b', 'working'],
    ['eeeeeeeeee.json', '..', 'working'],
    ['ffffffffff.json', 'has space', 'working'],
  ];
  for (const [file, id, status] of planted) {
    fs.writeFileSync(
      path.join(sessionsDir, file),
      JSON.stringify({ version: 1, id, name: id, cwd: dir, agentSpec: 'sim', status, started: now, lastActivity: now }),
    );
  }
  // Metadata whose filename does not match its id is also ignored.
  fs.writeFileSync(
    path.join(sessionsDir, 'gggggggggg.json'),
    JSON.stringify({ version: 1, id: 'hhhhhhhhhh', name: 'mismatch', cwd: dir, agentSpec: 'sim', status: 'working', started: now, lastActivity: now }),
  );

  const mgr = new SessionManager({ stateDir, defaultCwd: dir, simDelayMs: 0 });
  try {
    assert.deepEqual(mgr.listSessions(), []);
    assert.equal(mgr.getSession('../outside'), undefined);
    assert.equal(mgr.getSession('../created'), undefined);
    assert.equal(mgr.getSession('hhhhhhhhhh'), undefined);
    assert.ok(!fs.existsSync(path.join(stateDir, 'created.jsonl')), 'no log created outside sessions/');
    assert.ok(!fs.existsSync(path.join(stateDir, 'created.diff')), 'no diff created outside sessions/');
    const outsideLog = path.join(stateDir, 'outside.jsonl');
    const outsideDiff = path.join(stateDir, 'outside.diff');
    assert.equal(fs.existsSync(outsideLog), true, 'outside log not deleted on load');
    assert.equal(fs.existsSync(outsideDiff), true, 'outside diff not deleted on load');
    assert.ok(!fs.readFileSync(outsideLog, 'utf8').includes('Server restarted'), 'outside log not appended');
    assert.equal(fs.readFileSync(outsideDiff, 'utf8'), 'SECRET_DIFF_CONTENT');

    assert.equal(await mgr.deleteSession('../outside'), false);
    assert.equal(fs.existsSync(outsideLog), true);
    assert.equal(fs.existsSync(outsideDiff), true);
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});

test('session names are capped at 80 units without splitting an emoji', async () => {
  const dir = makeTempDir();
  const mgr = simManager(dir);
  try {
    const rocket = '\u{1F680}';
    const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
    // Unit 80 would be the high surrogate of the rocket (emoji occupies units 80-81).
    const snapshot = mgr.createSession({ name: `${'a'.repeat(79)}${rocket}zzz` });
    assert.equal(snapshot.name, 'a'.repeat(79));
    assert.ok(!lone.test(snapshot.name));
    assert.equal(JSON.parse(JSON.stringify({ name: snapshot.name })).name, snapshot.name);

    // A name whose emoji fits under the cap keeps it whole, and the default name is untouched.
    const kept = mgr.createSession({ name: `${'b'.repeat(78)}${rocket}` });
    assert.equal(kept.name, `${'b'.repeat(78)}${rocket}`);
    const plain = mgr.createSession({ name: '  plain  name  ' });
    assert.equal(plain.name, 'plain name');
  } finally {
    await mgr.close();
    rmDir(dir);
  }
});
