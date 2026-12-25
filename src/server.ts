import http from 'node:http';
import path from 'node:path';
import { extractToken, generateToken, timingSafeTokenEqual } from './auth.js';
import { HttpError, PocketAgentError, SessionNotFoundError } from './errors.js';
import { getIconPng, ICON_SVG } from './icons.js';
import { SessionManager, type SessionManagerOptions } from './manager.js';
import { buildAccessUrls, listNetworkAddresses, type AccessUrls } from './network.js';
import { getIndexHtml, getManifestJson, SW_JS } from './pwa.js';
import { RateLimiter } from './rate-limit.js';
import { removeServerState, writeServerState } from './state.js';
import type { CreateSessionInput } from './types.js';
import { NAME, VERSION } from './version.js';

export interface ServeOptions {
  port?: number;
  host?: string;
  agent?: string;
  cwd?: string;
  stateDir?: string;
  token?: string;
  publicUrl?: string;
  stripAnsi?: boolean;
  maxBufferLines?: number;
  simDelayMs?: number;
  interactiveIdleMs?: number;
  interactiveStartupMs?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  heartbeatMs?: number;
  quiet?: boolean;
  writeStateFile?: boolean;
  loadPersisted?: boolean;
}

export interface PocketAgentServer {
  server: http.Server;
  manager: SessionManager;
  token: string;
  host: string;
  port: number;
  /** Primary phone URL including ?token=… */
  url: string;
  /** All candidate URLs including ?token=… */
  urls: string[];
  localUrl: string;
  access: AccessUrls;
  stateDir: string;
  stateFile: string | null;
  startedAt: number;
  close(): Promise<void>;
}

interface SseClient {
  res: http.ServerResponse;
  sessionId: string;
}

const DEFAULT_PORT = 8787;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_RATE_LIMIT_MAX = 180;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_HEARTBEAT_MS = 15_000;
const MAX_BODY_BYTES = 256 * 1024;

const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  if (res.writableEnded || res.destroyed) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

function sendBuffer(
  res: http.ServerResponse,
  status: number,
  contentType: string,
  body: Buffer | string,
  extraHeaders: Record<string, string> = {},
): void {
  if (res.writableEnded || res.destroyed) return;
  const buf = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': buf.length,
    ...extraHeaders,
  });
  res.end(buf);
}

function setSecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
}

function readJsonBody(req: http.IncomingMessage, limit = MAX_BODY_BYTES): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;

    const fail = (err: Error): void => {
      if (done) return;
      done = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        // Do not pause the request: keep discarding incoming bytes so the client can
        // finish its upload and read the 413 without a reset. The error forces
        // Connection: close because the request body was not consumed as JSON.
        fail(
          new HttpError(413, 'payload_too_large', `Request body is larger than ${limit} bytes.`, {
            Connection: 'close',
          }),
        );
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text === '') {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'invalid_json', 'Request body must be valid JSON.'));
      }
    });
    req.on('error', (err) => fail(err));
    req.on('aborted', () => fail(new HttpError(400, 'request_aborted', 'Request was aborted.')));
  });
}

function parseSinceParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) return 0;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseSinceHeaderOrQuery(req: http.IncomingMessage, url: URL): number {
  const header = req.headers['last-event-id'];
  const headerValue = Array.isArray(header) ? header[0] : header;
  if (headerValue && /^\d+$/.test(headerValue.trim())) {
    return parseSinceParam(headerValue.trim());
  }
  return parseSinceParam(url.searchParams.get('since'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function writeSse(res: http.ServerResponse, event: string, data: unknown, id?: number): void {
  if (res.writableEnded || res.destroyed) return;
  let frame = '';
  if (id !== undefined) frame += `id: ${id}\n`;
  frame += `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  try {
    res.write(frame);
  } catch {
    // socket closed between checks; the close handler cleans up
  }
}

function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.replace(/\/+$/, '') || '/';
  return pathname;
}

export async function startServer(options: ServeOptions = {}): Promise<PocketAgentServer> {
  const startedAt = Date.now();
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host && options.host.trim() !== '' ? options.host.trim() : DEFAULT_HOST;
  const defaultAgent = options.agent?.trim() || 'sim';
  const defaultCwd = path.resolve(options.cwd ?? process.cwd());
  const stateDir = path.resolve(options.stateDir ?? path.join(process.cwd(), '.pocketagent'));
  const token =
    options.token && options.token.trim() !== ''
      ? options.token.trim()
      : process.env.POCKETAGENT_TOKEN && process.env.POCKETAGENT_TOKEN.trim() !== ''
        ? process.env.POCKETAGENT_TOKEN.trim()
        : generateToken();
  const quiet = options.quiet === true;
  const rateLimitMax = Math.max(1, Math.floor(options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX));
  const rateLimitWindowMs = Math.max(1000, Math.floor(options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS));
  const heartbeatMs = Math.max(1000, Math.floor(options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS));

  const managerOptions: SessionManagerOptions = {
    stateDir,
    defaultCwd,
    defaultAgent,
    stripAnsi: options.stripAnsi ?? false,
    maxBufferLines: options.maxBufferLines,
    simDelayMs: options.simDelayMs,
    interactiveIdleMs: options.interactiveIdleMs,
    interactiveStartupMs: options.interactiveStartupMs,
    loadPersisted: options.loadPersisted ?? true,
    // Persisted recovery side effects are applied only after the listener and state file
    // are owned by this instance, so a failed bind (EADDRINUSE) cannot corrupt live state.
    deferRecovery: true,
  };
  const manager = new SessionManager(managerOptions);
  const limiter = new RateLimiter(rateLimitMax, rateLimitWindowMs);
  const sseClients = new Set<SseClient>();
  let closing: Promise<void> | null = null;

  // -------------------------------------------------------------------------
  // API request handling
  // -------------------------------------------------------------------------

  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, pathname: string): Promise<void> {
    // Health is public: it exposes no session data and lets pair/doctor probe liveness.
    if (pathname === '/api/health') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'method_not_allowed', message: 'Use GET /api/health.' }, { Allow: 'GET' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        name: NAME,
        version: VERSION,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        time: new Date().toISOString(),
      });
      return;
    }

    const provided = extractToken(req.headers, url);
    if (!timingSafeTokenEqual(provided, token)) {
      sendJson(
        res,
        401,
        { error: 'unauthorized', message: 'Missing or invalid token. Pass Authorization: Bearer <token> or ?token=<token>.' },
        { 'WWW-Authenticate': 'Bearer realm="pocketagent"' },
      );
      return;
    }

    if (pathname === '/api/info') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'method_not_allowed', message: 'Use GET /api/info.' }, { Allow: 'GET' });
        return;
      }
      sendJson(res, 200, {
        name: NAME,
        version: VERSION,
        defaultAgent,
        defaultCwd: manager.defaultCwd,
        stripAnsi: manager.stripAnsi,
        maxBufferLines: manager.maxBufferLines,
        simDelayMs: manager.simDelayMs,
        interactiveIdleMs: manager.interactiveIdleMs,
        platform: process.platform,
        host,
        port: actualPort,
      });
      return;
    }

    if (pathname === '/api/sessions') {
      if (method === 'GET') {
        sendJson(res, 200, { sessions: manager.listSessions() });
        return;
      }
      if (method === 'POST') {
        const body = await readJsonBody(req);
        if (!isRecord(body)) throw new HttpError(400, 'invalid_body', 'Request body must be a JSON object.');
        const input: CreateSessionInput = {};
        if (body.agent !== undefined) {
          if (typeof body.agent !== 'string') throw new HttpError(400, 'invalid_body', '"agent" must be a string.');
          input.agent = body.agent;
        }
        if (body.cwd !== undefined) {
          if (typeof body.cwd !== 'string') throw new HttpError(400, 'invalid_body', '"cwd" must be a string.');
          input.cwd = body.cwd;
        }
        if (body.name !== undefined) {
          if (typeof body.name !== 'string') throw new HttpError(400, 'invalid_body', '"name" must be a string.');
          input.name = body.name;
        }
        if (body.stripAnsi !== undefined) {
          if (typeof body.stripAnsi !== 'boolean') throw new HttpError(400, 'invalid_body', '"stripAnsi" must be a boolean.');
          input.stripAnsi = body.stripAnsi;
        }
        const session = manager.createSession(input);
        sendJson(res, 201, { session }, { Location: `/api/sessions/${session.id}` });
        return;
      }
      sendJson(res, 405, { error: 'method_not_allowed', message: 'Use GET or POST /api/sessions.' }, { Allow: 'GET, POST' });
      return;
    }

    const match = /^\/api\/sessions\/([^/]+)(?:\/(stream|prompt|stop|diff))?$/.exec(pathname);
    if (!match) {
      sendJson(res, 404, { error: 'not_found', message: `No API route for ${method} ${pathname}.` });
      return;
    }

    let id: string;
    try {
      id = decodeURIComponent(match[1] ?? '');
    } catch {
      throw new HttpError(400, 'bad_request', 'Invalid session id encoding.');
    }
    if (id === '') throw new HttpError(400, 'bad_request', 'Session id is required.');
    const action = match[2];

    if (!action) {
      if (method === 'GET') {
        const since = parseSinceParam(url.searchParams.get('since'));
        const detail = manager.detail(id, since);
        if (!detail) throw new SessionNotFoundError(id);
        sendJson(res, 200, detail);
        return;
      }
      if (method === 'DELETE') {
        const deleted = await manager.deleteSession(id);
        if (!deleted) throw new SessionNotFoundError(id);
        sendJson(res, 200, { ok: true, id });
        return;
      }
      sendJson(res, 405, { error: 'method_not_allowed', message: 'Use GET or DELETE for a session.' }, { Allow: 'GET, DELETE' });
      return;
    }

    if (action === 'prompt') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'method_not_allowed', message: 'Use POST /api/sessions/:id/prompt.' }, { Allow: 'POST' });
        return;
      }
      const body = await readJsonBody(req);
      if (!isRecord(body)) throw new HttpError(400, 'invalid_body', 'Request body must be a JSON object.');
      const promptText = body.prompt !== undefined ? body.prompt : body.text;
      const result = manager.prompt(id, promptText);
      sendJson(res, 202, { ok: true, ...result });
      return;
    }

    if (action === 'stop') {
      if (method !== 'POST') {
        sendJson(res, 405, { error: 'method_not_allowed', message: 'Use POST /api/sessions/:id/stop.' }, { Allow: 'POST' });
        return;
      }
      // Drain an optional JSON body so keep-alive connections stay healthy.
      await readJsonBody(req).catch((err: unknown) => {
        if (err instanceof HttpError && err.statusCode === 413) res.setHeader('Connection', 'close');
        return {};
      });
      const result = await manager.stopSession(id);
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (action === 'diff') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'method_not_allowed', message: 'Use GET /api/sessions/:id/diff.' }, { Allow: 'GET' });
        return;
      }
      sendJson(res, 200, manager.getDiff(id));
      return;
    }

    if (action === 'stream') {
      if (method !== 'GET') {
        sendJson(res, 405, { error: 'method_not_allowed', message: 'Use GET /api/sessions/:id/stream (SSE).' }, { Allow: 'GET' });
        return;
      }
      handleStream(req, res, url, id);
      return;
    }

    sendJson(res, 404, { error: 'not_found', message: 'Unknown session action.' });
  }

  function handleStream(req: http.IncomingMessage, res: http.ServerResponse, url: URL, id: string): void {
    if (!manager.getSession(id)) throw new SessionNotFoundError(id);
    const since = parseSinceHeaderOrQuery(req, url);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();
    req.socket.setNoDelay?.(true);
    req.socket.setTimeout?.(0);

    const client: SseClient = { res, sessionId: id };
    sseClients.add(client);
    let closed = false;
    let unsubscribe: (() => void) | null = null;
    let lastSent = since;

    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      if (unsubscribe) unsubscribe();
      sseClients.delete(client);
    };

    res.write('retry: 2500\n\n');

    unsubscribe = manager.subscribe(id, (event) => {
      if (closed || res.writableEnded || res.destroyed) return;
      if (event.type === 'line') {
        if (event.line.seq > lastSent) {
          lastSent = event.line.seq;
          writeSse(res, 'line', event.line, event.line.seq);
        }
      } else if (event.type === 'state') {
        writeSse(res, 'state', event.session);
      } else if (event.type === 'deleted') {
        writeSse(res, 'deleted', { id: event.id });
        cleanup();
        if (!res.writableEnded) res.end();
      }
    });

    if (!unsubscribe) {
      cleanup();
      if (!res.writableEnded) res.end();
      return;
    }

    // Initial state, replay of missed lines, then a final state frame.
    const initial = manager.getSession(id);
    if (initial) writeSse(res, 'state', initial);
    const missed = manager.linesSince(id, since) ?? [];
    for (const line of missed) {
      if (line.seq > lastSent) {
        lastSent = line.seq;
        writeSse(res, 'line', line, line.seq);
      }
    }
    const latest = manager.getSession(id);
    if (latest) writeSse(res, 'state', latest);

    if (!closed) {
      res.on('close', cleanup);
      res.on('error', cleanup);
      req.on('error', cleanup);
    }
  }

  // -------------------------------------------------------------------------
  // Static PWA shell
  // -------------------------------------------------------------------------

  function handleStatic(res: http.ServerResponse, method: string, pathname: string): void {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed', message: 'Static assets are read-only.' }, { Allow: 'GET, HEAD' });
      return;
    }
    switch (pathname) {
      case '/':
      case '/index.html': {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Content-Security-Policy': HTML_CSP,
        });
        res.end(method === 'HEAD' ? undefined : indexHtml);
        return;
      }
      case '/manifest.webmanifest': {
        sendBuffer(res, 200, 'application/manifest+json; charset=utf-8', manifestJson, { 'Cache-Control': 'no-cache' });
        return;
      }
      case '/sw.js': {
        sendBuffer(res, 200, 'text/javascript; charset=utf-8', SW_JS, {
          'Cache-Control': 'no-cache',
          'Service-Worker-Allowed': '/',
        });
        return;
      }
      case '/icon-192.png':
      case '/favicon.ico':
      case '/favicon.png': {
        sendBuffer(res, 200, 'image/png', icon192, { 'Cache-Control': 'public, max-age=86400' });
        return;
      }
      case '/icon-512.png': {
        sendBuffer(res, 200, 'image/png', icon512, { 'Cache-Control': 'public, max-age=86400' });
        return;
      }
      case '/icon.svg': {
        sendBuffer(res, 200, 'image/svg+xml; charset=utf-8', ICON_SVG, { 'Cache-Control': 'public, max-age=86400' });
        return;
      }
      default: {
        sendJson(res, 404, { error: 'not_found', message: `No route for GET ${pathname}.` });
      }
    }
  }

  // -------------------------------------------------------------------------
  // HTTP server
  // -------------------------------------------------------------------------

  const indexHtml = getIndexHtml();
  const manifestJson = getManifestJson();
  const icon192 = getIconPng(192);
  const icon512 = getIconPng(512);

  async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      sendJson(res, 400, { error: 'bad_request', message: 'Malformed request URL.' });
      return;
    }
    const pathname = normalizePathname(url.pathname);
    setSecurityHeaders(res);

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const ip = req.socket.remoteAddress ?? 'unknown';
      const limit = limiter.consume(ip);
      res.setHeader('X-RateLimit-Limit', String(limit.limit));
      res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(limit.resetAt / 1000)));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        sendJson(res, 429, {
          error: 'rate_limited',
          message: `Too many requests from ${ip}. Retry in ${limit.retryAfterSec}s.`,
        });
        return;
      }
      await handleApi(req, res, method, url, pathname);
      return;
    }

    handleStatic(res, method, pathname);
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err: unknown) => {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (err instanceof PocketAgentError) {
        sendJson(res, err.statusCode, { error: err.code, message: err.message });
        return;
      }
      if (err instanceof HttpError) {
        sendJson(res, err.statusCode, { error: err.code, message: err.message }, err.headers);
        return;
      }
      if (!quiet) console.error('[pocketagent] request error:', err);
      sendJson(res, 500, { error: 'internal_error', message: 'Internal server error.' });
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error): void => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  } catch (err) {
    await manager.close();
    throw err;
  }

  const address = server.address();
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;
  const access = buildAccessUrls({ bindHost: host, port: actualPort, token, publicUrl: options.publicUrl });

  let stateFile: string | null = null;
  try {
    if (options.writeStateFile !== false) {
      stateFile = writeServerState(stateDir, {
        name: 'pocketagent',
        version: VERSION,
        pid: process.pid,
        host,
        port: actualPort,
        token,
        localUrl: access.localUrl,
        primaryUrl: access.primaryUrl,
        urls: access.urls,
        ...(options.publicUrl ? { publicUrl: options.publicUrl } : {}),
        startedAt,
        agent: defaultAgent,
      });
    }
    manager.applyStartupRecovery();
  } catch (err) {
    // Post-listen setup failed (e.g. server.json unwritable): tear down the listener and
    // manager before rethrowing so the CLI exits instead of leaving an orphan server.
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 1500);
      timer.unref?.();
      server.close(() => finish());
      server.closeAllConnections?.();
    });
    await manager.close();
    if (stateFile) removeServerState(stateDir, process.pid, token);
    throw err;
  }

  const heartbeat = setInterval(() => {
    for (const client of sseClients) {
      if (client.res.writableEnded || client.res.destroyed) continue;
      try {
        client.res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        // close handler will clean up
      }
    }
  }, heartbeatMs);
  heartbeat.unref?.();

  server.on('error', (err) => {
    if (!quiet) console.error('[pocketagent] server error:', err);
  });

  function close(): Promise<void> {
    if (closing) return closing;
    closing = (async () => {
      clearInterval(heartbeat);
      for (const client of [...sseClients]) {
        writeSse(client.res, 'shutdown', { ok: true });
        try {
          client.res.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      await manager.close();
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, 1500);
        timer.unref?.();
        server.close(() => finish());
        server.closeAllConnections?.();
      });
      if (stateFile) removeServerState(stateDir, process.pid, token);
    })();
    return closing;
  }

  return {
    server,
    manager,
    token,
    host,
    port: actualPort,
    url: access.primaryUrl,
    urls: access.urls,
    localUrl: access.localUrl,
    access,
    stateDir,
    stateFile,
    startedAt,
    close,
  };
}

/** Exposed for CLI banner and tests. */
export function describeNetwork(port: number): ReturnType<typeof listNetworkAddresses> {
  return listNetworkAddresses(port);
}
