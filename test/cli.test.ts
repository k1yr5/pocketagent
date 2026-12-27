import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findExecutable } from '../src/cli-run.js';
import { startServer } from '../src/server.js';
import { makeTempDir, rmDir, waitFor } from './helpers.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));

function runCli(args: string[], env: NodeJS.ProcessEnv = process.env): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    timeout: 30_000,
    env,
    windowsHide: true,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/**
 * Async variant: required when the test itself hosts the pocketagent server,
 * because spawnSync would block the parent event loop and starve the server.
 */
function runCliAsync(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { stdio: ['ignore', 'pipe', 'pipe'], env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`CLI timed out: ${args.join(' ')}`));
    }, 30_000);
    timer.unref?.();
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ status: code, stdout, stderr });
    });
  });
}

test('CLI help, version and usage errors', () => {
  let r = runCli(['--help']);
  assert.equal(r.status, 0);
  for (const word of ['USAGE', 'serve', 'pair', 'sessions', 'doctor', '--public-url', '--agent', '--host']) {
    assert.ok(r.stdout.includes(word), `help mentions ${word}`);
  }

  r = runCli(['--version']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), 'pocketagent 0.1.0');

  r = runCli(['wat']);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('Unknown command: wat'));

  r = runCli(['serve', '--help']);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes('SERVE OPTIONS'));

  r = runCli(['serve', '--port', 'abc']);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('--port must be an integer'));

  r = runCli(['serve', '--port', '70000']);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('--port must be between 0 and 65535'));

  r = runCli(['serve', '--bogus']);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('Unknown flag: --bogus'));

  r = runCli(['serve', 'extra']);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes('Unexpected argument: extra'));

  r = runCli(['serve', '--cwd', path.join(process.cwd(), 'definitely-missing-dir-pocketagent')]);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('Working directory does not exist'));
});

test('doctor --json and text reports pass required checks', () => {
  const dir = makeTempDir();
  try {
    let r = runCli(['doctor', '--json', '--state-dir', path.join(dir, '.pocketagent'), '--cwd', dir]);
    assert.equal(r.status, 0, `doctor failed: ${r.stderr}`);
    const report = JSON.parse(r.stdout) as Record<string, any>;
    assert.equal(report.name, 'pocketagent');
    assert.equal(report.ok, true);
    assert.equal(report.node, process.versions.node);
    assert.equal(report.cwd, path.resolve(dir));
    assert.equal(report.gitRepo, false);
    assert.ok(fs.existsSync(path.join(dir, '.pocketagent')));
    const names = (report.checks as Array<{ name: string; ok: boolean }>).map((c) => c.name);
    for (const expected of ['node', 'qr', 'state-dir', 'git', 'git-repo', 'agent:claude', 'agent:codex', 'agent:opencode', 'agent:gemini', 'port-8787']) {
      assert.ok(names.includes(expected), `missing check ${expected}`);
    }
    const byName = new Map((report.checks as Array<{ name: string; ok: boolean }>).map((c) => [c.name, c]));
    assert.equal(byName.get('node')!.ok, true);
    assert.equal(byName.get('qr')!.ok, true);
    assert.equal(byName.get('state-dir')!.ok, true);
    assert.equal(byName.get('git-repo')!.ok, false);
    assert.ok(Array.isArray(report.addresses));
    assert.ok((report.recommendations as string[]).length > 0);

    r = runCli(['doctor', '--state-dir', path.join(dir, '.pocketagent'), '--cwd', dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes('pocketagent doctor'));
    assert.ok(r.stdout.includes('Result: ready'));
    assert.ok(r.stdout.includes('Network'));
    assert.ok(r.stdout.includes('Recommendations'));
  } finally {
    rmDir(dir);
  }
});

test('pair and sessions without state files are friendly and exit non-zero for pair', () => {
  const dir = makeTempDir();
  try {
    const stateDir = path.join(dir, 'empty-state');
    let r = runCli(['pair', '--state-dir', stateDir]);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('No pocketagent server state found'));

    r = runCli(['pair', '--state-dir', stateDir, '--json']);
    assert.equal(r.status, 1);
    const parsed = JSON.parse(r.stdout) as Record<string, unknown>;
    assert.equal(parsed.running, false);
    assert.equal(parsed.error, 'no_state_file');

    r = runCli(['sessions', '--state-dir', stateDir, '--json']);
    assert.equal(r.status, 0);
    assert.deepEqual(JSON.parse(r.stdout), []);

    r = runCli(['sessions', '--state-dir', stateDir]);
    assert.equal(r.status, 0);
    assert.ok(r.stdout.includes('No sessions recorded'));
  } finally {
    rmDir(dir);
  }
});

