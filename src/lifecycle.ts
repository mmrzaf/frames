import { readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FrameError } from './errors.ts';
import { json } from './files.ts';

/**
 * Interrupt cleanup. Long operations own child processes (Chromium, FFmpeg) and temporary
 * directories. Each registers a synchronous cleanup here; on SIGINT/SIGTERM/SIGHUP every cleanup
 * runs, newest first, before the process exits. Cleanups must be synchronous because a signal
 * handler cannot await.
 */
const cleanups = new Set<() => void>();

export function onInterrupt(cleanup: () => void): () => void {
  cleanups.add(cleanup);
  return () => cleanups.delete(cleanup);
}

export function installSignalHandlers(): void {
  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
    ['SIGHUP', 129],
  ] as const) {
    process.once(signal, () => {
      for (const cleanup of [...cleanups].reverse()) {
        try {
          cleanup();
        } catch {
          // Keep running the remaining cleanups; the process is exiting either way.
        }
      }
      process.stderr.write(`frame: interrupted by ${signal}; cleaned up\n`);
      process.exit(code);
    });
  }
}

interface LockOwner {
  pid: number;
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

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Kill processes whose command line mentions the work directory. Frame starts Chromium with a
 * profile inside, and FFmpeg with an output inside, its work directory, so this finds exactly the
 * children of a run that died without cleaning up (for example after SIGKILL). Linux only.
 */
function reap(work: string): number {
  let killed = 0;
  if (process.platform === 'linux') {
    for (const entry of readdirSync('/proc')) {
      const pid = Number(entry);
      if (!Number.isInteger(pid) || pid === process.pid) continue;
      try {
        if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(work)) {
          process.kill(pid, 'SIGKILL');
          killed++;
        }
      } catch {
        // The process exited while scanning, or belongs to another user.
      }
    }
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  return killed;
}

/**
 * An exclusive, interruption-safe lock file. The owner is recorded in the file; a lock whose owner
 * process no longer exists is stale and is reclaimed after reaping the dead run's leftovers.
 */
export function acquireLock(directory: string, operation: string): Lock {
  const path = join(directory, '.lock');
  const owner: LockOwner = { pid: process.pid, operation, startedAt: new Date().toISOString(), work: null };
  for (let attempt = 0; ; attempt++) {
    try {
      writeFileSync(path, json(owner), { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || attempt > 0) throw error;
      let previous: LockOwner | undefined;
      try {
        previous = JSON.parse(readFileSync(path, 'utf8')) as LockOwner;
      } catch {
        // An unreadable lock was written by a process that died mid-write; treat it as stale.
      }
      if (previous && previous.pid !== process.pid && alive(previous.pid))
        throw new FrameError(
          'LOCKED',
          `${directory} is in use by ${previous.operation} (pid ${previous.pid}, since ${previous.startedAt})`,
          { hint: 'Wait for that command to finish, or stop it.' },
        );
      if (previous?.work) reap(previous.work);
      unlinkSync(path);
    }
  }
  const release = () => rmSync(path, { force: true });
  const disposeInterrupt = onInterrupt(release);
  return {
    setWork(work) {
      owner.work = work;
      writeFileSync(path, json(owner));
    },
    release() {
      disposeInterrupt();
      release();
    },
  };
}
