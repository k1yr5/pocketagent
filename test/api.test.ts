import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { stripAnsi } from '../src/ansi.js';
import { SW_JS } from '../src/pwa.js';
import { startServer, type PocketAgentServer, type ServeOptions } from '../src/server.js';
import type { OutputLine, SessionSnapshot } from '../src/types.js';
import { makeTempDir, rmDir, sleep, waitFor } from './helpers.js';

interface TestServer {
  handle: PocketAgentServer;
  dir: string;
  base: string;
  auth: Record<string, string>;
}

async function startTest(overrides: Partial<ServeOptions> = {}): Promise<TestServer> {
  const dir = makeTempDir();
  const handle = await startServer({
    port: 0,
    stateDir: path.join(dir, '.pocketagent'),
    cwd: dir,
    agent: 'sim',
    simDelayMs: 1,
    quiet: true,
    ...overrides,
  });
  return {
    handle,
    dir,
    base: handle.localUrl,
    auth: { Authorization: `Bearer ${handle.token}`, 'Content-Type': 'application/json' },
  };
}

async function stopTest(t: TestServer): Promise<void> {
  await t.handle.close();
  rmDir(t.dir);
}

async function jsonReq(
  base: string,
  pathname: string,
  init: RequestInit = {},
): Promise<{ status: number; body: any; headers: Headers }> {
  const res = await fetch(base + pathname, init);
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

interface SseEvent {
  event: string;
  data: any;
  id?: string;
}

interface SseClient {
  res: Response;
  events: SseEvent[];
  pump: Promise<void>;
  isDone: () => boolean;
  close: () => void;
}

async function openSse(url: string, headers: Record<string, string> = {}): Promise<SseClient> {
  const controller = new AbortController();
  const res = await fetch(url, { headers: { Accept: 'text/event-stream', ...headers }, signal: controller.signal });
  const events: SseEvent[] = [];
  let done = false;
  let pump: Promise<void> = Promise.resolve();

  if (res.ok && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    pump = (async () => {
      try {
        for (;;) {
          const { value, done: eof } = await reader.read();
          if (eof) break;
          buffer += decoder.decode(value, { stream: true });
          let index = buffer.indexOf('\n\n');
          while (index !== -1) {
            const frame = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            let event = 'message';
            let data = '';
            let id: string | undefined;
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) data += line.slice(5).trim();
              else if (line.startsWith('id:')) id = line.slice(3).trim();
            }
            if (data !== '') {
              try {
                events.push({ event, data: JSON.parse(data), id });
              } catch {
                // ignore non-JSON frames
              }
            }
            index = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // aborted by the test
      }
      done = true;
    })();
  } else {
    done = true;
  }

  return {
    res,
    events,
    pump,
    isDone: () => done,
    close: () => controller.abort(),
  };
}

function gitAvailable(): boolean {
  const r = spawnSync('git', ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  return r.status === 0;
}

function git(cwd: string, args: string[]): void {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr}`);
}

// ---------------------------------------------------------------------------

test('health is public; API routes require a constant-time token check', async () => {
  const t = await startTest();
  try {
    let r = await jsonReq(t.base, '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.name, 'pocketagent');
    assert.equal(typeof r.body.uptimeSec, 'number');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');

    r = await jsonReq(t.base, '/api/sessions');
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'unauthorized');
    assert.match(r.headers.get('www-authenticate') ?? '', /^Bearer/);

    r = await jsonReq(t.base, '/api/sessions', { headers: { Authorization: 'Bearer wrong-token' } });
    assert.equal(r.status, 401);

    const flipped = t.handle.token.slice(0, -1) + (t.handle.token.endsWith('A') ? 'B' : 'A');
    r = await jsonReq(t.base, '/api/sessions', { headers: { Authorization: `Bearer ${flipped}` } });
    assert.equal(r.status, 401, 'same-length wrong token is rejected');

    r = await jsonReq(t.base, '/api/sessions', { headers: { Authorization: t.handle.token } });
    assert.equal(r.status, 401, 'raw token without Bearer scheme is rejected');

    r = await jsonReq(t.base, '/api/sessions?token=nope');
    assert.equal(r.status, 401);

    r = await jsonReq(t.base, `/api/sessions?token=${encodeURIComponent(t.handle.token)}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.sessions, []);
    assert.equal(r.headers.get('x-ratelimit-limit'), '180');
    // health (1) + four rejected requests + rejected ?token (6) + this one = 7 consumed.
    assert.equal(r.headers.get('x-ratelimit-remaining'), '173');

    r = await jsonReq(t.base, '/api/sessions', { headers: { Authorization: `Bearer ${t.handle.token}` } });
    assert.equal(r.status, 200);

    r = await jsonReq(t.base, '/api/info');
    assert.equal(r.status, 401);
    r = await jsonReq(t.base, '/api/info', { headers: t.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.name, 'pocketagent');
    assert.equal(r.body.defaultAgent, 'sim');
    assert.equal(r.body.defaultCwd, path.resolve(t.dir));
    assert.equal(r.body.port, t.handle.port);

    // State file for `pair` contains the token and is removed on close.
    assert.ok(t.handle.stateFile);
    const state = JSON.parse(fs.readFileSync(t.handle.stateFile!, 'utf8')) as Record<string, any>;
    assert.equal(state.name, 'pocketagent');
    assert.equal(state.token, t.handle.token);
    assert.equal(state.port, t.handle.port);
    assert.equal(state.pid, process.pid);
    assert.ok(String(state.primaryUrl).includes(`token=${encodeURIComponent(t.handle.token)}`));
    assert.equal(state.localUrl, t.base);

    await t.handle.close();
    assert.equal(fs.existsSync(t.handle.stateFile!), false, 'server.json removed on close');
  } finally {
    await t.handle.close();
    rmDir(t.dir);
  }
});