test('pair and sessions read a live server state file', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const handle = await startServer({ port: 0, stateDir, cwd: dir, agent: 'sim', simDelayMs: 0, quiet: true });
  try {
    const session = handle.manager.createSession({ name: 'cli-check' });
    handle.manager.prompt(session.id, 'hello cli');
    await waitFor(
      () => handle.manager.getSession(session.id)?.status === 'idle' && handle.manager.getSession(session.id)?.promptCount === 1,
      8000,
      10,
      'cli-check session completion',
    );

    let r = await runCliAsync(['pair', '--json', '--state-dir', stateDir]);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const p = JSON.parse(r.stdout) as Record<string, any>;
    assert.equal(p.running, true);
    assert.equal(p.token, handle.token);
    assert.equal(p.port, handle.port);
    assert.equal(p.pid, process.pid);
    assert.equal(p.agent, 'sim');
    assert.equal(p.url, handle.url);
    assert.ok(String(p.url).includes(`token=${encodeURIComponent(handle.token)}`));
    assert.ok(Array.isArray(p.urls) && p.urls.length >= 1);
    assert.equal(p.localUrl, handle.localUrl);

    r = await runCliAsync(['pair', '--state-dir', stateDir]);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.ok(r.stdout.includes('is running'));
    assert.ok(r.stdout.includes(handle.token));
    assert.ok(r.stdout.includes(handle.url));
    assert.ok(r.stdout.includes('Scan to open on your phone'));
    assert.ok(/[▄█]/.test(r.stdout), 'QR blocks are rendered');

    r = await runCliAsync(['pair', '--state-dir', stateDir, '--no-qr']);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.ok(!/[▄█]/.test(r.stdout), '--no-qr suppresses the QR code');
    assert.ok(r.stdout.includes('Token  ' + handle.token));

    r = await runCliAsync(['sessions', '--json', '--state-dir', stateDir]);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const list = JSON.parse(r.stdout) as Array<Record<string, any>>;
    assert.equal(list.length, 1);
    assert.equal(list[0]!.id, session.id);
    assert.equal(list[0]!.name, 'cli-check');
    assert.equal(list[0]!.status, 'idle');
    assert.equal(list[0]!.promptCount, 1);

    r = await runCliAsync(['sessions', '--state-dir', stateDir]);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.ok(r.stdout.includes(session.id));
    assert.ok(r.stdout.includes('ready'));
    assert.ok(r.stdout.includes('cli-check'));
    assert.ok(r.stdout.includes('LAST ACTIVITY'));
  } finally {
    await handle.close();
    rmDir(dir);
  }
});

test('pair reports stale state when the server no longer responds', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const handle = await startServer({ port: 0, stateDir, cwd: dir, agent: 'sim', quiet: true });
  const token = handle.token;
  const stateText = fs.readFileSync(handle.stateFile!, 'utf8');
  await handle.close();
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'server.json'), stateText);

    const r = runCli(['pair', '--json', '--state-dir', stateDir]);
    assert.equal(r.status, 1);
    const p = JSON.parse(r.stdout) as Record<string, any>;
    assert.equal(p.running, false);
    assert.equal(p.token, token);
    assert.ok(String(p.url).includes(token));

    const text = runCli(['pair', '--state-dir', stateDir, '--no-qr']);
    assert.equal(text.status, 1);
    assert.ok(text.stderr.includes('health check failed'));
    assert.ok(text.stdout.includes(token));
  } finally {
    rmDir(dir);
  }
});

