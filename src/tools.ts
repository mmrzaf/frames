import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, openSync } from 'node:fs';
import { resolve } from 'node:path';
import { FrameError, withDeadline } from './errors.ts';
import { requireFile } from './files.ts';
import { onInterrupt } from './lifecycle.ts';

/**
 * External executables. Every call passes an argument vector, never a shell string, and limits
 * FFmpeg to local file and pipe protocols so a crafted media file cannot reach the network.
 */
export const ffmpegPath = (): string => process.env.FRAME_FFMPEG || 'ffmpeg';
export const ffprobePath = (): string => process.env.FRAME_FFPROBE || 'ffprobe';
export const LOCAL_PROTOCOLS = ['-protocol_whitelist', 'file,pipe'];

const CHROMIUM_CANDIDATES = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'];

export interface ToolCheck {
  executable: string;
  ok: boolean;
  missing: boolean;
  version: string;
}

/** Run `<exe> <flag>` and report the first output line. Used by doctor and cache keys. */
export function toolVersion(executable: string, flag = '-version'): ToolCheck {
  const r = spawnSync(executable, [flag], {
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 1 << 20,
    env: { ...process.env, LC_ALL: 'C' },
  });
  const missing = (r.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
  const first = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().split('\n')[0] ?? '';
  const ok = !r.error && r.status === 0;
  return {
    executable,
    ok,
    missing,
    version: ok ? first : (r.error?.message ?? `exit ${r.status}: ${first}`),
  };
}

let chromium: ToolCheck | undefined;

/** The first working Chromium, or FRAME_CHROMIUM when set. Cached for the process. */
export function findChromium(): ToolCheck {
  if (chromium) return chromium;
  const candidates = process.env.FRAME_CHROMIUM ? [process.env.FRAME_CHROMIUM] : CHROMIUM_CANDIDATES;
  for (const executable of candidates) {
    const check = toolVersion(executable, '--version');
    if (!check.missing) {
      chromium = check;
      return check;
    }
  }
  return { executable: candidates[0]!, ok: false, missing: true, version: 'not found' };
}

export function chromiumPath(): string {
  const check = findChromium();
  if (!check.ok)
    throw new FrameError('TOOL_MISSING', `Chromium is not usable: ${check.version}`, {
      hint: 'Run ./bin/frame doctor; install Chromium or set FRAME_CHROMIUM.',
    });
  return check.executable;
}

export interface ProbeStream {
  index: number;
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  duration?: string;
  start_time?: string;
  sample_rate?: string;
  channels?: number;
  disposition?: { attached_pic?: number };
}

export interface ProbeData {
  streams: ProbeStream[];
  format: { duration?: string; start_time?: string; format_name?: string };
}

export function probe(path: string): ProbeData {
  const file = requireFile(resolve(path));
  const r = spawnSync(
    ffprobePath(),
    ['-v', 'error', ...LOCAL_PROTOCOLS, '-show_streams', '-show_format', '-of', 'json', file],
    { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 << 20 },
  );
  if (r.error || r.status !== 0)
    throw new FrameError(
      'PROBE_FAILED',
      `Cannot probe ${file}: ${(r.error?.message || r.stderr).slice(0, 500)}`,
    );
  const data = JSON.parse(r.stdout) as ProbeData;
  if (!Array.isArray(data.streams) || typeof data.format !== 'object')
    throw new FrameError('PROBE_FAILED', `Unexpected ffprobe output for ${file}`);
  return data;
}

export interface FfmpegOptions {
  /** Error code reported on failure. */
  code?: string;
  /** Use `-v info` so filters such as showinfo report on stderr. */
  verbose?: boolean;
  timeoutMs?: number;
  /** Send stderr to this file instead of memory; for long diagnostic scans. */
  log?: string;
}

/** Most output FFmpeg may return in memory; diagnostic scans write to a log file instead. */
const OUTPUT_LIMIT = 1 << 30;

/**
 * Run FFmpeg to completion. It runs as a child process the event loop keeps serving, so an
 * interrupt stops it at once. Errors carry the tail of stderr, which holds the cause.
 */
export async function runFfmpeg(
  args: string[],
  options: FfmpegOptions = {},
): Promise<{ stdout: Buffer; stderr: string }> {
  const fd = options.log ? openSync(options.log, 'wx') : undefined;
  const timeoutMs = options.timeoutMs ?? 600_000;
  try {
    const child = spawn(
      ffmpegPath(),
      ['-hide_banner', '-nostdin', '-nostats', '-v', options.verbose || fd ? 'info' : 'error', '-y', ...args],
      { stdio: ['ignore', 'pipe', fd ?? 'pipe'], env: { ...process.env, LC_ALL: 'C' } },
    );
    const disposeInterrupt = onInterrupt(() => child.kill('SIGKILL'));
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let problem: string | undefined;
    const stop = (reason: string) => {
      problem ??= reason;
      child.kill('SIGKILL');
    };
    child.stdout!.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > OUTPUT_LIMIT) stop(`FFmpeg output exceeds ${OUTPUT_LIMIT} bytes`);
      else chunks.push(chunk);
    });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 16 << 20) stop('FFmpeg wrote more than 16 MiB of messages');
    });
    const timer = setTimeout(() => stop(`FFmpeg did not finish within ${timeoutMs / 1000} s`), timeoutMs);
    try {
      const status = await new Promise<number | string>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => resolve(code ?? signal ?? 'unknown'));
      });
      if (problem || status !== 0)
        throw new FrameError(
          options.code ?? 'FFMPEG_FAILED',
          (problem ?? (stderr.trim() || `FFmpeg exited ${status}`)).slice(-1200),
        );
      return { stdout: Buffer.concat(chunks), stderr };
    } catch (error) {
      if (error instanceof FrameError) throw error;
      throw new FrameError(options.code ?? 'FFMPEG_FAILED', (error as Error).message);
    } finally {
      clearTimeout(timer);
      disposeInterrupt();
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Decode every audio and video stream; throws when the file is damaged. */
export async function decodeAll(path: string, timeoutMs?: number): Promise<void> {
  await runFfmpeg(
    ['-xerror', ...LOCAL_PROTOCOLS, '-i', path, '-map', '0:v?', '-map', '0:a?', '-f', 'null', '-'],
    { code: 'INVALID_MEDIA', timeoutMs },
  );
}

/**
 * Time allowed for reading a whole media file: ten minutes plus twice its duration, so a long
 * video is never cut off by a fixed limit, while a stuck decoder still is.
 */
export const decodeDeadline = (seconds: number | null): number => 600_000 + 2000 * (seconds ?? 0);

export interface Encoder {
  /** Write one input frame; resolves when FFmpeg has accepted it (backpressure). */
  write(buffer: Buffer): Promise<void>;
  /** Close input and wait for FFmpeg to finish the file. */
  finish(): Promise<void>;
  abort(): Promise<void>;
}

/** Stream encoded images into FFmpeg's stdin. stderr goes to the log file. */
export function spawnEncoder(args: string[], log: string): Encoder {
  const child = spawn(ffmpegPath(), ['-hide_banner', '-nostats', '-loglevel', 'warning', '-y', ...args], {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  // FFmpeg's own messages go to the shared log and, the last of them, into a failure's message.
  let messages = '';
  child.stderr!.setEncoding('utf8').on('data', (chunk: string) => {
    appendFileSync(log, chunk);
    messages = (messages + chunk).slice(-1200);
  });
  const disposeInterrupt = onInterrupt(() => child.kill('SIGKILL'));
  let failure: Error | undefined;
  const completion = new Promise<void>((resolve, reject) => {
    child.once('error', error => {
      failure = error;
      reject(error);
    });
    child.once('close', (code, signal) => {
      disposeInterrupt();
      if (code === 0) return resolve();
      failure = new FrameError('ENCODE_FAILED', `FFmpeg exited ${code ?? signal}: ${messages.trim()}`);
      reject(failure);
    });
  });
  // The child can fail before anyone awaits completion; that is reported by the next write.
  completion.catch(() => {});
  const stdin = child.stdin!;
  stdin.on('error', error => {
    failure ??= error;
  });
  return {
    async write(buffer) {
      if (failure) throw failure;
      await withDeadline(
        new Promise<void>((resolve, reject) =>
          stdin.write(buffer, e => (e ? reject(failure ?? e) : resolve())),
        ),
        60_000,
        () => new FrameError('ENCODE_TIMEOUT', 'FFmpeg stopped accepting frames'),
      );
    },
    async finish() {
      stdin.end();
      await withDeadline(
        completion,
        600_000,
        () => new FrameError('ENCODE_TIMEOUT', 'FFmpeg did not finish the file'),
      );
    },
    async abort() {
      stdin.destroy();
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await completion.catch(() => {});
    },
  };
}