test('end-to-end: create → prompt → SSE stream → queue/stop → diff → delete', async () => {
  const t = await startTest({ simDelayMs: 30 });
  let sse: SseClient | null = null;
  try {
    let r = await jsonReq(t.base, '/api/sessions', {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ agent: 'sim', name: 'E2E demo', cwd: t.dir }),
    });
    assert.equal(r.status, 201);
    const session = r.body.session as SessionSnapshot;
    assert.equal(session.name, 'E2E demo');
    assert.equal(session.agent, 'sim');
    assert.equal(session.status, 'idle');
    assert.equal(session.cwd, path.resolve(t.dir));
    assert.equal(r.headers.get('location'), `/api/sessions/${session.id}`);
    const id = session.id;

    r = await jsonReq(t.base, '/api/sessions', { headers: t.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.sessions.length, 1);
    assert.equal(r.body.sessions[0].id, id);

    r = await jsonReq(t.base, `/api/sessions/${id}`, { headers: t.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.session.id, id);
    assert.deepEqual(r.body.lines, []);

    // EventSource-style auth: token in the query string, no Authorization header.
    sse = await openSse(`${t.base}/api/sessions/${id}/stream?token=${encodeURIComponent(t.handle.token)}`);
    assert.equal(sse.res.status, 200);
    assert.match(sse.res.headers.get('content-type') ?? '', /^text\/event-stream/);
    assert.equal(sse.res.headers.get('cache-control'), 'no-cache, no-transform');
    assert.equal(sse.res.headers.get('x-accel-buffering'), 'no');
    await waitFor(() => sse!.events.some((e) => e.event === 'state' && e.data.id === id), 3000, 10, 'initial SSE state');
    assert.equal(sse.events.find((e) => e.event === 'state')?.data.status, 'idle');

    // Prompt.
    r = await jsonReq(t.base, `/api/sessions/${id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: 'Add excited greeting' }),
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.position, 0);
    assert.equal(r.body.queued, 0);
    assert.equal(r.body.session.status, 'working');
    const promptId = r.body.promptId as string;

    // Completion = a `state: idle` frame that arrives *after* a `state: working` frame,
    // plus all 17 output lines. (The stream starts with an initial `state: idle`.)
    const completedOverSse = (events: SseEvent[]): boolean => {
      const workingAt = events.findIndex((e) => e.event === 'state' && e.data.status === 'working');
      if (workingAt === -1) return false;
      const idleAt = events.findIndex((e, i) => i > workingAt && e.event === 'state' && e.data.status === 'idle');
      const stdoutCount = events.filter((e) => e.event === 'line' && e.data.stream === 'stdout').length;
      return idleAt !== -1 && stdoutCount >= 17;
    };
    await waitFor(() => completedOverSse(sse!.events), 12000, 15, 'SSE sim completion');

    const lineEvents = sse.events.filter((e) => e.event === 'line');
    assert.equal(lineEvents.length, 18, '1 prompt + 17 output lines over SSE');
    const first = lineEvents[0]!;
    assert.equal(first.data.stream, 'prompt');
    assert.equal(first.data.text, 'Add excited greeting');
    assert.equal(first.data.promptId, promptId);
    assert.equal(first.id, '1');
    const outputEvents = lineEvents.slice(1);
    assert.ok(outputEvents.every((e) => e.data.stream === 'stdout' && typeof e.data.html === 'string' && e.data.html.includes('<span style=')));
    assert.ok(outputEvents.some((e) => stripAnsi(e.data.text).includes('Reading prompt: "Add excited greeting"')));
    assert.deepEqual(lineEvents.map((e) => Number(e.id)), Array.from({ length: 18 }, (_, i) => i + 1));
    assert.ok(sse.events.some((e) => e.event === 'state' && e.data.status === 'working'));
    assert.ok(!sse.events.some((e) => e.event === 'state' && e.data.status === 'stopped'));

    // Detail confirms persisted state.
    r = await jsonReq(t.base, `/api/sessions/${id}`, { headers: t.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.session.status, 'idle');
    assert.equal(r.body.session.promptCount, 1);
    assert.equal(r.body.lines.length, 18);

    // Diff: sim session outside a repo → mock diff artifact.
    r = await jsonReq(t.base, `/api/sessions/${id}/diff`, { headers: t.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.sessionId, id);
    assert.equal(r.body.source, 'mock');
    assert.equal(r.body.isRepo, false);
    assert.equal(r.body.filesChanged, 2);
    assert.equal(r.body.truncated, false);
    assert.ok(r.body.diff.includes('diff --git a/src/greeting.ts b/src/greeting.ts'));
    assert.equal(typeof r.body.generatedAt, 'number');

    // Queue a second prompt immediately and a third behind it, then stop.
    r = await jsonReq(t.base, `/api/sessions/${id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: 'second prompt' }),
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.position, 0);
    r = await jsonReq(t.base, `/api/sessions/${id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: 'third prompt' }),
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.position, 1);
    assert.equal(r.body.queued, 1);

    r = await jsonReq(t.base, `/api/sessions/${id}/stop`, { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.killed, false);
    assert.equal(r.body.cleared, 1);
    assert.equal(r.body.session.status, 'stopped');
    assert.equal(r.body.session.queueLength, 0);

    await waitFor(() => sse!.events.some((e) => e.event === 'state' && e.data.status === 'stopped'), 3000, 10, 'SSE stopped state');
    await waitFor(
      () => sse!.events.some((e) => e.event === 'line' && e.data.stream === 'system' && e.data.text.includes('Stopped by user')),
      3000,
      10,
      'stop system line over SSE',
    );
    const lineCountAtStop = sse.events.filter((e) => e.event === 'line').length;
    await sleep(150);
    assert.equal(sse.events.filter((e) => e.event === 'line').length, lineCountAtStop, 'SSE goes quiet after stop');

    // Delete.
    r = await jsonReq(t.base, `/api/sessions/${id}`, { method: 'DELETE', headers: t.auth });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, id });
    await waitFor(() => sse!.events.some((e) => e.event === 'deleted' && e.data.id === id), 3000, 10, 'SSE deleted event');
    await waitFor(() => sse!.isDone(), 3000, 10, 'SSE stream closed after delete');

    r = await jsonReq(t.base, `/api/sessions/${id}`, { headers: t.auth });
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'session_not_found');
    r = await jsonReq(t.base, '/api/sessions', { headers: t.auth });
    assert.deepEqual(r.body.sessions, []);
    r = await jsonReq(t.base, `/api/sessions/${id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: 'x' }),
    });
    assert.equal(r.status, 404);
    r = await jsonReq(t.base, `/api/sessions/${id}/diff`, { headers: t.auth });
    assert.equal(r.status, 404);
    r = await jsonReq(t.base, `/api/sessions/${id}/stop`, { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 404);
    r = await jsonReq(t.base, `/api/sessions/${id}`, { method: 'DELETE', headers: t.auth });
    assert.equal(r.status, 404);
    assert.deepEqual(fs.readdirSync(path.join(t.dir, '.pocketagent', 'sessions')), [], 'session files removed');
  } finally {
    sse?.close();
    if (sse) await sse.pump;
    await stopTest(t);
  }
});

