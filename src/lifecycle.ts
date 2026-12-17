import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { FrameError } from './errors.ts';
import { json } from './files.ts';

/**
 * Interrupt cleanup. Long operations own child processes (Chromium, FFmpeg) and temporary
 * directories. Each registers a synchronous cleanup here; when the process is interrupted or
 * exits without unwinding, every cleanup runs, newest first. Cleanups must be synchronous because
 * neither a signal handler nor an exit handler can await.
 */
const cleanups = new Set<() => void>();

export function onInterrupt(cleanup: () => void): () => void {
  cleanups.add(cleanup);
  return () => cleanups.delete(cleanup);
}

function runCleanups(): void {
  for (const cleanup of [...cleanups].reverse()) {
    try {
      cleanup();
    } catch {
      // Keep running the remaining cleanups; the process is exiting either way.
    }
  }
  cleanups.clear();
}

/**
 * Run the cleanups on SIGINT, SIGTERM and SIGHUP, and on any other exit that skips them, such as
 * an uncaught exception. Only SIGKILL escapes; the next run on the same directory reaps that.
 */
export function installSignalHandlers(): void {
  process.on('exit', runCleanups);
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
    ['SIGHUP', 129],
  ] as const) {
    process.once(signal, () => {
      runCleanups();
      process.stderr.write(`frame: interrupted by ${signal}; cleaned up\n`);
      process.exit(code);
    });
  }
}

interface LockOwner {
  pid: number;
  /** Kernel start time of the owner (Linux). With the pid it tells a live owner from a reused pid. */
  start: string | null;
  operation: string;
  startedAt: string;
  /** Temporary directory of the owning run. A stale owner's processes and files are reaped by it. */
  work: string | null;
}

export interface Lock {
  /** Record the run's temporary directory so a later run can reap it if this process dies. */
  setWork(work: string): void;
  release(): void;
}

/** A process's start time in clock ticks since boot, which a later process with its pid does not share. */
function processStart(pid: number): string | null {
  if (process.platform !== 'linux') return null;
  try {
    // Fields after the parenthesized command name, which may itself contain spaces or parentheses.
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? null;
  } catch {
    return null;
  }
}

function alive(owner: LockOwner): boolean {
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  const start = owner.start === null ? null : processStart(owner.pid);
  return start === null || start === owner.start;
}

/** A lock file's owner, or undefined when the content is not one Frame wrote. */
function parseOwner(text: string): LockOwner | undefined {
  try {
    const o = JSON.parse(text) as Partial<LockOwner>;
    if (
      Number.isSafeInteger(o.pid) &&
      o.pid! > 0 &&
      (o.start === null || typeof o.start === 'string') &&
      typeof o.operation === 'string' &&
      typeof o.startedAt === 'string' &&
      (o.work === null || typeof o.work === 'string')
    )
      return o as LockOwner;
  } catch {
    // Not JSON: not a lock Frame wrote, so nobody owns it.
  }
  return undefined;
}

const WORK = /^\.frame-tmp-[A-Za-z0-9]{6}$/u;

/**
 * Kill processes whose command line mentions a dead run's work directory, then remove it. Frame
 * starts Chromium with a profile inside, and FFmpeg with an output inside, its work directory, so
 * this finds exactly the children of a run that died without cleaning up (for example after
 * SIGKILL). Only a work directory directly inside the lock's directory is touched.
 */
function reap(directory: string, work: string | null): void {
  if (!work || dirname(work) !== directory || !WORK.test(basename(work))) return;
  if (process.platform === 'linux') {
    for (const entry of readdirSync('/proc')) {
      const pid = Number(entry);
      if (!Number.isInteger(pid) || pid === process.pid) continue;
      try {
        if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(work)) process.kill(pid, 'SIGKILL');
      } catch {
        // The process exited while scanning, or belongs to another user.
      }
    }
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}

/** Write a file whole: it appears complete or not at all, so a reader never sees a partial owner. */
function publish(path: string, text: string): void {
  const staged = `${path}.${process.pid}.new`;
  writeFileSync(staged, text);
  renameSync(staged, path);
}

const CLAIM = /^\.lock-[0-9a-f]{12}$/u;

/**
 * An exclusive, interruption-safe lock on a directory. Each contender publishes its own claim
 * file, `.lock-<random>`, recording its owner, then lists the claims: if another live claim
 * exists it withdraws and reports LOCKED. Claims are removed only by their owner or, once the
 * owner process is gone, by anyone, after reaping the dead run's leftovers. Because no process
 * ever removes a live claim, two contenders can never both hold the lock. Contenders that arrive
 * at the same instant all withdraw; each retries after a random pause, so one of them gets it.
 */
export function acquireLock(directory: string, operation: string): Lock {
  for (let attempt = 1; ; attempt++) {
    try {
      return claimLock(directory, operation);
    } catch (error) {
      if (!(error instanceof FrameError) || error.code !== 'LOCKED' || attempt === 4) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 + Math.random() * 40);
    }
  }
}

function claimLock(directory: string, operation: string): Lock {
  const owner: LockOwner = {
    pid: process.pid,
    start: processStart(process.pid),
    operation,
    startedAt: new Date().toISOString(),
    work: null,
  };
  const path = join(directory, `.lock-${randomBytes(6).toString('hex')}`);
  publish(path, json(owner));
  const release = () => rmSync(path, { force: true });
  let holder: LockOwner | undefined;
  for (const name of readdirSync(directory).filter(n => CLAIM.test(n) && n !== basename(path))) {
    const other = join(directory, name);
    let text: string;
    try {
      text = readFileSync(other, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const previous = parseOwner(text);
    if (previous && alive(previous)) holder ??= previous;
    else {
      reap(directory, previous?.work ?? null);
      rmSync(other, { force: true });
    }
  }
  if (holder) {
    release();
    throw new FrameError(
      'LOCKED',
      `${directory} is in use by ${holder.operation} (pid ${holder.pid}, since ${holder.startedAt})`,
      { hint: 'Wait for that command to finish, or stop it.' },
    );
  }
  const disposeInterrupt = onInterrupt(release);
  return {
    setWork(work) {
      owner.work = work;
      publish(path, json(owner));
    },
    release() {
      disposeInterrupt();
      release();
    },
  };
}
