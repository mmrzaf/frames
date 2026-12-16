import type { FrameContext, SetupContext } from '@frame/motion';
import { ease, tween } from '@frame/motion';

// A starting point: replace all of it. setup() builds the scene once; render() sets each frame
// from `time` alone, so any frame can be rendered first, in any order, on any worker.

const BACKGROUND = '#161616';
const ACCENT = '#d0e9cb';

let dot: SVGCircleElement;

export function setup({ root, width, height }: SetupContext): void {
  root.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%">
      <rect width="100%" height="100%" fill="${BACKGROUND}"/>
      <circle cy="${height / 2}" r="${Math.min(width, height) * 0.09}" fill="${ACCENT}"/>
    </svg>`;
  dot = root.querySelector('circle')!;
}

export function render({ width, time, durationFrames, fps }: FrameContext): void {
  const end = durationFrames / fps;
  dot.setAttribute('cx', String(tween(time, 0, end, width * 0.2, width * 0.8, ease.inOutCubic)));
}