test('SSE replays missed lines via ?since= and Last-Event-ID, then streams live', async () => {
  const t = await startTest({ simDelayMs: 1 });
  try {
    let res = await fetch(`${t.base}/api/sessions/whatever/stream`);
    assert.equal(res.status, 401);
    await res.json();

    res = await fetch(`${t.base}/api/sessions/unknown/stream?token=${encodeURIComponent(t.handle.token)}`);
    assert.equal(res.status, 404);
    const errBody = (await res.json()) as { error: string };
    assert.equal(errBody.error, 'session_not_found');

    const session = t.handle.manager.createSession({ name: 'Replay' });
    t.handle.manager.prompt(session.id, 'Replay me');
    await waitFor(
      () => t.handle.manager.getSession(session.id)?.status === 'idle' && t.handle.manager.getSession(session.id)?.promptCount === 1,
      8000,
      10,
      'sim prompt for replay',
    );

    // since=14 → only lines with seq > 14 are replayed.
    let sse = await openSse(
      `${t.base}/api/sessions/${session.id}/stream?token=${encodeURIComponent(t.handle.token)}&since=14`,
    );
    await waitFor(() => sse.events.filter((e) => e.event === 'line').length >= 4, 3000, 10, 'replay since=14');
    await sleep(60);
    let lines = sse.events.filter((e) => e.event === 'line');
    assert.deepEqual(lines.map((e) => e.data.seq), [15, 16, 17, 18]);
    assert.ok(sse.events.some((e) => e.event === 'state' && e.data.id === session.id && e.data.status === 'idle'));
    sse.close();
    await sse.pump;

    // Last-Event-ID header with Authorization header (no query token).
    sse = await openSse(`${t.base}/api/sessions/${session.id}/stream`, {
      Authorization: `Bearer ${t.handle.token}`,
      'Last-Event-ID': '16',
    });
    await waitFor(() => sse.events.filter((e) => e.event === 'line').length >= 2, 3000, 10, 'replay Last-Event-ID');
    await sleep(60);
    lines = sse.events.filter((e) => e.event === 'line');
    assert.deepEqual(lines.map((e) => e.data.seq), [17, 18]);
    sse.close();
    await sse.pump;

    // since = latest seq → no replay, then a live prompt arrives with the next seq.
    const live = await openSse(
      `${t.base}/api/sessions/${session.id}/stream?token=${encodeURIComponent(t.handle.token)}&since=18`,
    );
    await waitFor(() => live.events.some((e) => e.event === 'state'), 3000, 10, 'initial state on live stream');
    assert.equal(live.events.filter((e) => e.event === 'line').length, 0, 'nothing replayed when since is current');
    t.handle.manager.prompt(session.id, 'Live prompt');
    await waitFor(
      () => live.events.some((e) => e.event === 'line' && e.data.stream === 'prompt' && e.data.text === 'Live prompt'),
      3000,
      10,
      'live prompt line',
    );
    const livePrompt = live.events.find((e) => e.event === 'line' && e.data.text === 'Live prompt')!;
    assert.equal(livePrompt.data.seq, 19);
    assert.equal(livePrompt.id, '19');
    await waitFor(
      () => {
        const workingAt = live.events.findIndex((e) => e.event === 'state' && e.data.status === 'working');
        if (workingAt === -1) return false;
        return live.events.some((e, i) => i > workingAt && e.event === 'state' && e.data.status === 'idle');
      },
      8000,
      10,
      'live completion',
    );
    live.close();
    await live.pump;
  } finally {
    await stopTest(t);
  }
});

