import { renameSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { FrameError, messageOf, usage } from '../errors.ts';
import { hashFile, requireFile, safeFile } from '../files.ts';
import type { Project } from '../project.ts';
import { decodeAll, decodeDeadline, LOCAL_PROTOCOLS, runFfmpeg } from '../tools.ts';
import { publishAsset } from './asset.ts';
import { readMedia } from './probe.ts';

export { readMedia } from './probe.ts';

export type MediaKind = 'video' | 'audio' | 'image';

export interface PrepareOptions {
  input: string;
  name: string;
  kind: MediaKind;
  /** Seconds into the input. */
  from?: number;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
}

function bounded(n: number | undefined, min: number, max: number, label: string, integer = false): void {
  if (n !== undefined && (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))))
    usage(`${label} must be ${integer ? 'an integer' : 'a number'} from ${min} to ${max}`);
}

const OUTPUT: Record<MediaKind, { file: string; codec: string }> = {
  video: { file: 'media.webm', codec: 'vp9' },
  audio: { file: 'media.wav', codec: 'pcm_s16le' },
  image: { file: 'media.png', codec: 'png' },
};

/**
 * Convert outside media into a production asset in a form the renderer handles reliably: silent
 * VP9 WebM for video (seekable in Chromium), 48 kHz stereo WAV for sound, PNG for a still.
 */