test('serve CLI starts a real server, prints URL+token and serves the API', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const child = spawn(
    process.execPath,
    [CLI, 'serve', '--agent', 'sim', '--port', '0', '--no-qr', '--state-dir', stateDir, '--cwd', dir, '--sim-delay', '0'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });

  try {
    await waitFor(() => /URL\s+(http:\/\/\S+)/.test(stdout) || child.exitCode !== null, 15_000, 40, 'serve banner');
    assert.equal(child.exitCode, null, `serve exited early: ${stderr}\n${stdout}`);
    const match = /URL\s+(http:\/\/\S+)/.exec(stdout);
    assert.ok(match, `banner URL not found in:\n${stdout}`);
    const url = new URL(match![1]!);
    const token = url.searchParams.get('token');
    assert.ok(token && token.length >= 20);
    assert.ok(stdout.includes('Agent     sim (built-in demo'));
    assert.ok(stdout.includes('Bound     127.0.0.1:' + url.port));

    const origin = url.origin;
    const health = await fetch(`${origin}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(((await health.json()) as { ok: boolean }).ok, true);

    const noAuth = await fetch(`${origin}/api/sessions`);
    assert.equal(noAuth.status, 401);
    await noAuth.text();

    const auth = await fetch(`${origin}/api/sessions`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(auth.status, 200);
    assert.deepEqual(((await auth.json()) as { sessions: unknown[] }).sessions, []);

    const home = await fetch(`${origin}/`);
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.ok(html.includes('<title>pocketagent'));

    const state = JSON.parse(fs.readFileSync(path.join(stateDir, 'server.json'), 'utf8')) as Record<string, any>;
    assert.equal(state.port, Number(url.port));
    assert.equal(state.token, token);
    assert.equal(state.pid, child.pid);
    assert.equal(state.agent, 'sim');

    const pair = runCli(['pair', '--json', '--state-dir', stateDir]);
    assert.equal(pair.status, 0, pair.stderr);
    const pj = JSON.parse(pair.stdout) as Record<string, any>;
    assert.equal(pj.running, true);
    assert.equal(pj.url, match![1]);
    assert.equal(pj.token, token);
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
    rmDir(dir);
  }
});

test('failed second bind on the same port and state dir leaves the live transcript and metadata untouched', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  const live = await startServer({ port: 0, stateDir, cwd: dir, agent: 'sim', simDelayMs: 1000, quiet: true });
  try {
    const session = live.manager.createSession({ name: 'live' });
    live.manager.prompt(session.id, 'long running');
    const logPath = path.join(stateDir, 'sessions', `${session.id}.jsonl`);
    const metaPath = path.join(stateDir, 'sessions', `${session.id}.json`);
    await waitFor(
      () => {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { status: string };
          return meta.status === 'working' && fs.readFileSync(logPath, 'utf8').trim().split('\n').length >= 2;
        } catch {
          return false;
        }
      },
      6000,
      20,
      'live session persisted as working',
    );

    const logBefore = fs.readFileSync(logPath, 'utf8');
    const metaBefore = fs.readFileSync(metaPath, 'utf8');
    const serverBefore = fs.readFileSync(path.join(stateDir, 'server.json'), 'utf8');

    await assert.rejects(
      () => startServer({ port: live.port, stateDir, cwd: dir, agent: 'sim', quiet: true }),
      (err: NodeJS.ErrnoException) => err.code === 'EADDRINUSE',
    );

    assert.equal(fs.readFileSync(logPath, 'utf8'), logBefore, 'failed bind must not append to live transcript');
    assert.equal(fs.readFileSync(metaPath, 'utf8'), metaBefore, 'failed bind must not rewrite live metadata');
    assert.equal(fs.readFileSync(path.join(stateDir, 'server.json'), 'utf8'), serverBefore, 'live server.json untouched');
    assert.equal(fs.readFileSync(metaPath, 'utf8').includes('Server restarted'), false);
  } finally {
    await live.close();
    rmDir(dir);
  }
});

test('serve exits 1 without hanging when server.json cannot be written after listen', async () => {
  const dir = makeTempDir();
  const stateDir = path.join(dir, '.pocketagent');
  fs.mkdirSync(path.join(stateDir, 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(stateDir, 'server.json')); // directory blocks the state file write
  const child = spawn(
    process.execPath,
    [CLI, 'serve', '--agent', 'sim', '--port', '0', '--no-qr', '--state-dir', stateDir, '--cwd', dir],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });

  try {
    const result = await new Promise<{ code: number | null; timedOut: boolean }>((resolve) => {
      let settled = false;
      const finish = (code: number | null, timedOut: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ code, timedOut });
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(null, true);
      }, 8000);
      timer.unref?.();
      child.on('close', (code) => finish(code, false));
    });
    assert.equal(result.timedOut, false, `serve hung after state write failure: ${stderr}`);
    assert.equal(result.code, 1);
    assert.ok(!/^\s*Token\s+\S+/m.test(stdout), 'no banner is printed for failed startup');
    assert.match(stderr, /^error: /);
  } finally {
    if (child.exitCode === null) child.kill();
    await new Promise((resolve) => setTimeout(resolve, 150));
    rmDir(dir);
  }
});

test('findExecutable finds tools inside double-quoted PATH entries', (t) => {
  const dir = makeTempDir();
  const oldPath = process.env.PATH;
  const oldPathAlias = process.env.Path;
  try {
    const toolName = process.platform === 'win32' ? 'quoted-tool.exe' : 'quoted-tool';
    const toolPath = path.join(dir, toolName);
    fs.writeFileSync(toolPath, '');
    if (process.platform !== 'win32') fs.chmodSync(toolPath, 0o755);

    process.env.PATH = `"${dir}"`;
    if (process.platform === 'win32') process.env.Path = `"${dir}"`;
    const found = findExecutable('quoted-tool');
    assert.ok(found, 'tool should be found when its PATH directory is quoted');
    assert.equal(fs.realpathSync.native(found), fs.realpathSync.native(toolPath));

    process.env.PATH = dir;
    if (process.platform === 'win32') process.env.Path = dir;
    const unquoted = findExecutable('quoted-tool');
    assert.ok(unquoted, 'tool should still be found for a plain PATH entry');
    assert.equal(fs.realpathSync.native(unquoted), fs.realpathSync.native(toolPath));
  } finally {
    if (oldPath === undefined) delete process.env.PATH;
    else process.env.PATH = oldPath;
    if (process.platform === 'win32') {
      if (oldPathAlias === undefined) delete process.env.Path;
      else process.env.Path = oldPathAlias;
    }
    rmDir(dir);
  }
});
