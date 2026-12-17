import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { FrameError, usage } from '../errors.ts';
import { hashFile } from '../files.ts';
import { input, inspectFfmpeg, pngSize, publishReport } from './report.ts';
import type { Media, Source } from './source.ts';
import { concise, outputParent, readMedia, videoInterval } from './source.ts';
export interface VisualOptions {
  at?: number;
  from?: number;
  to?: number;
  fps?: number;
  samples?: number;
  out?: string;
}
export interface Sample {
  requested: number;
  actual: number;
  fallback: boolean;
  file: string;
}
const round = (v: number) => Math.round(v * 1e6) / 1e6;
function numeric(value: number | undefined, min: number, max: number, name: string, integer = false) {
  if (
    value !== undefined &&
    (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
  )
    usage(`${name} must be ${integer ? 'an integer' : 'a number'} in [${min},${max}]`);
}
export function sampleTimes(media: Media, o: VisualOptions) {
  const { start, end, stream } = videoInterval(media);
  numeric(o.at, 0, Number.MAX_SAFE_INTEGER, '--at');
  numeric(o.from, 0, Number.MAX_SAFE_INTEGER, '--from');
  numeric(o.to, 0, Number.MAX_SAFE_INTEGER, '--to');
  numeric(o.fps, 0.1, 30, '--fps');
  numeric(o.samples, 1, 12, '--samples', true);
  const interval = o.from !== undefined || o.to !== undefined || o.fps !== undefined;
  if (o.at !== undefined) {
    if (interval || o.samples !== undefined) usage('--at cannot be combined with range or samples');
    if (o.at < start || o.at >= end) usage(`--at must be within video [${start}, ${end}) seconds`);
    return { kind: 'frame' as const, times: [o.at] };
  }
  if (interval) {
    if (o.samples !== undefined || o.from === undefined || o.to === undefined || o.fps === undefined)
      usage('A sequence requires --from, --to and --fps together (no --samples)');
    if (o.from < start || o.to > end + 1e-8 || o.from >= o.to)
      usage(`Sequence must be within video [${start}, ${end}] seconds, from < to`);
    const count = Math.ceil((o.to - o.from) * o.fps - 1e-9);
    if (count > 24 || count < 1) usage('Sequence must contain 1–24 samples; shorten range or lower FPS');
    return {
      kind: 'sequence' as const,
      times: Array.from({ length: count }, (_, i) => round(o.from! + i / o.fps!)),
    };
  }
  const step = 1 / (stream.fps ?? stream.nominalFps ?? 25);
  const last = Math.max(start, end - step - 1e-6);
  const count = Math.min(o.samples ?? 12, Math.max(1, Math.floor((end - start) / step + 1e-6)));
  return {
    kind: 'overview' as const,
    times: Array.from({ length: count }, (_, i) =>
      round(count === 1 ? start : start + ((last - start) * i) / (count - 1)),
    ),
  };
}
/** First decoded frame at or after requested time; at the tail, use last available frame. */
async function extract(
  media: Media,
  time: number,
  path: string,
  thumb: boolean,
): Promise<Omit<Sample, 'file'>> {
  const { stream, start } = videoInterval(media);
  const filters = [
    'showinfo',
    ...(thumb
      ? ["scale=w='max(2,trunc(min(320,280*dar)/2)*2)':h='max(2,trunc(min(280,320/dar)/2)*2)'", 'setsar=1']
      : []),
  ];
  const args = (at: number, all = false) => [
    '-ss',
    String(at),
    '-copyts',
    '-start_at_zero',
    ...input(media.path),
    '-map',
    `0:${stream.index}`,
    '-an',
    '-sn',
    '-dn',
    '-vf',
    filters.join(','),
    '-filter_threads',
    '2',
    '-fps_mode',
    'passthrough',
    ...(!all ? ['-frames:v', '1'] : []),
    '-c:v',
    'png',
    '-threads',
    '1',
    '-update',
    '1',
    path,
  ];
  let log = (await inspectFfmpeg(args(time), true)).stderr;
  let fallback = false;
  if (!existsSync(path)) {
    // Sparse VFR or a time within the last frame's display interval. Only on the tail.
    fallback = true;
    log = (await inspectFfmpeg(args(Math.max(start, time - 5), true), true)).stderr;
    if (!existsSync(path) && time - 5 > start) log = (await inspectFfmpeg(args(start, true), true)).stderr;
  }
  pngSize(path);
  const timestamps = [...log.matchAll(/\bpts_time:\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/giu)].map(m =>
    Number(m[1]),
  );
  if (!timestamps.length) throw new FrameError('NO_TIMESTAMP', 'Cannot identify decoded frame timestamp');
  return { requested: round(time), actual: round(fallback ? timestamps.at(-1)! : timestamps[0]!), fallback };
}
/**
 * Lay out PNGs in a labeled grid. Labels must be plain text (letters, digits, spaces, ". s ( ) #");
 * `maxWidth` downsizes larger inputs. Contact sheets stay small enough to read in one look.
 */
export async function contactSheet(
  files: string[],
  labels: string[],
  columns: number,
  output: string,
  maxWidth?: number,
): Promise<{ width: number; height: number }> {
  const sizes = files.map(f => {
    const size = pngSize(f);
    if (!maxWidth || size.width <= maxWidth) return size;
    return { width: maxWidth, height: 2 * Math.round((size.height * maxWidth) / size.width / 2) };
  });
  const w = Math.max(160, ...sizes.map(s => s.width + 16));
  const h = Math.max(56, ...sizes.map(s => s.height + 28));
  const filters = files.map((_, i) => {
    const fit = maxWidth ? `scale=${sizes[i]!.width}:${sizes[i]!.height}:flags=lanczos,` : '';
    const label = labels[i]!.replace(/[^A-Za-z0-9 .()#-]/gu, '');
    return `[${i}:v]${fit}format=rgb24,pad=${w}:${h}:(ow-iw)/2:(oh-ih-20)/2:color=0x141820,drawtext=font=Sans:fontsize=14:fontcolor=white:x=10:y=${h - 19}:text='${label}'[v${i}]`;
  });
  if (files.length === 1) filters.push('[v0]null[out]');
  else {
    const layout = files.map((_, i) => `${(i % columns) * w}_${Math.floor(i / columns) * h}`).join('|');
    filters.push(
      `${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${layout}:fill=0x141820[out]`,
    );
  }
  await inspectFfmpeg([
    ...files.flatMap(input),
    ...[
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[out]',
      '-frames:v',
      '1',
      '-c:v',
      'png',
      '-update',
      '1',
      output,
    ],
  ]);
  return pngSize(output);
}

function sheet(work: string, samples: Sample[], columns: number, compare = false) {
  const labels = samples.map(
    (s, i) =>
      `${compare ? (i % 2 ? 'B  ' : 'A  ') : ''}${s.actual.toFixed(3)}s${s.fallback ? ' (tail)' : ''}`,
  );
  return contactSheet(
    samples.map(s => join(work, s.file)),
    labels,
    columns,
    join(work, 'sheet.png'),
  );
}
export async function inspectVisual(source: Source, opts: VisualOptions = {}) {
  const sha256 = hashFile(source.path),
    media = readMedia(source.path),
    plan = sampleTimes(media, opts);
  return publishReport(outputParent(source, opts.out), 'inspect', async (work, target) => {
    const samples: Sample[] = [];
    for (const [i, time] of plan.times.entries()) {
      const file = plan.kind === 'frame' ? 'frame.png' : `sample-${i}.png`;
      samples.push({ ...(await extract(media, time, join(work, file), plan.kind !== 'frame')), file });
    }
    const filename = plan.kind === 'frame' ? 'frame.png' : 'sheet.png';
    const dimensions =
      plan.kind === 'frame'
        ? pngSize(join(work, filename))
        : await sheet(work, samples, Math.min(4, samples.length));
    if (plan.kind !== 'frame') for (const s of samples) rmSync(join(work, s.file));
    if (hashFile(source.path) !== sha256)
      throw new FrameError('INPUT_CHANGED', 'Media changed during inspection');
    const result = {
      ok: true,
      kind: plan.kind,
      source: concise(media),
      sha256,
      output: join(target, filename),
      report: join(target, 'report.json'),
      dimensions,
      samples: samples.map(({ file: _, ...s }) => s),
    };
    return {
      summary: result,
      detail: {
        ...result,
        media,
        timestampPolicy:
          'First frame at or after requested time; tail fallback is last decoded frame. Actual PTS relative to media start.',
      },
    };
  });
}
export async function compareVisual(
  a: Source,
  b: Source,
  opts: {
    samples?: number;
    out?: string;
  } = {},
) {
  numeric(opts.samples, 1, 6, '--samples', true);
  const sha256A = hashFile(a.path),
    sha256B = hashFile(b.path),
    left = readMedia(a.path),
    right = readMedia(b.path),
    l = videoInterval(left),
    r = videoInterval(right);
  const start = Math.max(l.start, r.start),
    end = Math.min(l.end, r.end),
    step = Math.max(1 / (l.stream.fps ?? 25), 1 / (r.stream.fps ?? 25));
  if (end <= start) throw new FrameError('NO_OVERLAP', 'Videos have no common time interval');
  const last = Math.max(start, end - step - 1e-6),
    count = Math.min(opts.samples ?? 6, Math.max(1, Math.floor((end - start) / step + 1e-6)));
  const times = Array.from({ length: count }, (_, i) =>
    round(count === 1 ? start : start + ((last - start) * i) / (count - 1)),
  );
  return publishReport(outputParent(a, opts.out), 'compare', async (work, target) => {
    const samples: Sample[] = [];
    for (const [i, time] of times.entries())
      for (const [j, media] of [left, right].entries()) {
        const file = `sample-${i}-${j}.png`;
        samples.push({ ...(await extract(media, time, join(work, file), true)), file });
      }
    const dimensions = await sheet(work, samples, 2, true);
    for (const s of samples) rmSync(join(work, s.file));
    const pairs = times.map((requested, i) => ({
      requested,
      a: samples[i * 2]!.actual,
      b: samples[i * 2 + 1]!.actual,
      aFallback: samples[i * 2]!.fallback,
      bFallback: samples[i * 2 + 1]!.fallback,
    }));
    if (hashFile(a.path) !== sha256A || hashFile(b.path) !== sha256B)
      throw new FrameError('INPUT_CHANGED', 'Media changed during comparison');
    const result = {
      ok: true,
      kind: 'compare',
      a: concise(left),
      b: concise(right),
      sha256A,
      sha256B,
      common: { from: start, to: end },
      durationDeltaSeconds: round(r.end - r.start - (l.end - l.start)),
      output: join(target, 'sheet.png'),
      report: join(target, 'report.json'),
      dimensions,
      pairs,
    };
    return {
      summary: result,
      detail: {
        ...result,
        mediaA: left,
        mediaB: right,
        notes:
          'A on left; B on right. Sampled at common requested times, without stretching either timeline. Actual timestamps may differ. No pixel-equivalence or aesthetic claim.',
      },
    };
  });
}
