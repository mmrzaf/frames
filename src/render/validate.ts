import { FrameError } from '../errors.ts';
import { decodeDeadline, LOCAL_PROTOCOLS, probe, runFfmpeg } from '../tools.ts';
import type { VideoProfile } from './profile.ts';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function pngDimensions(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new FrameError('INVALID_OUTPUT', 'Not a PNG image');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** Check a finished MP4 against its profile, then decode it completely. */
export async function validateVideo(path: string, profile: VideoProfile, audio: boolean): Promise<void> {
  const meta = probe(path);
  const video = meta.streams.find(s => s.codec_type === 'video');
  const sound = meta.streams.find(s => s.codec_type === 'audio');
  const frames = profile.to - profile.from;
  const seconds = frames / profile.fps;
  const problems: string[] = [];
  if (meta.streams.length !== (audio ? 2 : 1)) problems.push(`${meta.streams.length} streams`);
  if (video?.codec_name !== 'h264' || video.pix_fmt !== 'yuv420p') problems.push('not H.264 yuv420p video');
  else {
    if (video.width !== profile.width || video.height !== profile.height)
      problems.push(`size ${video.width}x${video.height}, expected ${profile.width}x${profile.height}`);
    if (Number(video.nb_frames) !== frames) problems.push(`${video.nb_frames} frames, expected ${frames}`);
    if (video.r_frame_rate !== `${profile.fps}/1`) problems.push(`frame rate ${video.r_frame_rate}`);
    if (!(Math.abs(Number(video.duration) - seconds) <= 0.001))
      problems.push(`video duration ${video.duration} s`);
  }
  if (audio) {
    if (sound?.codec_name !== 'aac' || sound.sample_rate !== '48000' || sound.channels !== 2)
      problems.push('audio is not 48 kHz stereo AAC');
    else if (!(Math.abs(Number(sound.duration) - seconds) <= 0.06))
      problems.push(`audio duration ${sound.duration} s`);
  }
  if (problems.length)
    throw new FrameError(
      'INVALID_OUTPUT',
      `Encoded file does not match the requested profile: ${problems.join('; ')}`,
    );
  await runFfmpeg(
    ['-xerror', ...LOCAL_PROTOCOLS, '-i', path, '-map', '0:v:0', '-map', '0:a:0?', '-f', 'null', '-'],
    { code: 'INVALID_OUTPUT', timeoutMs: decodeDeadline(seconds) },
  );
}
