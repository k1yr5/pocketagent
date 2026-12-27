import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeFileAtomicSync } from './fsutil.js';

export const STATE_DIR_NAME = '.pocketagent';
export const SERVER_STATE_FILE = 'server.json';

export interface ServerState {
  name: 'pocketagent';
  version: string;
  pid: number;
  /** Bind host (127.0.0.1 by default, 0.0.0.0 with --host). */
  host: string;
  port: number;
  token: string;
  /** URL used by `pair`/`doctor` for local health checks. */
  localUrl: string;
  /** Primary phone URL, token included. */
  primaryUrl: string;
  urls: string[];
  publicUrl?: string;
  startedAt: number;
  agent: string;
}

export function expandHome(input: string): string {
  if (input === '~') return os.homedir();
  if (input.startsWith('~/') || input.startsWith('~\\')) return path.join(os.homedir(), input.slice(2));
  return input;
}

/** Walks up from `start` looking for an existing `.pocketagent` directory. */
export function findStateDir(start = process.cwd()): string {
  let dir = path.resolve(start);
  for (let depth = 0; depth < 32; depth += 1) {
    const candidate = path.join(dir, STATE_DIR_NAME);
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      // keep walking
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(path.resolve(start), STATE_DIR_NAME);
}

export function serverStatePath(stateDir: string): string {
  return path.join(path.resolve(stateDir), SERVER_STATE_FILE);
}

export function readServerState(stateDir: string): ServerState | null {
  try {
    const raw = JSON.parse(fs.readFileSync(serverStatePath(stateDir), 'utf8')) as Partial<ServerState>;
    if (
      !raw ||
      typeof raw.token !== 'string' ||
      raw.token.trim() === '' ||
      typeof raw.port !== 'number' ||
      !Number.isInteger(raw.port) ||
      raw.port < 1 ||
      raw.port > 65535
    ) {
      return null;
    }
    return raw as ServerState;
  } catch {
    return null;
  }
}

export function writeServerState(stateDir: string, state: ServerState): string {
  fs.mkdirSync(stateDir, { recursive: true });
  const file = serverStatePath(stateDir);
  writeFileAtomicSync(file, `${JSON.stringify(state, null, 2)}\n`, 0o600);
  return file;
}

/** Removes server.json only when it still belongs to this process/token. */
export function removeServerState(stateDir: string, pid = process.pid, token?: string): boolean {
  const file = serverStatePath(stateDir);
  const current = readServerState(stateDir);
  if (!current) return false;
  if (current.pid !== pid) return false;
  if (token !== undefined && current.token !== token) return false;
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}
