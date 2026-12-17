import { finite, positive } from './timing.ts';
/** What render() receives for each frame. */
export interface FrameContext {
  /** The element you draw into: logical width x height pixels, clipped, black underneath. */
  root: HTMLElement;
  /** Zero-based source frame. */
  frame: number;
  /** frame / fps, in seconds. */
  time: number;
  fps: number;
  durationFrames: number;
  width: number;
  height: number;
  /** The manifest seed, for random(seed, index). */
  seed: number;
  /** URL of a file below assets/, e.g. asset('images/sky.png'). */
  asset: (path: string) => string;
  /** Show the frame at `seconds` of a paused <video>; await it in every frame that shows video. */
  seekVideo: (video: HTMLVideoElement, seconds: number) => Promise<void>;
}

/** What setup() receives once, before the first frame. */
export type SetupContext = Omit<FrameContext, 'frame' | 'time'>;
export interface AudioTrack {
  asset: string;
  start?: number;
  trimStart?: number;
  duration?: number;
  gain?: number;
  fadeIn?: number;
  fadeOut?: number;
}
export function seconds(frame: number, fps: number): number {
  return finite(frame, 'frame') / positive(fps, 'fps');
}
/** Build an audio.json-compatible cue. Use in a Node authoring script; does not play audio. */
export function audioCue(
  asset: string,
  frame: number,
  fps: number,
  options: Omit<AudioTrack, 'asset' | 'start'> = {},
): AudioTrack {
  const local = /^(?:assets|\.\.\/shared)\//u.exec(asset);
  if (
    !local ||
    asset
      .slice(local[0].length)
      .split('/')
      .some(p => !p || p === '.' || p === '..' || p.includes('\\') || /\p{Cc}/u.test(p))
  )
    throw new RangeError('audio asset must be below assets/ or ../shared/');
  if (!Number.isSafeInteger(frame) || frame < 0) throw new RangeError('frame must be a nonnegative integer');
  const { trimStart, duration, gain, fadeIn, fadeOut } = options;
  for (const [name, value] of Object.entries({ trimStart, duration, gain, fadeIn, fadeOut }))
    if (value !== undefined && finite(value, name) < 0) throw new RangeError(`${name} must be nonnegative`);
  if (
    (duration !== undefined && duration < 1 / 48000) ||
    (gain !== undefined && gain > 8) ||
    (duration !== undefined && (fadeIn ?? 0) + (fadeOut ?? 0) > duration + 1e-12)
  )
    throw new RangeError('invalid audio cue');
  return {
    asset,
    start: seconds(frame, fps),
    ...(trimStart === undefined ? {} : { trimStart }),
    ...(duration === undefined ? {} : { duration }),
    ...(gain === undefined ? {} : { gain }),
    ...(fadeIn === undefined ? {} : { fadeIn }),
    ...(fadeOut === undefined ? {} : { fadeOut }),
  };
}
