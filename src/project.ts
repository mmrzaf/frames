import { constants, copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Format,
  type Manifest,
  parseManifest,
  parseWorkspace,
  readJson,
  SCHEMA_VERSION,
  type WorkspaceConfig,
} from './config.ts';
import { FrameError, messageOf } from './errors.ts';
import { ensureDirectory, json, requireDirectory, requireFile, stat } from './files.ts';

/** The Frame checkout. The CLI resolves everything from here, not from the working directory. */
export const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Productions live in videos/ (yours) and examples/ (bundled references, IDs start "examples/"). */
const EXAMPLES = 'examples';
const ENTRY = 'src/index.ts';
/**
 * The folder beside productions that they share: components, style, fonts, sound. A series keeps
 * its kit in videos/<series>/shared/. It is not a production, and no ID may use the name.
 */
const SHARED = 'shared';

export interface Project {
  id: string;
  directory: string;
  manifest: Manifest;
  /** The shared/ folder beside the production, when there is one. */
  shared: string | null;
}

export interface Discovery {
  projects: Project[];
  invalid: { id: string; error: string }[];
}

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** IDs are lowercase hyphenated segments, optionally grouped with "/" (e.g. "promo/intro"). */
export function validateId(id: string): string[] {
  const parts = id.split('/');
  if (id.length > 240 || !parts.every(s => SEGMENT.test(s) && s.length <= 64))
    throw new FrameError('INVALID_ID', `Invalid production ID "${id}"`, {
      exitCode: 2,
      hint: 'Use lowercase letters, digits and hyphens, with optional "/" groups, e.g. promo/intro.',
    });
  if (parts.includes(SHARED))
    throw new FrameError('INVALID_ID', `"${SHARED}" is reserved for the folder productions share`, {
      exitCode: 2,
      hint: 'Choose another name.',
    });
  return parts;
}

export function workspace(root = ROOT): WorkspaceConfig {
  requireDirectory(root);
  return parseWorkspace(readJson(join(root, 'frame.json')));
}

/** The real directory an ID refers to, whether or not a production exists there yet. */
function locate(root: string, id: string, create = false): string {
  const parts = validateId(id);
  const [base, rest] =
    parts[0] === EXAMPLES && parts.length > 1 ? [EXAMPLES, parts.slice(1)] : ['videos', parts];
  let current = create ? ensureDirectory(join(root, base)) : requireDirectory(join(root, base));
  for (const [i, part] of rest.entries()) {
    if (stat(join(current, 'video.json')))
      throw new FrameError('NESTED_PRODUCTION', `Productions cannot be nested inside ${current}`);
    current = join(current, part);
    if (i < rest.length - 1) {
      if (create) ensureDirectory(current);
      else requireDirectory(current);
    }
  }
  return current;
}

export function loadProject(root: string, id: string): Project {
  let directory: string;
  try {
    directory = requireDirectory(locate(root, id));
  } catch (error) {
    if (error instanceof FrameError && error.code === 'UNSAFE_PATH')
      throw new FrameError('NOT_FOUND', `No production "${id}"`, {
        hint: 'Run ./bin/frame list to see productions, or ./bin/frame new <id> to create one.',
      });
    throw error;
  }
  const manifest = parseManifest(readJson(join(directory, 'video.json')), `${id}/video.json`);
  requireFile(join(directory, ENTRY));
  const shared = join(dirname(directory), SHARED);
  return { id, directory, manifest, shared: stat(shared) ? requireDirectory(shared) : null };
}

export interface CreateOptions extends Partial<Format> {
  title?: string;
}

/** Scaffold a production. Never overwrites; on failure nothing is left behind. */
export function createProject(root: string, id: string, options: CreateOptions = {}): Project {
  const config = workspace(root);
  const { title, ...format } = options;
  const manifest = parseManifest({
    schemaVersion: SCHEMA_VERSION,
    title: title ?? validateId(id).at(-1)!.replaceAll('-', ' '),
    ...config.defaults,
    ...format,
  });
  const template = requireFile(join(root, 'template', 'index.ts'));
  const directory = locate(root, id, true);
  try {
    mkdirSync(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new FrameError('EXISTS', `Production "${id}" already exists`, { hint: 'Choose another ID.' });
    throw error;
  }
  try {
    mkdirSync(join(directory, 'src'));
    mkdirSync(join(directory, 'assets'));
    copyFileSync(template, join(directory, ENTRY), constants.COPYFILE_EXCL);
    writeFileSync(
      join(directory, 'brief.md'),
      `# ${manifest.title}\n\nIntent, audience, tone and constraints.\n`,
      {
        flag: 'wx',
      },
    );
    // The manifest is written last, so discovery never sees a half-made production.
    writeFileSync(join(directory, 'video.json'), json(manifest), { flag: 'wx' });
    return loadProject(root, id);
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw new FrameError('CREATE_FAILED', `Could not create "${id}": ${messageOf(error)}`);
  }
}

/** Every production below videos/ and examples/, plus the ones that fail to load and why. */
export function discover(root: string): Discovery {
  const result: Discovery = { projects: [], invalid: [] };
  function walk(directory: string, prefix: string[]): void {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'build' || entry.name === SHARED) continue;
      const id = [...prefix, entry.name].join('/');
      if (entry.isSymbolicLink()) {
        result.invalid.push({ id, error: 'symbolic links are not followed' });
        continue;
      }
      if (!entry.isDirectory()) continue;
      const path = join(directory, entry.name);
      try {
        if (stat(join(path, 'video.json'))) result.projects.push(loadProject(root, id));
        else if (SEGMENT.test(entry.name)) walk(path, [...prefix, entry.name]);
      } catch (error) {
        result.invalid.push({ id, error: messageOf(error) });
      }
    }
  }
  for (const [base, prefix] of [
    ['videos', []],
    [EXAMPLES, [EXAMPLES]],
  ] as const) {
    const s = stat(join(root, base));
    if (s?.isDirectory()) walk(join(root, base), [...prefix]);
  }
  return result;
}
