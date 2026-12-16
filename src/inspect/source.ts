import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FrameError, usage } from '../errors.ts';
import { requireDirectory, requireFile } from '../files.ts';
import { audioStream, type Media, videoStream } from '../media/probe.ts';
import type { Project } from '../project.ts';
import { loadProject, workspace } from '../project.ts';

export { audioStream, type Media, readMedia, type Stream, videoStream } from '../media/probe.ts';

export interface Source {
  path: string;
  project?: Project;
  selection?: 'preview' | 'final';
}
const file = (path: string) => requireFile(resolve(path));

/**
 * What an inspection reads. An argument with a file extension or a leading "/" or "." is a media
 * file; anything else is a production ID (IDs never contain dots) and selects its preview or final.
 */
export function resolveSource(root: string, input: string, selection?: string, finalOnly = false): Source {
  if (selection !== undefined && selection !== 'preview' && selection !== 'final')
    usage('--source expects preview or final');
  if (input.startsWith('/') || input.startsWith('.') || /\.[A-Za-z0-9]+$/u.test(input)) {
    if (selection !== undefined) usage('--source applies to a production ID, not a file');
    return { path: file(input) };
  }
  workspace(root);
  const project = loadProject(root, input);
  const build = join(project.directory, 'build');
  const selected = selection ?? (finalOnly || existsSync(join(build, 'final.mp4')) ? 'final' : 'preview');
  const path = join(build, `${selected}.mp4`);
  if (!existsSync(path))
    throw new FrameError('NOT_RENDERED', `${input} has no ${selected}.mp4`, {
      hint: `Run ./bin/frame ${selected === 'final' ? 'render' : 'preview'} ${input} first.`,
    });
  return { path: file(path), project, selection: selected };
}
export function outputParent(source: Source, out?: string): string {
  // A user-specified output parent must exist; every command creates its own unique subdirectory.
  if (out !== undefined) return realpathSync(requireDirectory(resolve(out)));
  if (source.project) return requireDirectory(join(source.project.directory, 'build'));
  return realpathSync(tmpdir());
}
export function videoInterval(media: Media) {
  const stream = videoStream(media);
  if (!stream) throw new FrameError('NO_VIDEO', 'Input has no moving-image video stream');
  const start = Math.max(0, (stream.start ?? media.start) - media.start);
  const end = stream.duration !== null ? start + stream.duration : media.duration;
  if (end === null || end <= start || !Number.isFinite(end))
    throw new FrameError('UNKNOWN_DURATION', 'Visual inspection requires a known positive video duration');
  return { stream, start, end };
}
export function concise(media: Media) {
  const v = videoStream(media),
    a = audioStream(media);
  return {
    path: media.path,
    bytes: media.bytes,
    duration: media.duration,
    video: v ? { codec: v.codec, width: v.width, height: v.height, fps: v.fps, frames: v.frames } : null,
    audio: a ? { codec: a.codec, sampleRate: a.sampleRate, channels: a.channels } : null,
    streams: media.streams.length,
  };
}
