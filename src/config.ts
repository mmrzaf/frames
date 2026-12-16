import { readFileSync } from 'node:fs';
import { FrameError, messageOf } from './errors.ts';
import { requireFile } from './files.ts';

/**
 * File contracts. `video.json` is the authoritative description of a production; `frame.json`
 * holds the defaults that `frame new` writes into new manifests; `audio.json` lists sound tracks.
 * Parsing is exact: unknown or missing fields are refused, numbers are never coerced.
 */
export const SCHEMA_VERSION = 1;

export interface Format {
  width: number;
  height: number;
  fps: number;
  durationFrames: number;
  seed: number;
}

export interface Manifest extends Format {
  schemaVersion: 1;
  title: string;
}

export interface WorkspaceConfig {
  schemaVersion: 1;
  defaults: Format;
}

/** A sound placed on the absolute source timeline. Times are seconds; gain is linear. */
export interface AudioTrack {
  asset: string;
  start: number;
  trimStart: number;
  /** Seconds of source to use; undefined means the rest of the source. */
  duration: number | undefined;
  gain: number;
  fadeIn: number;
  fadeOut: number;
}

type Dict = Record<string, unknown>;
const FORMAT_KEYS = ['width', 'height', 'fps', 'durationFrames', 'seed'] as const;

function invalid(where: string, reason: string): never {
  throw new FrameError('INVALID_CONFIG', `${where}: ${reason}`);
}

function object(value: unknown, where: string): Dict {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(where, 'expected an object');
  return value as Dict;
}

function exactKeys(
  value: Dict,
  required: readonly string[],
  where: string,
  optional: readonly string[] = [],
) {
  for (const key of Object.keys(value))
    if (!required.includes(key) && !optional.includes(key)) invalid(where, `unknown field "${key}"`);
  for (const key of required) if (!Object.hasOwn(value, key)) invalid(where, `missing field "${key}"`);
}

function integer(value: unknown, min: number, max: number, where: string, even = false): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max ||
    (even && value % 2)
  )
    invalid(where, `expected ${even ? 'an even' : 'an'} integer from ${min} to ${max}`);
  return value;
}

function number(value: unknown, min: number, max: number, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    invalid(where, `expected a number from ${min} to ${max}`);
  return value;
}

function schemaVersion(value: Dict, where: string): void {
  if (value.schemaVersion !== SCHEMA_VERSION) invalid(`${where}.schemaVersion`, `expected ${SCHEMA_VERSION}`);
}

function parseFormat(value: Dict, where: string): Format {
  return {
    // H.264 4:2:0 needs even dimensions.
    width: integer(value.width, 2, 8192, `${where}.width`, true),
    height: integer(value.height, 2, 8192, `${where}.height`, true),
    fps: integer(value.fps, 1, 120, `${where}.fps`),
    durationFrames: integer(value.durationFrames, 1, 10_000_000, `${where}.durationFrames`),
    seed: integer(value.seed, 0, 0xffffffff, `${where}.seed`),
  };
}

export function parseWorkspace(raw: unknown, where = 'frame.json'): WorkspaceConfig {
  const value = object(raw, where);
  schemaVersion(value, where);
  exactKeys(value, ['schemaVersion', 'defaults'], where);
  const defaults = object(value.defaults, `${where}.defaults`);
  exactKeys(defaults, FORMAT_KEYS, `${where}.defaults`);
  return { schemaVersion: SCHEMA_VERSION, defaults: parseFormat(defaults, `${where}.defaults`) };
}

export function parseManifest(raw: unknown, where = 'video.json'): Manifest {
  const value = object(raw, where);
  schemaVersion(value, where);
  exactKeys(value, ['schemaVersion', 'title', ...FORMAT_KEYS], where);
  const title = value.title;
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 200 ||
    /[\u0000-\u001f\u007f]/u.test(title)
  )
    invalid(`${where}.title`, 'expected a non-empty single-line title of at most 200 characters');
  return { schemaVersion: SCHEMA_VERSION, title, ...parseFormat(value, where) };
}

const TRACK_KEYS = ['asset', 'start', 'trimStart', 'duration', 'gain', 'fadeIn', 'fadeOut'];

/** Structural validation of audio.json. Source durations are checked when rendering. */
export function parseAudio(raw: unknown, durationSeconds: number, where = 'audio.json'): AudioTrack[] {
  if (!Array.isArray(raw) || raw.length > 64) invalid(where, 'expected an array of at most 64 tracks');
  return raw.map((item, i) => {
    const at = `${where}[${i}]`;
    const t = object(item, at);
    exactKeys(t, ['asset'], at, TRACK_KEYS);
    if (typeof t.asset !== 'string' || !t.asset.startsWith('assets/'))
      invalid(`${at}.asset`, 'expected a path below assets/');
    const optional = (key: string, fallback: number, max: number) =>
      t[key] === undefined ? fallback : number(t[key], 0, max, `${at}.${key}`);
    const start = optional('start', 0, durationSeconds);
    if (start >= durationSeconds) invalid(`${at}.start`, 'starts at or after the end of the video');
    const duration =
      t.duration === undefined ? undefined : number(t.duration, 1 / 48_000, 1e7, `${at}.duration`);
    const fadeIn = optional('fadeIn', 0, 1e7);
    const fadeOut = optional('fadeOut', 0, 1e7);
    if (duration !== undefined && fadeIn + fadeOut > duration + 1e-9)
      invalid(at, 'fades are longer than the track');
    return {
      asset: t.asset,
      start,
      trimStart: optional('trimStart', 0, 1e7),
      duration,
      gain: optional('gain', 1, 8),
      fadeIn,
      fadeOut,
    };
  });
}

/** Read a small JSON configuration file, refusing symlinks and oversized files. */
export function readJson(path: string, maxBytes = 1 << 20): unknown {
  try {
    requireFile(path);
    const text = readFileSync(path, 'utf8');
    if (text.length > maxBytes) invalid(path, `larger than ${maxBytes} bytes`);
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof FrameError && error.code === 'INVALID_CONFIG') throw error;
    invalid(path, messageOf(error));
  }
}
