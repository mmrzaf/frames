import { appendFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, relative } from 'node:path';
import { parseManifest, readJson } from '../config.ts';
import { FrameError, messageOf } from '../errors.ts';
import { ensureDirectory, hashFile, json, stat } from '../files.ts';
import { acquireLock, onInterrupt } from '../lifecycle.ts';
import type { Project } from '../project.ts';
import { ffmpegPath, ffprobePath, findChromium, spawnEncoder, toolVersion } from '../tools.ts';
import { audioArguments, resolveAudio } from './audio.ts';
import { fingerprint, fontFingerprint } from './cache.ts';
import { openRenderPage, type RenderPage, workerDirectory } from './page.ts';
import { type VideoMode, type VideoProfile, videoProfile } from './profile.ts';
import { type AssetServer, serve } from './server.ts';
import { pngDimensions, validateVideo } from './validate.ts';

export { type VideoMode, type VideoProfile, videoProfile } from './profile.ts';

export interface Progress {
  done: number;
  total: number;
  elapsedSeconds: number;
}

/** Half the cores, at most six: each worker is a Chromium, and FFmpeg needs cores too. */
export function defaultWorkers(): number {
  return Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)));
}

/** Starting a browser costs about as much as a couple of dozen frames; do not start idle ones. */
const FRAMES_PER_WORKER = 24;

interface Session {
  project: Project;
  build: string;
  work: string;
  log: string;
  started: number;
  pages: RenderPage[];
}

/**
 * The shared shape of every render: one lock on build/, one temporary work directory, one asset
 * server, `workers` browser pages. Everything is torn down on success, failure or interrupt; the
 * browser and FFmpeg log is kept next to the output as `<output>.log`.
 */
async function withSession<T>(
  project: Project,
  operation: string,
  logName: string,
  page: { scale: number; workers: number },
  run: (session: Session) => Promise<T>,
): Promise<T> {
  const started = performance.now();
  const build = ensureDirectory(join(project.directory, 'build'));
  const lock = acquireLock(build, operation);
  const pages: RenderPage[] = [];
  let server: AssetServer | undefined;
  let work: string | undefined;
  let disposeWork = () => {};
  try {
    // Under the lock, so the manifest used for this run is the one on disk.
    const current = parseManifest(readJson(join(project.directory, 'video.json')), 'video.json');
    if (JSON.stringify(current) !== JSON.stringify(project.manifest))
      throw new FrameError('INPUT_CHANGED', 'video.json changed after it was loaded', {
        hint: 'Run the command again.',
      });
    const directory = mkdtempSync(join(build, '.frame-tmp-'));
    work = directory;
    disposeWork = onInterrupt(() => rmSync(directory, { recursive: true, force: true }));
    lock.setWork(directory);
    const log = join(directory, 'render.log');
    writeFileSync(log, `frame ${operation} ${project.id}\n`);
    try {
      server = await serve(project, { immutable: true });
      const { width, height } = project.manifest;
      const origin = server.origin;
      const opened = await Promise.allSettled(
        Array.from({ length: page.workers }, (_, i) =>
          openRenderPage({
            origin,
            width,
            height,
            scale: page.scale,
            work: workerDirectory(directory, i),
            log,
          }),
        ),
      );
      for (const result of opened) if (result.status === 'fulfilled') pages.push(result.value);
      const failed = opened.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      return await run({ project, build, work: directory, log, started, pages });
    } catch (error) {
      try {
        appendFileSync(log, `\nFAILED: ${error instanceof Error ? error.stack : error}\n`);
      } catch {
        // The log is a convenience; the error itself is what the caller reports.
      }
      throw error;
    }
  } finally {
    await Promise.all(pages.map(p => p.close().catch(() => {})));
    await server?.close();
    if (work) {
      try {
        renameSync(join(work, 'render.log'), join(build, logName));
      } catch {
        // The log is a convenience; never let it mask the render's own outcome.
      }
      rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    }
    disposeWork();
    lock.release();
  }
}

/**
 * Render frames [from, to) across the pages and hand them to `sink` strictly in order. Pages
 * take the next unrendered frame; finished frames wait in a bounded buffer until their turn.
 */
