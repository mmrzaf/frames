import type { Rect, Vec2 } from './geometry.ts';
import { random } from './random.ts';
import { finite, positive } from './timing.ts';
export interface Camera {
  center: Vec2;
  zoom?: number;
  rotation?: number;
  offset?: Vec2;
}
/** World -> screen affine transform. Positive rotation is clockwise in screen coordinates (radians). */
export function cameraMatrix(
  width: number,
  height: number,
  camera: Camera,
): readonly [number, number, number, number, number, number] {
  positive(width, 'width');
  positive(height, 'height');
  const z = positive(camera.zoom ?? 1, 'zoom'),
    r = finite(camera.rotation ?? 0, 'rotation');
  const [x, y] = camera.center,
    [ox, oy] = camera.offset ?? [0, 0];
  for (const n of [x, y, ox, oy]) finite(n, 'coordinate');
  const a = z * Math.cos(r),
    b = z * Math.sin(r),
    c = -b,
    d = a;
  return [a, b, c, d, width / 2 + ox - a * x - c * y, height / 2 + oy - b * x - d * y];
}
/** Use with CSS transform-origin: 0 0, or as an SVG group transform. */
export function cameraTransform(width: number, height: number, camera: Camera): string {
  return `matrix(${cameraMatrix(width, height, camera).join(',')})`;
}
export function focusCamera(width: number, height: number, rect: Rect, padding = 0): Camera {
  positive(width, 'width');
  positive(height, 'height');
  positive(rect.width, 'rect width');
  positive(rect.height, 'rect height');
  finite(rect.x, 'rect x');
  finite(rect.y, 'rect y');
  if (finite(padding, 'padding') < 0 || padding * 2 >= Math.min(width, height))
    throw new RangeError('invalid camera padding');
  return {
    center: [rect.x + rect.width / 2, rect.y + rect.height / 2],
    zoom: Math.min((width - 2 * padding) / rect.width, (height - 2 * padding) / rect.height),
  };
}
/** Smooth seeded shake offset. amplitude in pixels, frequency in cycles/sec. */
export function shake(time: number, seed: number, amplitude = 10, frequency = 8): Vec2 {
  finite(time, 'time');
  finite(amplitude, 'amplitude');
  positive(frequency, 'frequency');
  const p = frequency * Math.max(0, time),
    i = Math.floor(p),
    t = p - i,
    s = t * t * (3 - 2 * t);
  const axis = (j: number) => {
    const a = random(seed, i * 2 + j) * 2 - 1,
      b = random(seed, (i + 1) * 2 + j) * 2 - 1;
    return amplitude * (a + (b - a) * s);
  };
  if (amplitude < 0) throw new RangeError('amplitude must be nonnegative');
  return [axis(0), axis(1)];
}