export async function prepareMedia(project: Project, opts: PrepareOptions) {
  if (!Object.hasOwn(OUTPUT, opts.kind)) usage('--kind expects video, audio or image');
  bounded(opts.from, 0, 86_400, '--from');
  bounded(opts.duration, 0.001, 3600, '--duration');
  bounded(opts.width, 2, 8192, '--width', true);
  bounded(opts.height, 2, 8192, '--height', true);
  bounded(opts.fps, 1, 120, '--fps', true);
  if ((opts.width === undefined) !== (opts.height === undefined)) usage('Give --width and --height together');
  if (opts.kind === 'audio' && (opts.width !== undefined || opts.fps !== undefined))
    usage('Audio takes no --width, --height or --fps');
  if (opts.kind === 'image' && (opts.duration !== undefined || opts.fps !== undefined))
    usage('An image takes --from (which frame) but no --duration or --fps');
  if (opts.kind === 'video' && ((opts.width ?? 0) % 2 || (opts.height ?? 0) % 2))
    usage('Video dimensions must be even');

  const source = requireFile(resolve(opts.input));
  const sourceSha256 = hashFile(source);
  const input = readMedia(source);
  const wanted = opts.kind === 'audio' ? 'audio' : 'video';
  if (!input.streams.some(s => s.type === wanted))
    throw new FrameError('MEDIA_FAILED', `Input has no ${wanted} stream`);
  if (input.duration !== null && (opts.from ?? 0) >= input.duration)
    usage('--from is past the end of the input');
  if (
    input.duration !== null &&
    opts.duration !== undefined &&
    (opts.from ?? 0) + opts.duration > input.duration + 0.001
  )
    usage('--from plus --duration runs past the end of the input');

  return publishAsset(project, 'media', opts.name, async (staged, target) => {
    const { file, codec } = OUTPUT[opts.kind];
    const output = join(staged, file);
    const args = [...LOCAL_PROTOCOLS, '-i', source];
    if (opts.from !== undefined) args.push('-ss', String(opts.from));
    if (opts.duration !== undefined) args.push('-t', String(opts.duration));
    args.push(
      '-map',
      wanted === 'audio' ? '0:a:0' : '0:v:0',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-sn',
      '-dn',
    );
    if (opts.kind === 'audio') args.push('-vn', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2');
    else {
      const filters: string[] = [];
      if (opts.width !== undefined)
        filters.push(
          `scale=${opts.width}:${opts.height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
          `pad=${opts.width}:${opts.height}:(ow-iw)/2:(oh-ih)/2`,
        );
      else if (opts.kind === 'video') filters.push('pad=ceil(iw/2)*2:ceil(ih/2)*2');
      if (opts.fps !== undefined) filters.push(`fps=${opts.fps}`);
      if (opts.kind === 'video') filters.push('setsar=1');
      if (filters.length) args.push('-vf', filters.join(','));
      args.push('-an');
      if (opts.kind === 'video')
        args.push(
          ...[
            '-c:v',
            'libvpx-vp9',
            '-pix_fmt',
            'yuv420p',
            '-b:v',
            '0',
            '-crf',
            '25',
            '-deadline',
            'good',
            '-cpu-used',
            '4',
          ],
        );
      else args.push('-frames:v', '1', '-c:v', 'png', '-update', '1');
    }
    await runFfmpeg(['-xerror', ...args, output], { code: 'MEDIA_FAILED' });
    await decodeAll(output);
    const result = readMedia(output);
    const stream = result.streams[0];
    const problems: string[] = [];
    if (result.streams.length !== 1 || stream?.type !== wanted || stream.codec !== codec)
      problems.push('unexpected stream');
    if (opts.width !== undefined && (stream?.width !== opts.width || stream?.height !== opts.height))
      problems.push('size');
    if (opts.kind === 'audio' && (stream?.sampleRate !== 48_000 || stream?.channels !== 2))
      problems.push('sample format');
    if (opts.kind === 'video' && opts.fps !== undefined && stream?.fps !== opts.fps)
      problems.push('frame rate');
    if (opts.kind !== 'image' && !(result.duration! > 0)) problems.push('no duration');
    if (opts.kind !== 'image' && opts.duration !== undefined && result.duration !== null) {
      const fps = opts.fps ?? stream?.fps ?? 0;
      const tolerance = opts.kind === 'audio' ? 0.003 : Math.max(0.003, fps > 0 ? 1 / fps + 0.001 : 0.1);
      if (Math.abs(result.duration - opts.duration) > tolerance) problems.push('duration');
    }
    if (problems.length)
      throw new FrameError(
        'INVALID_OUTPUT',
        `Prepared media does not match the request: ${problems.join(', ')}`,
      );
    if (hashFile(source) !== sourceSha256)
      throw new FrameError('INPUT_CHANGED', 'The input changed while it was being prepared');
    return {
      ok: true,
      kind: opts.kind,
      output: join(target, file),
      asset: `media/${opts.name}/${file}`,
      source: basename(source),
      sourceSha256,
      settings: {
        from: opts.from ?? 0,
        duration: opts.duration ?? null,
        width: opts.width ?? null,
        height: opts.height ?? null,
        fps: opts.fps ?? null,
      },
      media: { ...result, path: join(target, file) },
      createdAt: new Date().toISOString(),
    };
  });
}

/** Analysis sample rate: enough for the bands below, half the memory of 48 kHz. */
const ANALYSIS_RATE = 24_000;

/** RBJ biquad filter, applied in place. */
function biquad(x: Float32Array, kind: 'lowpass' | 'highpass', frequency: number): Float32Array {
  const w = (2 * Math.PI * frequency) / ANALYSIS_RATE;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cos = Math.cos(w);
  const [b0, b1, b2] =
    kind === 'lowpass' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  const [a0, a1, a2] = [1 + alpha, -2 * cos, 1 - alpha];
  const y = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const out = (b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    [x2, x1, y2, y1] = [x1, x[i]!, y1, out];
    y[i] = out;
  }
  return y;
}

function frameRms(x: Float32Array, fps: number, frames: number): number[] {
  const out: number[] = [];
  for (let f = 0; f < frames; f++) {
    const a = Math.floor((f * ANALYSIS_RATE) / fps);
    const b = Math.min(x.length, Math.floor(((f + 1) * ANALYSIS_RATE) / fps));
    let sum = 0;
    for (let i = a; i < b; i++) sum += x[i]! * x[i]!;
    out.push(b > a ? Math.sqrt(sum / (b - a)) : 0);
  }
  return out;
}

/** Scale to 0..1 by `reference` (default: the series' own peak), rounded to keep files small. */
function normalize(values: number[], reference = peak(values)): number[] {
  const max = Math.max(reference, 1e-9);
  return values.map(v => Math.round((v / max) * 1000) / 1000);
}

function peak(values: number[]): number {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  return max;
}

/**
 * Onsets by positive change in band energy, picked as local peaks above a moving threshold.
 * A heuristic for driving visuals, not a beat tracker.
 */
function onsets(bands: number[][], fps: number): number[] {
  const frames = bands[0]!.length;
  const flux = Array.from({ length: frames }, (_, f) =>
    f === 0 ? 0 : bands.reduce((sum, band) => sum + Math.max(0, band[f]! - band[f - 1]!), 0),
  );
  const radius = Math.max(1, Math.round(fps / 2));
  const minimumGap = Math.max(1, Math.round(fps / 10));
  const times: number[] = [];
  let last = -Infinity;
  for (let f = 1; f < frames - 1; f++) {
    const window = flux.slice(Math.max(0, f - radius), f + radius + 1);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const deviation = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length);
    const peak = flux[f]! >= flux[f - 1]! && flux[f]! > flux[f + 1]!;
    if (peak && flux[f]! > mean + 1.5 * deviation && flux[f]! > 0.05 && f - last >= minimumGap) {
      times.push(Math.round((f / fps) * 1000) / 1000);
      last = f;
    }
  }
  return times;
}

/**
 * Write `<asset>.analysis.json` next to a production sound: per-video-frame loudness in three
 * bands plus onset times. Derived data, rewritten on every run; it records the source hash.
 */
export async function analyzeAudio(project: Project, asset: string) {
  if (!asset.startsWith('assets/'))
    usage('Analyze a file below the production assets/ directory', 'e.g. assets/music.wav');
  const source = safeFile(project.directory, asset);
  const media = readMedia(source);
  if (!media.streams.some(s => s.type === 'audio'))
    throw new FrameError('MEDIA_FAILED', `${asset} has no audio stream`);
  const decoded = await runFfmpeg(
    [
      ...LOCAL_PROTOCOLS,
      '-i',
      source,
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      String(ANALYSIS_RATE),
      '-f',
      'f32le',
      'pipe:1',
    ],
    { code: 'MEDIA_FAILED', timeoutMs: decodeDeadline(media.duration) },
  ).catch(error => {
    throw new FrameError('MEDIA_FAILED', `Cannot decode ${asset}: ${messageOf(error).slice(0, 500)}`);
  });
  // A fresh copy: the output buffer may start at an offset a Float32Array view cannot use.
  const bytes = new Uint8Array(decoded.stdout);
  const pcm = new Float32Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 4));
  const { fps } = project.manifest;
  const frames = Math.ceil((pcm.length / ANALYSIS_RATE) * fps);
  const low = frameRms(biquad(pcm, 'lowpass', 150), fps, frames);
  const mid = frameRms(biquad(biquad(pcm, 'highpass', 150), 'lowpass', 2000), fps, frames);
  const high = frameRms(biquad(pcm, 'highpass', 2000), fps, frames);
  const level = frameRms(pcm, fps, frames);
  // One reference for all bands keeps their balance: a quiet band stays quiet.
  const loudest = Math.max(peak(low), peak(mid), peak(high));
  const bands = {
    low: normalize(low, loudest),
    mid: normalize(mid, loudest),
    high: normalize(high, loudest),
  };
  const analysis = {
    source: asset,
    sha256: hashFile(source),
    fps,
    frames,
    seconds: Math.round((pcm.length / ANALYSIS_RATE) * 1000) / 1000,
    note: 'Per video frame from the start of the source. level: 0..1 of its loudest frame; low/mid/high: 0..1 of the loudest band frame, so bands compare. Onsets in source seconds.',
    level: normalize(level),
    ...bands,
    onsets: onsets([bands.low, bands.mid, bands.high], fps),
  };
  const output = `${source.replace(/\.[^./]+$/u, '')}.analysis.json`;
  // Write beside it, then rename: readers never see a partial file, and a symlink is replaced.
  const staged = `${output}.${process.pid}.tmp`;
  writeFileSync(staged, JSON.stringify(analysis), { flag: 'wx' });
  renameSync(staged, output);
  return {
    ok: true,
    output,
    asset: relative(project.directory, output),
    frames,
    seconds: analysis.seconds,
    onsets: analysis.onsets.length,
  };
}
