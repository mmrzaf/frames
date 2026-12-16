import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { requireFile } from '../files.ts';
import { probe } from '../tools.ts';

/** ffprobe output normalized: numbers are numbers, unknowns are null. */
export interface Stream {
  index: number;
  type: string;
  codec: string;
  width: number | null;
  height: number | null;
  fps: number | null;
  nominalFps: number | null;
  duration: number | null;
  start: number | null;
  frames: number | null;
  pixelFormat: string | null;
  sampleRate: number | null;
  channels: number | null;
  attachedPicture: boolean;
}
export interface Media {
  path: string;
  bytes: number;
  format: string;
  duration: number | null;
  start: number;
  streams: Stream[];
}
const finite = (value: unknown): number | null =>
  value === null || value === undefined || value === '' || value === 'N/A' || !Number.isFinite(Number(value))
    ? null
    : Number(value);
function rate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const [a = Number.NaN, b = Number.NaN] = value.split('/').map(Number);
  const r = a / b;
  return Number.isFinite(r) && r > 0 ? r : null;
}
export function readMedia(path: string): Media {
  const absolute = requireFile(resolve(path));
  const raw = probe(absolute);
  const streams: Stream[] = (raw.streams ?? []).map(s => ({
    index: Number(s.index),
    type: String(s.codec_type ?? ''),
    codec: String(s.codec_name ?? ''),
    width: finite(s.width),
    height: finite(s.height),
    fps: rate(s.avg_frame_rate),
    nominalFps: rate(s.r_frame_rate),
    duration: finite(s.duration),
    start: finite(s.start_time),
    frames: finite(s.nb_frames),
    pixelFormat: typeof s.pix_fmt === 'string' ? s.pix_fmt : null,
    sampleRate: finite(s.sample_rate),
    channels: finite(s.channels),
    attachedPicture:
      (
        s.disposition as
          | {
              attached_pic?: number;
            }
          | undefined
      )?.attached_pic === 1,
  }));
  return {
    path: absolute,
    bytes: statSync(absolute).size,
    format: String(raw.format?.format_name ?? ''),
    duration: finite(raw.format?.duration),
    start: finite(raw.format?.start_time) ?? 0,
    streams,
  };
}
export const videoStream = (media: Media) =>
  media.streams.find(s => s.type === 'video' && !s.attachedPicture);
export const audioStream = (media: Media) => media.streams.find(s => s.type === 'audio');