test('per-IP rate limit returns 429 with Retry-After, static shell is exempt', async () => {
  const t = await startTest({ rateLimitMax: 4, rateLimitWindowMs: 60_000 });
  try {
    for (let i = 1; i <= 4; i += 1) {
      const r = await jsonReq(t.base, '/api/health');
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('x-ratelimit-limit'), '4');
      assert.equal(r.headers.get('x-ratelimit-remaining'), String(4 - i));
    }
    const blocked = await jsonReq(t.base, '/api/health');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error, 'rate_limited');
    assert.equal(blocked.headers.get('x-ratelimit-remaining'), '0');
    const retryAfter = Number(blocked.headers.get('retry-after'));
    assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1 && retryAfter <= 60);

    // Different endpoints from the same IP share the bucket.
    const blockedAuth = await jsonReq(t.base, '/api/sessions', { headers: t.auth });
    assert.equal(blockedAuth.status, 429);

    // The PWA shell is not rate limited.
    const home = await fetch(`${t.base}/`);
    assert.equal(home.status, 200);
    await home.text();
  } finally {
    await stopTest(t);
  }
});

test('validation, method routing and stripAnsi over the API', async () => {
  const t = await startTest({ simDelayMs: 0 });
  try {
    let r = await jsonReq(t.base, '/api/sessions', { method: 'POST', headers: t.auth, body: '{bad' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_json');

    r = await jsonReq(t.base, '/api/sessions', { method: 'POST', headers: t.auth, body: '[]' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_body');

    r = await jsonReq(t.base, '/api/sessions', { method: 'POST', headers: t.auth, body: JSON.stringify({ agent: 42 }) });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_body');

    r = await jsonReq(t.base, '/api/sessions', {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ cwd: path.join(t.dir, 'missing-dir') }),
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_cwd');

    r = await jsonReq(t.base, '/api/sessions', {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ agent: 'bot "oops' }),
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_agent');

    // echo alias resolves to sim; stripAnsi emits plain text with no html spans.
    r = await jsonReq(t.base, '/api/sessions', {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ agent: 'echo', stripAnsi: true }),
    });
    assert.equal(r.status, 201);
    const session = r.body.session as SessionSnapshot;
    assert.equal(session.agent, 'sim');
    assert.equal(session.stripAnsi, true);
    assert.equal(session.status, 'idle');

    r = await jsonReq(t.base, `/api/sessions/${session.id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: '   ' }),
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_prompt');

    r = await jsonReq(t.base, `/api/sessions/${session.id}/prompt`, { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'invalid_prompt');

    r = await jsonReq(t.base, `/api/sessions/${session.id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: 'x'.repeat(32_001) }),
    });
    assert.equal(r.status, 413);
    assert.equal(r.body.error, 'prompt_too_long');

    r = await jsonReq(t.base, '/api/sessions/nope/prompt', {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ prompt: 'hi' }),
    });
    assert.equal(r.status, 404);

    // `text` is accepted as an alias for `prompt`.
    r = await jsonReq(t.base, `/api/sessions/${session.id}/prompt`, {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ text: 'text alias' }),
    });
    assert.equal(r.status, 202);
    await waitFor(
      () => t.handle.manager.getSession(session.id)?.status === 'idle' && t.handle.manager.getSession(session.id)?.promptCount === 1,
      5000,
      10,
      'stripAnsi prompt completion',
    );
    r = await jsonReq(t.base, `/api/sessions/${session.id}`, { headers: t.auth });
    assert.equal(r.status, 200);
    const output = (r.body.lines as OutputLine[]).filter((line) => line.stream === 'stdout');
    assert.equal(output.length, 17);
    assert.ok(output.every((line) => line.html === undefined && !line.text.includes('\x1b')));
    assert.ok(output.some((line) => line.text.includes('Done')));
    assert.equal(r.body.lines[0].text, 'text alias');

    r = await jsonReq(t.base, `/api/sessions/${session.id}?since=17`, { headers: t.auth });
    assert.deepEqual((r.body.lines as OutputLine[]).map((line) => line.seq), [18]);

    r = await jsonReq(t.base, '/api/sessions', { method: 'DELETE', headers: t.auth });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('allow'), 'GET, POST');
    assert.equal(r.body.error, 'method_not_allowed');

    r = await jsonReq(t.base, `/api/sessions/${session.id}`, { method: 'PUT', headers: t.auth, body: '{}' });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('allow'), 'GET, DELETE');

    r = await jsonReq(t.base, `/api/sessions/${session.id}/prompt`, { headers: t.auth });
    assert.equal(r.status, 405);
    r = await jsonReq(t.base, `/api/sessions/${session.id}/stop`, { headers: t.auth });
    assert.equal(r.status, 405);
    r = await jsonReq(t.base, `/api/sessions/${session.id}/diff`, { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 405);
    r = await jsonReq(t.base, `/api/sessions/${session.id}/stream`, { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 405);
    r = await jsonReq(t.base, `/api/sessions/${session.id}/unknown`, { headers: t.auth });
    assert.equal(r.status, 404);
    r = await jsonReq(t.base, '/api/nope', { headers: t.auth });
    assert.equal(r.status, 404);
    r = await jsonReq(t.base, '/api/health', { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 405);
    r = await jsonReq(t.base, '/api/info', { method: 'POST', headers: t.auth, body: '{}' });
    assert.equal(r.status, 405);

    r = await jsonReq(t.base, '/api/sessions/', { headers: t.auth });
    assert.equal(r.status, 200);

    r = await jsonReq(t.base, '/api/sessions', {
      method: 'POST',
      headers: t.auth,
      body: JSON.stringify({ name: 'x'.repeat(300 * 1024) }),
    });
    assert.equal(r.status, 413);
    assert.equal(r.body.error, 'payload_too_large');
  } finally {
    await stopTest(t);
  }
});

