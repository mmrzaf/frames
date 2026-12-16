import { noise, progress } from '@frame/motion';
import { attrs, svg } from './svg.ts';

// Rising wisps: steam above a loaf, or heat shimmer in an oven. Each wisp is a wavy stroke that
// rises from `base` over `period` seconds while fading in and out, then starts again; the wisps
// are staggered so that some are always on their way up.

export interface WispOptions {
  /** x of each wisp's column. */
  columns: number[];
  base: number;
  rise: number;
  length: number;
  period: number;
  color: string;
  width: number;
  opacity: number;
  seed: number;
}

export interface Wisps {
  draw(time: number, strength: number): void;
}

export function wisps(parent: SVGElement, options: WispOptions): Wisps {
  const group = svg('g', { fill: 'none', stroke: options.color, 'stroke-linecap': 'round' }, parent);
  const paths = options.columns.flatMap((x, column) =>
    [0, 0.5].map(phase => ({
      x,
      phase: phase + column * 0.29,
      path: svg('path', { 'stroke-width': options.width }, group),
      seed: options.seed + column * 2 + phase * 2,
    })),
  );
  return {
    draw(time, strength) {
      for (const wisp of paths) {
        const age = (time / options.period + wisp.phase) % 1;
        const bottom = options.base - age * options.rise;
        let d = '';
        for (let step = 0; step <= 8; step++) {
          const y = bottom - (step / 8) * options.length;
          const sway = 10 * noise(wisp.seed, y / 50, time * 0.4) * (0.4 + (options.base - y) / options.rise);
          d += `${step ? 'L' : 'M'}${(wisp.x + sway).toFixed(1)} ${y.toFixed(1)}`;
        }
        const fade = progress(age, 0, 0.25) * (1 - progress(age, 0.6, 1));
        attrs(wisp.path, { d, opacity: options.opacity * fade * strength });
      }
    },
  };
}
