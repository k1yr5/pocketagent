import fs from 'node:fs';
import path from 'node:path';

/** Writes a file atomically (temp file + rename), with a direct-write fallback. */
export function writeFileAtomicSync(file: string, data: string | Buffer, mode?: number): void {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  try {
    if (mode !== undefined) fs.writeFileSync(tmp, data, { mode });
    else fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    try {
      // Keep the requested mode on the fallback path too: state.json holds the
      // access token and is written with 0o600, which must not silently fall
      // back to the umask-derived default when the atomic rename fails.
      if (mode !== undefined) fs.writeFileSync(file, data, { mode });
      else fs.writeFileSync(file, data);
    } catch {
      throw err;
    }
  }
}

export function readJsonFileSync<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function safeUnlink(file: string): void {
  try {
    fs.unlinkSync(file);
  } catch {
    // ignore
  }
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

export function dirnameSafe(file: string): string {
  return path.dirname(file);
}