test('413 oversized bodies force Connection: close and keep the client pool usable', async () => {
  const t = await startTest();
  try {
    const big = JSON.stringify({ name: 'x'.repeat(1024 * 1024) });
    const res = await fetch(`${t.base}/api/sessions`, {
      method: 'POST',
      headers: t.auth,
      body: big,
    });
    assert.equal(res.status, 413);
    assert.equal(res.headers.get('connection'), 'close');
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, 'payload_too_large');

    // The rejected connection must not poison keep-alive pools: consecutive fetches succeed.
    for (let i = 0; i < 2; i += 1) {
      const g = await fetch(`${t.base}/api/sessions`, { headers: t.auth });
      assert.equal(g.status, 200);
      const data = (await g.json()) as { sessions: unknown[] };
      assert.deepEqual(data.sessions, []);
    }
  } finally {
    await stopTest(t);
  }
});

test('PWA shell, manifest, service worker, icons and security headers', async () => {
  const t = await startTest();
  try {
    let res = await fetch(`${t.base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^text\/html/);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const csp = res.headers.get('content-security-policy') ?? '';
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("connect-src 'self'"));
    assert.ok(csp.includes("frame-ancestors 'none'"));
    const html = await res.text();

    // Self-contained: no external scripts, styles, fonts or CDN references.
    assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'));
    assert.ok(html.includes('name="viewport"'));
    assert.ok(html.includes('name="theme-color"'));
    assert.ok(html.includes('rel="apple-touch-icon"'));
    assert.ok(html.includes('id="sessionList"'));
    assert.ok(html.includes('id="promptInput"'));
    assert.ok(html.includes('id="diffBody"'));
    assert.ok(html.includes('id="stopBtn"'));
    assert.ok(html.includes('id="newSheet"'));
    assert.ok(!/<script[^>]+src=/i.test(html), 'no external script tags');
    assert.ok(!/<link[^>]+href="https?:/i.test(html), 'no external stylesheets/preconnects');
    assert.ok(!/src="https?:/i.test(html), 'no remote media');
    assert.ok(!html.includes('@import'), 'no CSS @import');

    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '');
    assert.equal(scripts.length, 1);
    new vm.Script(scripts[0]!, { filename: 'pwa-inline.js' });
    assert.ok(scripts[0]!.includes("serviceWorker.register('/sw.js')"));
    assert.ok(scripts[0]!.includes('new EventSource('));
    assert.ok(scripts[0]!.includes('beforeinstallprompt'));

    // Every element id referenced via $('…') exists in the markup.
    const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    const used = new Set([...scripts[0]!.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
    assert.ok(used.size > 20);
    assert.deepEqual([...used].filter((id) => !ids.has(id)), []);

    res = await fetch(`${t.base}/manifest.webmanifest`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^application\/manifest\+json/);
    const manifest = (await res.json()) as Record<string, any>;
    assert.equal(manifest.name, 'PocketAgent');
    assert.equal(manifest.short_name, 'PocketAgent');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.theme_color, '#070b11');
    assert.equal(manifest.background_color, '#070b11');
    const sizes = (manifest.icons as Array<{ sizes: string }>).map((icon) => icon.sizes);
    assert.ok(sizes.includes('192x192'));
    assert.ok(sizes.includes('512x512'));

    res = await fetch(`${t.base}/sw.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^text\/javascript/);
    assert.equal(res.headers.get('service-worker-allowed'), '/');
    const sw = await res.text();
    new vm.Script(sw, { filename: 'sw.js' });
    assert.ok(sw.includes('caches.open(CACHE)'));
    assert.ok(sw.includes("url.pathname.startsWith('/api/')"));
    assert.ok(sw.includes("req.mode === 'navigate'"));

    res = await fetch(`${t.base}/icon-192.png`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    let png = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(png.readUInt32BE(16), 192);
    assert.equal(png.readUInt32BE(20), 192);
    // IDAT inflates to exactly one filter byte + RGBA pixels per row.
    const idatParts: Buffer[] = [];
    let offset = 8;
    while (offset < png.length) {
      const len = png.readUInt32BE(offset);
      const type = png.subarray(offset + 4, offset + 8).toString('ascii');
      if (type === 'IDAT') idatParts.push(png.subarray(offset + 8, offset + 8 + len));
      offset += 12 + len;
    }
    assert.equal(zlib.inflateSync(Buffer.concat(idatParts)).length, (192 * 4 + 1) * 192);

    res = await fetch(`${t.base}/icon-512.png`);
    assert.equal(res.status, 200);
    png = Buffer.from(await res.arrayBuffer());
    assert.equal(png.readUInt32BE(16), 512);
    assert.equal(png.readUInt32BE(20), 512);

    res = await fetch(`${t.base}/favicon.ico`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');

    res = await fetch(`${t.base}/icon.svg`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^image\/svg\+xml/);
    assert.ok((await res.text()).startsWith('<svg'));

    res = await fetch(`${t.base}/nope`);
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as { error: string }).error, 'not_found');

    res = await fetch(`${t.base}/`, { method: 'DELETE' });
    assert.equal(res.status, 405);
    await res.text();
  } finally {
    await stopTest(t);
  }
});

