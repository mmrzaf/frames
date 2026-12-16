import type { Manifest } from '../config.ts';
import { usage } from '../errors.ts';

export type VideoMode = 'preview' | 'final';

/** What one video render produces. Frame ranges are zero-based source frames, [from, to). */
export interface VideoProfile {
  mode: VideoMode;
  from: number;
  to: number;
  /** Encoded size: native for final, half (rounded to even) for preview. */
  width: number;
  height: number;
  fps: number;
  /** Device pixel ratio; layout always uses the manifest's logical size. */
  scale: number;
  filename: string;
}

const even = (n: number) => Math.max(2, 2 * Math.round(n / 2));

export function videoProfile(
  manifest: Manifest,
  mode: VideoMode,
  range: { from?: number; to?: number } = {},
): VideoProfile {
  const from = range.from ?? 0;
  const to = range.to ?? manifest.durationFrames;
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to <= from ||
    to > manifest.durationFrames
  )
    usage(
      `Frame range [${from}, ${to}) is outside the production`,
      `Use 0 <= --from < --to <= ${manifest.durationFrames}; these are frame indices, not seconds.`,
    );
  const scale = mode === 'preview' ? 0.5 : 1;
  const whole = from === 0 && to === manifest.durationFrames;
  return {
    mode,
    from,
    to,
    width: even(manifest.width * scale),
    height: even(manifest.height * scale),
    fps: manifest.fps,
    scale,
    filename: `${mode}${whole ? '' : `-${from}-${to}`}.mp4`,
  };
}
