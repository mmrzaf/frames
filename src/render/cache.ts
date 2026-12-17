import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { FrameError } from '../errors.ts';
import { hashFile, json, stat } from '../files.ts';
import { type Project, ROOT } from '../project.ts';

/** Hash every file below `root/relative` into `into`, keyed by path. Symlinks are refused. */
function hashTree(root: string, relative: string, into: Record<string, string>): void {
  const path = join(root, relative);
  const s = stat(path);
  if (!s) return;
  if (s.isSymbolicLink())
    throw new FrameError('UNSAFE_PATH', `Symbolic links are not allowed in render inputs: ${path}`);
  if (s.isDirectory())
    for (const name of readdirSync(path).sort()) hashTree(root, `${relative}/${name}`, into);
  else if (s.isFile()) into[relative] = hashFile(path);
}

function hashFonts(): string | null {
  const r = spawnSync('fc-list', ['--format=%{file}\n'], {
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 8 << 20,
  });
  if (r.error || r.status !== 0) return null;
  const hash = createHash('sha256');
  try {
    for (const file of [...new Set(r.stdout.split('\n'))].filter(Boolean).sort())
      hash.update(json([file, hashFile(realpathSync(file))]));
  } catch {
    return null;
  }
  return hash.digest('hex');
}

let fonts: { value: string | null } | undefined;

/**
 * Identity of the installed fonts, since system fonts change pixels. Null when fontconfig is
 * unavailable: the render is then never served from cache, because its inputs are not known.
 */
export function fontFingerprint(): string | null {
  fonts ??= { value: hashFonts() };
  return fonts.value;
}

/**
 * The cache key of an output: production inputs, the whole engine, the output profile, tool
 * versions, fonts and the environment variables that change rendering.
 */
export function fingerprint(
  project: Project,
  profile: object,
  tools: Record<string, string>,
  fontHash: string,
): string {
  const inputs: Record<string, string> = {};
  for (const name of ['video.json', 'audio.json', 'src', 'assets']) hashTree(project.directory, name, inputs);
  if (project.shared) hashTree(dirname(project.shared), basename(project.shared), inputs);
  const engine: Record<string, string> = {};
  for (const name of ['src', 'package-lock.json']) hashTree(ROOT, name, engine);
  const environment = Object.fromEntries(
    Object.entries(process.env)
      .filter(([key]) => /^(FRAME_GL|FONTCONFIG_)/u.test(key))
      .sort(),
  );
  return createHash('sha256')
    .update(
      json({
        inputs,
        engine,
        profile,
        tools,
        fontHash,
        environment,
        platform: process.platform,
        arch: process.arch,
      }),
    )
    .digest('hex');
}