test('diff endpoint: git diff inside a repo, mock diff outside, sim always mock', async (t) => {
  if (!gitAvailable()) {
    t.skip('git is not installed');
    return;
  }
  const srv = await startTest({ simDelayMs: 0 });
  try {
    const repo = path.join(srv.dir, 'repo');
    fs.mkdirSync(repo);
    git(repo, ['init', '-q']);
    git(repo, ['config', 'user.email', 'test@pocketagent.local']);
    git(repo, ['config', 'user.name', 'PocketAgent Test']);
    git(repo, ['config', 'commit.gpgsign', 'false']);
    fs.writeFileSync(path.join(repo, 'app.txt'), 'old line\n');
    git(repo, ['add', '.']);
    git(repo, ['commit', '-q', '-m', 'init']);
    fs.writeFileSync(path.join(repo, 'app.txt'), 'old line\nnew line from agent\n');

    // A non-sim agent in a repo returns git diff (sessions spawn lazily, so claude need not exist).
    let r = await jsonReq(srv.base, '/api/sessions', {
      method: 'POST',
      headers: srv.auth,
      body: JSON.stringify({ agent: 'claude', cwd: repo, name: 'Claude in repo' }),
    });
    assert.equal(r.status, 201);
    const claudeSession = r.body.session as SessionSnapshot;
    assert.equal(claudeSession.agent, 'claude');
    assert.equal(claudeSession.status, 'idle');
    assert.equal(claudeSession.running, false);

    r = await jsonReq(srv.base, `/api/sessions/${claudeSession.id}/diff`, { headers: srv.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'git');
    assert.equal(r.body.isRepo, true);
    assert.equal(r.body.filesChanged, 1);
    assert.ok(r.body.diff.includes('diff --git a/app.txt b/app.txt'));
    assert.ok(r.body.diff.includes('+new line from agent'));
    assert.equal(r.body.cwd, repo);

    // Sim sessions always show the mock diff artifact, even inside a repo.
    r = await jsonReq(srv.base, '/api/sessions', {
      method: 'POST',
      headers: srv.auth,
      body: JSON.stringify({ agent: 'sim', cwd: repo, name: 'Sim in repo' }),
    });
    assert.equal(r.status, 201);
    const simSession = r.body.session as SessionSnapshot;
    r = await jsonReq(srv.base, `/api/sessions/${simSession.id}/diff`, { headers: srv.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'mock');
    assert.equal(r.body.isRepo, true);
    assert.equal(r.body.filesChanged, 2);
    assert.ok(r.body.diff.includes('diff --git a/src/greeting.ts b/src/greeting.ts'));

    // A non-sim agent outside any repo falls back to the mock diff.
    r = await jsonReq(srv.base, '/api/sessions', {
      method: 'POST',
      headers: srv.auth,
      body: JSON.stringify({ agent: 'claude', cwd: srv.dir, name: 'Claude outside repo' }),
    });
    assert.equal(r.status, 201);
    const outside = r.body.session as SessionSnapshot;
    r = await jsonReq(srv.base, `/api/sessions/${outside.id}/diff`, { headers: srv.auth });
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'mock');
    assert.equal(r.body.isRepo, false);
    assert.equal(r.body.filesChanged, 2);
  } finally {
    await stopTest(srv);
  }
});

interface FakeSwResponse {
  status: number;
  ok: boolean;
  body: string;
  headers: { get(name: string): string | null };
  clone(): FakeSwResponse;
}

function fakeSwResponse(status: number, body: string, contentType: string): FakeSwResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    body,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    clone() {
      return fakeSwResponse(status, body, contentType);
    },
  };
}

