import { join } from 'node:path';
import { type AudioTrack, parseAudio, readJson } from '../config.ts';
import { FrameError } from '../errors.ts';
import { safeFile, stat } from '../files.ts';
import type { Project } from '../project.ts';
import { LOCAL_PROTOCOLS, probe } from '../tools.ts';

const SAMPLE_RATE = 48_000;

/** A validated track with its resolved source file and the seconds of source it plays. */
export interface ResolvedTrack extends AudioTrack {
  file: string;
  duration: number;
}

/** Read audio.json, if any, and check each track against its actual source file. */
export function resolveAudio(project: Project): ResolvedTrack[] {
  const path = join(project.directory, 'audio.json');
  if (!stat(path)) return [];
  const { durationFrames, fps } = project.manifest;
  const tracks = parseAudio(readJson(path), durationFrames / fps, `${project.id}/audio.json`);
  return tracks.map((track, i) => {
    const where = `${project.id}/audio.json[${i}]`;
    const file = track.asset.startsWith('../shared/')
      ? safeFile(
          project.shared ?? join(project.directory, '..', 'shared'),
          track.asset.slice('../shared/'.length),
        )
      : safeFile(project.directory, track.asset);
    const meta = probe(file);
    const stream = meta.streams.find(s => s.codec_type === 'audio');
    if (!stream) throw new FrameError('INVALID_AUDIO', `${where}: ${track.asset} has no audio stream`);
    const available = Number(stream.duration ?? meta.format.duration) - track.trimStart;
    if (!Number.isFinite(available) || available <= 0)
      throw new FrameError('INVALID_AUDIO', `${where}: trimStart is past the end of ${track.asset}`);
    const duration = track.duration ?? available;
    if (duration > available + 0.001)
      throw new FrameError(
        'INVALID_AUDIO',
        `${where}: duration exceeds the ${available.toFixed(3)} s of source after trimStart`,
      );
    if (track.fadeIn + track.fadeOut > duration + 1e-9)
      throw new FrameError('INVALID_AUDIO', `${where}: fades are longer than the track`);
    return { ...track, file, duration };
  });
}

/**
 * FFmpeg arguments that mix the tracks on the absolute source timeline and cut the rendered
 * interval [from, to) frames. Input 0 is the video; tracks are inputs 1..n.
 */
export function audioArguments(tracks: ResolvedTrack[], fps: number, from: number, to: number): string[] {
  if (!tracks.length) return ['-map', '0:v:0', '-an'];
  const inputs = tracks.flatMap(t => [...LOCAL_PROTOCOLS, '-i', t.file]);
  const chains = tracks.map((t, i) => {
    const filters = [
      `aresample=${SAMPLE_RATE}`,
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      `atrim=start=${t.trimStart}:duration=${t.duration}`,
      'asetpts=PTS-STARTPTS',
      `volume=${t.gain}`,
      ...(t.fadeIn ? [`afade=t=in:st=0:d=${t.fadeIn}`] : []),
      ...(t.fadeOut ? [`afade=t=out:st=${Math.max(0, t.duration - t.fadeOut)}:d=${t.fadeOut}`] : []),
      // Delay by whole samples so a cue lands on the same sample in every render.
      `adelay=${Math.round(t.start * SAMPLE_RATE)}S:all=1`,
    ];
    return `[${i + 1}:a:0]${filters.join(',')}[a${i}]`;
  });
  const labels = tracks.map((_, i) => `[a${i}]`).join('');
  const mix = `${labels}amix=inputs=${tracks.length}:duration=longest:normalize=0,apad,atrim=start=${from / fps}:end=${to / fps},asetpts=PTS-STARTPTS[aout]`;
  return [
    ...inputs,
    '-filter_complex',
    [...chains, mix].join(';'),
    '-map',
    '0:v:0',
    '-map',
    '[aout]',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    '2',
  ];
}
