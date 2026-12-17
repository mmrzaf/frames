import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FrameError, usage } from '../errors.ts';
import { ensureDirectory, json, stat } from '../files.ts';
import { acquireLock, onInterrupt } from '../lifecycle.ts';
import type { Project } from '../project.ts';

function assetName(name: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name) || name.length > 64)
    usage(`Invalid asset name "${name}"`, 'Use 1–64 lowercase letters, digits and inner hyphens.');
  return name;
}

/**
 * Publish a new, immutable asset directory `assets/<category>/<name>/`: the files plus a
 * metadata.json recording how they were made. `make` writes into `staged` and returns the
 * metadata. Existing assets are never replaced; a failed run leaves nothing behind.
 */
export async function publishAsset<T extends object>(
  project: Project,
  category: 'captures' | 'media',
  name: string,
  make: (staged: string, target: string, work: string) => Promise<T>,
): Promise<T> {
  assetName(name);
  const parent = ensureDirectory(join(ensureDirectory(join(project.directory, 'assets')), category));
  const target = join(parent, name);
  const exists = () => {
    if (stat(target))
      throw new FrameError('EXISTS', `Asset ${relative(project.directory, target)} already exists`, {
        hint: 'Choose a new --name; assets are never overwritten.',
      });
  };
  exists();
  const lock = acquireLock(parent, `${category} ${name}`);
  let work: string | undefined;
  let disposeWork = () => {};
  try {
    const directory = mkdtempSync(join(parent, '.frame-tmp-'));
    work = directory;
    disposeWork = onInterrupt(() => rmSync(directory, { recursive: true, force: true }));
    lock.setWork(directory);
    const staged = join(directory, name);
    mkdirSync(staged);
    const result = await make(staged, target, directory);
    // Stored provenance uses production-relative paths; the CLI result keeps absolute ones.
    const portable = JSON.parse(
      JSON.stringify(result, (_key, value) =>
        typeof value === 'string' && value.startsWith(`${target}/`)
          ? relative(project.directory, value)
          : value,
      ),
    );
    writeFileSync(join(staged, 'metadata.json'), json(portable));
    exists();
    renameSync(staged, target);
    return result;
  } finally {
    if (work) rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    disposeWork();
    lock.release();
  }
}
