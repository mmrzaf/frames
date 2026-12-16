import { finite, lerp, positive } from './timing.ts';
export type Vec2 = readonly [number, number];
export const vec = Object.freeze({
  add: (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]],
  sub: (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]],
  scale: (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s],
  length: (a: Vec2): number => Math.hypot(...a),
  distance: (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]),
  lerp: (a: Vec2, b: Vec2, t: number): Vec2 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)],
  rotate: (a: Vec2, radians: number): Vec2 => [
    a[0] * Math.cos(radians) - a[1] * Math.sin(radians),
    a[0] * Math.sin(radians) + a[1] * Math.cos(radians),
  ],
  normalize: (a: Vec2): Vec2 => {
    const n = Math.hypot(...a);
    return n === 0 ? [0, 0] : [a[0] / n, a[1] / n];
  },
});
/** Cubic Bézier parametric point; t is not arc-length normalized. */
export function bezier(a: Vec2, b: Vec2, c: Vec2, d: Vec2, t: number): Vec2 {
  const ab = vec.lerp(a, b, t),
    bc = vec.lerp(b, c, t),
    cd = vec.lerp(c, d, t);
  return vec.lerp(vec.lerp(ab, bc, t), vec.lerp(bc, cd, t), t);
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Fit a source rectangle into a viewport, preserving aspect ratio. */
export function fitRect(source: Rect, target: Rect, mode: 'contain' | 'cover' = 'contain'): Rect {
  for (const r of [source, target]) {
    finite(r.x, 'x');
    finite(r.y, 'y');
    positive(r.width, 'width');
    positive(r.height, 'height');
  }
  if (mode !== 'contain' && mode !== 'cover') throw new RangeError('invalid fit mode');
  const scale = Math[mode === 'contain' ? 'min' : 'max'](
    target.width / source.width,
    target.height / source.height,
  );
  const width = source.width * scale,
    height = source.height * scale;
  return {
    x: target.x + (target.width - width) / 2,
    y: target.y + (target.height - height) / 2,
    width,
    height,
  };
}
