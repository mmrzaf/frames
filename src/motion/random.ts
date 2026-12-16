/** Stateless 32-bit integer hash. Same seed/index gives the same value in any order. */
export function random(seed: number, index = 0): number {
  if (
    !Number.isSafeInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index > 0xffffffff
  )
    throw new RangeError('seed and index must be uint32');
  let x = (seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}
/** Stateful local generator. Recreate with the same seed inside render/setup; never advance across frames. */
export function rng(seed: number): () => number {
  random(seed);
  let index = 0;
  return () => random(seed, index++);
}

/** uint32 lattice hash of integer coordinates, for noise. */
function lattice(seed: number, x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul(z | 0, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return random(seed, (h ^ (h >>> 15)) >>> 0);
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * Smooth value noise in [-1, 1] over up to three dimensions, continuous in every coordinate.
 * Use time as one coordinate for organic drift: noise(seed, time * 0.5) or noise(seed, x, y, time).
 */
export function noise(seed: number, x: number, y = 0, z = 0): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
    throw new RangeError('noise coordinates must be finite');
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [fade(x - ix), fade(y - iy), fade(z - iz)];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const corner = (dx: number, dy: number, dz: number) => lattice(seed, ix + dx, iy + dy, iz + dz);
  const plane = (dz: number) =>
    mix(mix(corner(0, 0, dz), corner(1, 0, dz), u), mix(corner(0, 1, dz), corner(1, 1, dz), u), v);
  return mix(plane(0), plane(1), w) * 2 - 1;
}
