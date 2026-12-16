import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, type Stats } from 'node:fs';
import { join } from 'node:path';
import { FrameError } from './errors.ts';

/** lstat that returns undefined for a missing path. Symbolic links are never followed. */
export function stat(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export function requireDirectory(path: string): string {
  if (!stat(path)?.isDirectory()) throw new FrameError('UNSAFE_PATH', `Expected a real directory: ${path}`);
  return path;
}

export function requireFile(path: string): string {
  if (!stat(path)?.isFile()) throw new FrameError('UNSAFE_PATH', `Expected a regular file: ${path}`);
  return path;
}

/** Create a directory if it is missing; an existing symlink or file is refused. */
export function ensureDirectory(path: string): string {
  try {
    mkdirSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return requireDirectory(path);
}

/** Resolve a relative path below a real root, refusing traversal, symlinks and non-files. */
export function safeFile(root: string, relative: string): string {
  const parts = relative.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.includes('\\') || /[\u0000-\u001f]/u.test(p)))
    throw new FrameError('UNSAFE_PATH', `Invalid local path: ${relative}`);
  requireDirectory(root);
  let path = root;
  for (const [i, part] of parts.entries()) {
    path = join(path, part);
    const s = stat(path);
    const last = i === parts.length - 1;
    if (!s || s.isSymbolicLink() || !(last ? s.isFile() : s.isDirectory()))
      throw new FrameError('UNSAFE_PATH', `Not a regular local file: ${relative}`);
  }
  return path;
}

/** SHA-256 of a regular file with bounded memory. */
export function hashFile(path: string): string {
  requireFile(path);
  const hash = createHash('sha256');
  const fd = openSync(path, 'r');
  const buffer = Buffer.allocUnsafe(1 << 20);
  try {
    for (let n = readSync(fd, buffer); n > 0; n = readSync(fd, buffer)) hash.update(buffer.subarray(0, n));
    return hash.digest('hex');
  } finally {
    closeSync(fd);
  }
}

export function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** The last lines of a log, for an error message that shows its cause. Empty if unreadable. */
export function logTail(path: string, bytes = 800): string {
  try {
    const text = readFileSync(path, 'utf8');
    return text.slice(-bytes).split('\n').slice(1).join('\n').trim() || text.trim();
  } catch {
    return '';
  }
}