async function renderInOrder(
  pages: RenderPage[],
  from: number,
  to: number,
  sink: (png: Buffer, frame: number) => Promise<void>,
): Promise<void> {
  const finished = new Map<number, Buffer>();
  const window = pages.length * 3;
  let next = from;
  let written = from;
  let failure: unknown;
  let wake: () => void = () => {};
  let changed = new Promise<void>(resolve => (wake = resolve));
  const notify = () => {
    const resolve = wake;
    changed = new Promise<void>(r => (wake = r));
    resolve();
  };
  const workers = pages.map(async page => {
    try {
      while (failure === undefined && next < to) {
        const frame = next++;
        while (frame - written >= window && failure === undefined) await changed;
        if (failure !== undefined) return;
        finished.set(frame, await page.frame(frame));
        notify();
      }
    } catch (error) {
      failure ??= error;
      notify();
    }
  });
  try {
    while (written < to) {
      if (failure !== undefined) throw failure;
      const png = finished.get(written);
      if (!png) {
        await changed;
        continue;
      }
      finished.delete(written);
      await sink(png, written);
      written++;
      notify();
    }
  } catch (error) {
    // Stop the workers too: none starts another frame once the output has failed.
    failure ??= error;
    notify();
    throw error;
  }
  await Promise.all(workers);
  if (failure !== undefined) throw failure;
}

/** Versions of the tools a video depends on, for the cache key. Fails before any work if one is missing. */
function toolIdentity(): Record<string, string> {
  const tools = {
    chromium: findChromium(),
    ffmpeg: toolVersion(ffmpegPath()),
    ffprobe: toolVersion(ffprobePath()),
  };
  for (const [name, check] of Object.entries(tools))
    if (!check.ok)
      throw new FrameError('TOOL_MISSING', `${name} is not usable (${check.executable}): ${check.version}`, {
        hint: `Run ./bin/frame doctor; install it or set FRAME_${name.toUpperCase()}.`,
      });
  return { chromium: tools.chromium.version, ffmpeg: tools.ffmpeg.version };
}

export interface VideoOptions {
  from?: number;
  to?: number;
  workers?: number;
  /** Ignore a cached output with the same inputs. */
  fresh?: boolean;
  onProgress?: (progress: Progress) => void;
}

export interface VideoResult {
  ok: true;
  id: string;
  output: string;
  log: string;
  profile: VideoProfile;
  cached: boolean;
  workers: number;
  audioTracks: number;
  elapsedSeconds: number;
  sha256: string;
}

/** Chromium's screenshot is the CSS size times the device scale, rounded down. */
function checkScreenshot(png: Buffer, width: number, height: number): void {
  const size = pngDimensions(png);
  const [w, h] = [Math.floor(width), Math.floor(height)];
  if (size.width !== w || size.height !== h)
    throw new FrameError('INVALID_OUTPUT', `Screenshot is ${size.width}x${size.height}, expected ${w}x${h}`);
}

const seconds = (since: number) => Math.round(performance.now() - since) / 1000;

