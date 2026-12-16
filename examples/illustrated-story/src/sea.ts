import { clamp, noise, random } from '@frame/motion';
import { HORIZON, SEA_BOTTOM } from './world.ts';

// The sea is drawn fresh every frame from closed-form noise in (x, row, time): no state is
// carried between frames, so any frame can be rendered alone.

export const WAVE_ROWS = 16;
export const GLINTS = 70;

/** Depth 0 at the horizon, 1 near the viewer. Rows crowd toward the horizon, as in perspective. */
export const depthY = (z: number) => HORIZON + (SEA_BOTTOM - HORIZON) * z * z;

export interface Wave {
  d: string;
  width: number;
  opacity: number;
}

export function waves(time: number, left: number, right: number): Wave[] {
  const rows: Wave[] = [];
  for (let row = 0; row < WAVE_ROWS; row++) {
    const z = (row + 0.6) / WAVE_ROWS;
    const y = depthY(z);
    const amplitude = 0.6 + 9 * z * z;
    const step = 26 + 50 * z;
    const scale = 0.0035 / (0.25 + z);
    let d = '';
    for (let x = left; x <= right + step; x += step) {
      const swell = noise(11, x * scale + time * 0.18, row * 1.7, time * 0.25);
      d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${(y + amplitude * swell).toFixed(1)}`;
    }
    rows.push({ d, width: 0.8 + 2.6 * z, opacity: 0.16 + 0.3 * z });
  }
  return rows;
}

export interface Glint {
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
}

/**
 * Glints on the water below a light at `x`, spreading toward the viewer like a real reflection
 * column. Each glint has a fixed place and twinkles with noise.
 */
export function glints(time: number, x: number, intensity: number, spread: number, seed: number): Glint[] {
  const out: Glint[] = [];
  for (let i = 0; i < GLINTS; i++) {
    const z = 0.04 + 0.9 * random(seed, i) ** 1.6;
    const lateral = (random(seed, i + 500) - 0.5) * spread * (0.12 + z);
    const drift = noise(seed, i * 0.37, time * 0.6) * 14 * z;
    const twinkle = clamp(noise(seed + 1, i * 1.31, time * 1.8) * 1.6 + 0.15);
    out.push({
      x: x + lateral + drift,
      y: depthY(z) + noise(11, x * 0.002, z * 16, time * 0.25) * 4 * z,
      width: 4 + 46 * z * (0.6 + random(seed, i + 900)),
      height: 0.8 + 2.4 * z,
      opacity: intensity * twinkle * (1 - Math.abs(lateral) / (spread * 0.62 + 1)),
    });
  }
  return out;
}
