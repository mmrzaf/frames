import { readdirSync, rmdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { FrameError } from './errors.ts';
import { stat } from './files.ts';
import { acquireLock } from './lifecycle.ts';
import type { Project } from './project.ts';

/** Delete a production's generated build/ directory. Sources and assets are never touched. */
export function cleanProject(project: Project): { ok: true; id: string; removed: boolean } {
  const build = join(project.directory, 'build');
  const s = stat(build);
  if (!s) return { ok: true, id: project.id, removed: false };
  if (!s.isDirectory()) throw new FrameError('UNSAFE_PATH', `${build} is not a real directory`);
  // Taking the render lock refuses to clean under a running render and reaps a dead one.
  const lock = acquireLock(build, 'clean');
  try {
    for (const entry of readdirSync(build))
      if (!entry.startsWith('.lock-')) rmSync(join(build, entry), { recursive: true, force: true });
  } finally {
    lock.release();
  }
  rmdirSync(build);
  return { ok: true, id: project.id, removed: true };
}