export async function renderVideo(
  project: Project,
  mode: VideoMode,
  options: VideoOptions = {},
): Promise<VideoResult> {
  const started = performance.now();
  const profile = videoProfile(project.manifest, mode, options);
  const frames = profile.to - profile.from;
  const { width, height } = project.manifest;
  const workers = Math.max(
    1,
    Math.min(options.workers ?? defaultWorkers(), Math.ceil(frames / FRAMES_PER_WORKER)),
  );
  const build = join(project.directory, 'build');
  const output = join(build, profile.filename);
  const metadata = `${output}.json`;
  const log = `${output}.log`;
  const tracks = resolveAudio(project);
  const tools = toolIdentity();
  const fonts = fontFingerprint();
  const key = fonts ? fingerprint(project, profile, tools, fonts) : null;
  const result = (cached: boolean, sha256: string, used: number): VideoResult => ({
    ok: true,
    id: project.id,
    output,
    log,
    profile,
    cached,
    workers: used,
    audioTracks: tracks.length,
    elapsedSeconds: seconds(started),
    sha256,
  });

  if (key && !options.fresh && stat(output)?.isFile() && stat(metadata)?.isFile()) {
    try {
      const previous = JSON.parse(readFileSync(metadata, 'utf8')) as { key?: string; sha256?: string };
      if (previous.key === key && previous.sha256 === hashFile(output))
        return result(true, previous.sha256, 0);
    } catch {
      // Unreadable metadata is not a cache hit; render again.
    }
  }

  return withSession(
    project,
    `${mode} render`,
    `${profile.filename}.log`,
    { scale: profile.scale, workers },
    async s => {
      const temporary = join(s.work, profile.filename);
      const encoder = spawnEncoder(
        [
          ...['-f', 'image2pipe', '-framerate', String(profile.fps), '-c:v', 'png', '-i', 'pipe:0'],
          ...audioArguments(tracks, profile.fps, profile.from, profile.to),
          // Scale to the even encoded size (half of an odd size is not even), and convert
          // Chromium's sRGB to limited-range BT.709 explicitly, as players expect.
          ...[
            '-vf',
            `scale=${profile.width}:${profile.height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1`,
          ],
          ...['-c:v', 'libx264', '-preset', mode === 'preview' ? 'veryfast' : 'medium'],
          ...['-crf', mode === 'preview' ? '23' : '18', '-pix_fmt', 'yuv420p'],
          ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
          ...['-movflags', '+faststart', '-map_metadata', '-1', temporary],
        ],
        s.log,
      );
      let done = 0;
      try {
        await renderInOrder(s.pages, profile.from, profile.to, async (png, frame) => {
          if (frame === profile.from) checkScreenshot(png, width * profile.scale, height * profile.scale);
          await encoder.write(png);
          options.onProgress?.({ done: ++done, total: frames, elapsedSeconds: seconds(s.started) });
        });
        await encoder.finish();
      } catch (error) {
        await encoder.abort();
        throw error;
      }
      await validateVideo(temporary, profile, tracks.length > 0);
      if (key && fingerprint(project, profile, tools, fonts!) !== key)
        throw new FrameError('INPUT_CHANGED', 'Source or assets changed during the render', {
          hint: 'Render again once edits are finished.',
        });
      const sha256 = hashFile(temporary);
      const final = result(false, sha256, s.pages.length);
      const staged = join(s.work, 'metadata.json');
      writeFileSync(staged, json({ ...final, key, tools, createdAt: new Date().toISOString() }));
      // A rename replaces whatever is there, a symlink included, without writing through it.
      // Media first: metadata without matching media is never a cache hit.
      renameSync(temporary, output);
      renameSync(staged, metadata);
      return final;
    },
  ).catch(error => {
    const hint = `Details: ${relative(project.directory, log)}`;
    if (!(error instanceof FrameError)) throw new FrameError('RENDER_FAILED', messageOf(error), { hint });
    if (error.code === 'LOCKED' || error.hint) throw error;
    throw new FrameError(error.code, error.message, { exitCode: error.exitCode, hint });
  });
}

export interface StillsResult {
  ok: true;
  id: string;
  stills: { frame: number; output: string }[];
  elapsedSeconds: number;
}

/** Render native-resolution PNGs of the given source frames in one browser session. */
export async function renderStills(
  project: Project,
  frames: number[],
  options: { workers?: number } = {},
): Promise<StillsResult> {
  const started = performance.now();
  const { durationFrames, width, height } = project.manifest;
  for (const frame of frames)
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= durationFrames)
      throw new FrameError('USAGE', `Frame ${frame} is outside 0..${durationFrames - 1}`, {
        exitCode: 2,
        hint: 'still --at takes frame indices, not seconds.',
      });
  const unique = [...new Set(frames)];
  const workers = Math.max(1, Math.min(options.workers ?? defaultWorkers(), unique.length));
  return withSession(project, 'still', 'still.log', { scale: 1, workers }, async s => {
    const stills: StillsResult['stills'] = [];
    let next = 0;
    await Promise.all(
      s.pages.map(async page => {
        while (next < unique.length) {
          const frame = unique[next++]!;
          const png = await page.frame(frame);
          checkScreenshot(png, width, height);
          const temporary = join(s.work, `still-${frame}.png`);
          writeFileSync(temporary, png);
          stills.push({ frame, output: join(s.build, `still-${frame}.png`) });
        }
      }),
    );
    for (const still of stills) renameSync(join(s.work, `still-${still.frame}.png`), still.output);
    stills.sort((a, b) => a.frame - b.frame);
    return { ok: true, id: project.id, stills, elapsedSeconds: seconds(started) };
  });
}