test('service worker only caches successful HTML navigations as the offline shell', async () => {
  const listeners = new Map<string, (event: any) => void>();
  const shell = fakeSwResponse(200, '<!doctype html><title>pocketagent</title>', 'text/html; charset=utf-8');
  const store = new Map<string, FakeSwResponse>([['/', shell]]);
  const cache = {
    put: async (key: string, value: FakeSwResponse): Promise<void> => {
      store.set(String(key), value);
    },
    match: async (key: string): Promise<FakeSwResponse | undefined> => store.get(String(key)),
    addAll: async (): Promise<void> => {},
  };
  const caches = {
    open: async (): Promise<typeof cache> => cache,
    match: async (key: string): Promise<FakeSwResponse | undefined> => store.get(String(key)),
    keys: async (): Promise<string[]> => ['pocketagent-shell-v1'],
    delete: async (): Promise<boolean> => true,
  };
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (type: string, fn: (event: any) => void): void => {
      listeners.set(type, fn);
    },
    skipWaiting: async (): Promise<void> => {},
    clients: { claim: async (): Promise<void> => {} },
  };
  let network: () => Promise<FakeSwResponse> = async () => shell;
  const sandbox = {
    self,
    caches,
    fetch: () => network(),
    URL,
    Promise,
    console,
  };
  vm.runInNewContext(SW_JS, sandbox);
  assert.ok(listeners.has('fetch'), 'service worker registered a fetch handler');

  const flush = async (): Promise<void> => {
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const navigate = async (pathname: string, response: () => Promise<FakeSwResponse>): Promise<FakeSwResponse> => {
    network = response;
    let responded: Promise<FakeSwResponse> | undefined;
    listeners.get('fetch')?.({
      request: { method: 'GET', url: `https://app.test${pathname}`, mode: 'navigate' },
      respondWith: (p: Promise<FakeSwResponse>) => {
        responded = p;
      },
    });
    assert.ok(responded, `navigate ${pathname} respondWith called`);
    const out = await responded!;
    await flush();
    return out;
  };

  // 404 JSON navigation is passed through but must not replace the cached shell.
  const r404 = await navigate('/no-such-page', async () =>
    fakeSwResponse(404, '{"error":"not_found"}', 'application/json; charset=utf-8'),
  );
  assert.equal(r404.status, 404);
  assert.equal(store.get('/'), shell, '404 JSON navigation must not poison the cached shell');

  // Error pages, redirects and 200 JSON navigations must not be cached as the shell either.
  const r500 = await navigate('/err', async () => fakeSwResponse(500, '<html>oops</html>', 'text/html'));
  assert.equal(r500.status, 500);
  assert.equal(store.get('/'), shell, '500 HTML navigation must not be cached as the shell');
  const r302 = await navigate('/old', async () => fakeSwResponse(302, '', 'text/html'));
  assert.equal(r302.status, 302);
  assert.equal(store.get('/'), shell, 'redirect navigation must not be cached as the shell');
  const rJson = await navigate('/manifest.webmanifest', async () =>
    fakeSwResponse(200, '{"name":"PocketAgent"}', 'application/manifest+json'),
  );
  assert.equal(rJson.status, 200);
  assert.equal(store.get('/'), shell, '200 JSON navigation must not be cached as the shell');

  // Offline navigation falls back to the intact shell.
  const offline = await navigate('/?offline=1', async () => {
    throw new TypeError('Failed to fetch');
  });
  assert.equal(offline, shell, 'offline fallback serves the cached app shell');

  // A successful HTML shell navigation refreshes the cached '/' entry.
  const fresh = fakeSwResponse(200, '<!doctype html><title>pocketagent v2</title>', 'text/html; charset=utf-8');
  const ok = await navigate('/', async () => fresh);
  assert.equal(ok.status, 200);
  await flush();
  assert.equal(store.get('/')?.body, fresh.body, 'successful HTML navigation updates the cached shell');
  assert.equal(store.get('/')?.status, 200);
  assert.notEqual(store.get('/'), shell);
});
