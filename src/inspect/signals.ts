import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FrameError } from '../errors.ts';
import { hashFile } from '../files.ts';
import { resolveAudio } from '../render/audio.ts';
import { videoProfile } from '../render/profile.ts';
import { decodeDeadline } from '../tools.ts';
import { input, inspectFfmpeg, pngSize, publishReport, runScan } from './report.ts';
import type { Media, Source } from './source.ts';
import { audioStream, concise, outputParent, readMedia, videoStream } from './source.ts';
export interface Interval {
  start: number;
  end: number | null;
  duration: number | null;
}
interface Signal {
  code: string;
  count: number;
  examples: Interval[];
}
export const thresholds = {
  black: { seconds: 0.25, pixelThreshold: 0.1, pictureRatio: 0.98 },
  freeze: { seconds: 0.5, noiseDb: -60 },
  silence: { seconds: 0.5, noiseDb: -50 },
  nearClippingDbfs: -0.1,
  truePeakDbtp: 0,
};
const numberPattern = '(-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)';
const rounded = (n: number) => Math.round(n * 1e6) / 1e6;
function numeric(s: string | undefined): number | null {
  const n = Number(s);
  return s === undefined || !Number.isFinite(n) ? null : n;
}
function intervals(log: string, kind: 'freeze' | 'silence'): Interval[] {
  const result: Interval[] = [];
  let start: number | null = null;
  for (const m of log.matchAll(new RegExp(`${kind}_(start|end):\\s*${numberPattern}`, 'giu'))) {
    const n = Number(m[2]);
    if (m[1] === 'start') {
      if (start !== null) result.push({ start, end: null, duration: null });
      start = n;
    } else if (start !== null) {
      result.push({ start, end: n, duration: rounded(n - start) });
      start = null;
    }
  }
  if (start !== null) result.push({ start, end: null, duration: null });
  return result;
}
export function parseSignals(log: string, hasVideo: boolean, hasAudio: boolean) {
  const black: Interval[] = hasVideo
    ? [
        ...log.matchAll(
          new RegExp(
            `black_start:\\s*${numberPattern}\\s+black_end:\\s*${numberPattern}\\s+black_duration:\\s*${numberPattern}`,
            'giu',
          ),
        ),
      ].map(m => ({ start: Number(m[1]), end: Number(m[2]), duration: Number(m[3]) }))
    : [];
  const freeze = hasVideo ? intervals(log, 'freeze') : [],
    silence = hasAudio ? intervals(log, 'silence') : [];
  const overall = log.slice(Math.max(0, log.lastIndexOf('] Overall')));
  const peak = numeric(/Peak level dB:\s*(\S+)/u.exec(overall)?.[1]),
    rms = numeric(/RMS level dB:\s*(\S+)/u.exec(overall)?.[1]);
  const summary = log.slice(Math.max(0, log.lastIndexOf('] Summary:')));
  const integrated = numeric(/\bI:\s*(-?\d+(?:\.\d+)?)\s+LUFS/u.exec(summary)?.[1]);
  const range = numeric(/\bLRA:\s*(-?\d+(?:\.\d+)?)\s+LU/u.exec(summary)?.[1]);
  const truePeak = numeric(/True peak:\s*Peak:\s*(\S+)/u.exec(summary)?.[1]);
  const audio = hasAudio
    ? {
        samplePeakDbfs: peak,
        rmsDbfs: rms,
        integratedLufs: integrated,
        loudnessRangeLu: range,
        truePeakDbtp: truePeak,
      }
    : null;
  const warnings: Signal[] = [];
  for (const [code, list] of [
    ['black', black],
    ['freeze', freeze],
    ['silence', silence],
  ] as const)
    if (list.length) warnings.push({ code, count: list.length, examples: list.slice(0, 3) });
  if (hasAudio && peak !== null && peak >= thresholds.nearClippingDbfs)
    warnings.push({ code: 'near_full_scale', count: 1, examples: [] });
  if (hasAudio && truePeak !== null && truePeak >= thresholds.truePeakDbtp)
    warnings.push({ code: 'true_peak_at_or_above_zero', count: 1, examples: [] });
  return { audio, warnings, intervals: { black, freeze, silence } };
}
async function scan(media: Media, log: string, audioOnly = false) {
  const v = audioOnly ? undefined : videoStream(media),
    a = audioStream(media);
  const streams = audioOnly
    ? a
      ? [a]
      : []
    : [
        ...(v ? [v] : []),
        ...(a ? [a] : []),
        ...media.streams.filter(
          s => (s.type === 'audio' || s.type === 'video') && s.index !== v?.index && s.index !== a?.index,
        ),
      ];
  if (!streams.length) {
    writeFileSync(log, 'No audio or video streams\n');
    return { ok: false as const, error: 'No audio or video streams', frames: null, signals: null };
  }
  const args = [...input(media.path), ...streams.flatMap(s => ['-map', `0:${s.index}`]), '-sn', '-dn'];
  if (v) args.push('-filter:v:0', 'blackdetect=d=0.25:pix_th=0.10:pic_th=0.98,freezedetect=n=-60dB:d=0.5');
  if (a)
    args.push(
      '-filter:a:0',
      'silencedetect=n=-50dB:d=0.5,astats=metadata=0:reset=0,ebur128=peak=true:framelog=verbose',
    );
  if (streams.some(s => s.type === 'video')) args.push('-fps_mode', 'passthrough');
  args.push('-progress', 'pipe:1', '-f', 'null', '-');
  const result = await runScan(args, log, decodeDeadline(media.duration));
  if (!result.ok) return { ok: false as const, error: result.error, frames: null, signals: null };
  if (!result.stdout.includes('progress=end'))
    return {
      ok: false as const,
      error: 'FFmpeg did not report completed decoding',
      frames: null,
      signals: null,
    };
  const frames = v ? numeric([...result.stdout.matchAll(/^frame=(\d+)\s*$/gmu)].at(-1)?.[1]) : null;
  if (v && (!frames || frames < 1))
    return { ok: false as const, error: 'No decoded primary video frames', frames, signals: null };
  if (a) {
    const overall = result.text.slice(Math.max(0, result.text.lastIndexOf('] Overall')));
    const samples = numeric(/Number of samples:\s*(\S+)/u.exec(overall)?.[1]);
    if (samples === null || samples < 1)
      return { ok: false as const, error: 'No measured primary audio samples', frames, signals: null };
  }
  const signals = parseSignals(result.text, Boolean(v), Boolean(a));
  return { ok: true as const, frames, signals, error: null };
}
interface AudioInspection {
  ok: boolean;
  kind: string;
  source: ReturnType<typeof concise>;
  sha256: string;
  present: boolean;
  output: string | null;
  report: string;
  log: string | null;
  audio: ReturnType<typeof parseSignals>['audio'];
  warnings: Signal[];
}
export async function inspectAudio(source: Source, out?: string) {
  const sha256 = hashFile(source.path),
    media = readMedia(source.path),
    a = audioStream(media);
  return publishReport<AudioInspection>(outputParent(source, out), 'audio', async (work, target) => {
    const report = join(target, 'report.json');
    if (!a) {
      const result = {
        ok: true,
        kind: 'audio',
        source: concise(media),
        sha256,
        present: false,
        output: null,
        report,
        log: null,
        audio: null,
        warnings: [],
      };
      return { summary: result, detail: { ...result, media } };
    }
    const log = join(work, 'scan.log'),
      scanned = await scan(media, log, true);
    if (!scanned.ok) throw new FrameError('INSPECTION_FAILED', `Audio analysis failed: ${scanned.error}`);
    const png = join(work, 'waveform.png');
    // Bounded waveform image; the original sample rate is used for metrics above.
    await inspectFfmpeg([
      ...input(media.path),
      '-filter_complex_threads',
      '2',
      '-filter_complex',
      `[0:${a.index}]aresample=8000,showwavespic=s=1000x240:split_channels=1:colors=0x70D6B2|0x8AB4F8:scale=sqrt[out]`,
      '-map',
      '[out]',
      '-frames:v',
      '1',
      '-c:v',
      'png',
      '-threads',
      '1',
      '-update',
      '1',
      png,
    ]);
    pngSize(png);
    if (hashFile(source.path) !== sha256)
      throw new FrameError('INPUT_CHANGED', 'Media changed during audio inspection');
    const result = {
      ok: true,
      kind: 'audio',
      source: concise(media),
      sha256,
      present: true,
      output: join(target, 'waveform.png'),
      report,
      log: join(target, 'scan.log'),
      audio: scanned.signals.audio,
      warnings: scanned.signals.warnings,
    };
    return {
      summary: result,
      detail: {
        ...result,
        media,
        thresholds,
        intervals: scanned.signals.intervals,
        notes:
          'First audio stream. Waveform is an approximate resampled visual summary, not a clipping detector. Null metrics mean unavailable or non-finite. Signal warnings require judgment.',
      },
    };
  });
}
export async function verify(source: Source, out?: string) {
  const sha256 = hashFile(source.path),
    media = readMedia(source.path),
    v = videoStream(media),
    a = audioStream(media);
  return publishReport(outputParent(source, out), 'verify', async (work, target) => {
    const errors: string[] = [];
    let expected: null | {
      width: number;
      height: number;
      fps: number;
      frames: number;
      duration: number;
      audio: boolean;
    } = null;
    const log = join(work, 'scan.log');
    const scanned = await scan(media, log);
    if (!scanned.ok) errors.push(`Decode or signal scan failed: ${scanned.error}`);
    if (v && v.frames !== null && scanned.frames !== null && scanned.frames !== v.frames)
      errors.push(`Decoded frames ${scanned.frames} differ from declared ${v.frames}`);
    if (source.project) {
      const p = videoProfile(source.project.manifest, source.selection === 'preview' ? 'preview' : 'final');
      let audio = false;
      try {
        audio = resolveAudio(source.project).length > 0;
      } catch (e) {
        errors.push(`Invalid production audio: ${e instanceof Error ? e.message : String(e)}`);
      }
      expected = {
        width: p.width,
        height: p.height,
        fps: p.fps,
        frames: p.to - p.from,
        duration: (p.to - p.from) / p.fps,
        audio,
      };
      if (
        v?.codec !== 'h264' ||
        v.pixelFormat !== 'yuv420p' ||
        v.width !== p.width ||
        v.height !== p.height ||
        v.fps !== p.fps ||
        v.nominalFps !== p.fps
      )
        errors.push('Video codec, pixel format, dimensions or frame rate differs from production profile');
      if (scanned.frames !== expected.frames)
        errors.push(`Expected ${expected.frames} decoded frames; found ${scanned.frames ?? 'unknown'}`);
      if (
        v?.duration === null ||
        v?.duration === undefined ||
        Math.abs(v.duration - expected.duration) > 0.001
      )
        errors.push('Video stream duration differs from production profile');
      if (media.duration === null || Math.abs(media.duration - expected.duration) > 0.06)
        errors.push('Container duration differs from production profile');
      if (
        Boolean(a) !== audio ||
        media.streams.length !== (audio ? 2 : 1) ||
        (a &&
          (a.codec !== 'aac' ||
            a.sampleRate !== 48000 ||
            a.channels !== 2 ||
            a.duration === null ||
            Math.abs(a.duration - expected.duration) > 0.06))
      )
        errors.push('Audio or stream layout differs from production profile');
    }
    if (hashFile(media.path) !== sha256) errors.push('Input changed during verification');
    const signals = scanned.signals;
    const result = {
      ok: errors.length === 0,
      kind: 'verify',
      source: concise(media),
      sha256,
      decoded: scanned.ok,
      decodedFrames: scanned.frames,
      expected,
      errors,
      warnings: signals?.warnings ?? [],
      audio: signals?.audio ?? null,
      report: join(target, 'report.json'),
      log: join(target, 'scan.log'),
    };
    // Even a technically failing verification is a useful diagnostic artifact.
    return {
      summary: result,
      detail: {
        ...result,
        media,
        thresholds,
        intervals: signals?.intervals ?? null,
        notes:
          'All audio/video streams decoded; signal heuristics cover the first moving-image and first audio stream. External files have no production-specific expectations. This does not establish visual quality, sound quality, source freshness, or exact per-frame timing.',
      },
    };
  });
}
