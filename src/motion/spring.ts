import { finite, positive } from './timing.ts';
export interface SpringOptions {
  mass?: number;
  stiffness?: number;
  damping?: number;
  velocity?: number;
}
/** Analytic damped oscillator from 0 toward 1, with initial velocity in units/sec.
 * Unclamped (overshoot is intentional). time is elapsed seconds, not frames. */
export function spring(time: number, options: SpringOptions = {}): number {
  finite(time, 'time');
  const m = positive(options.mass ?? 1, 'mass'),
    k = positive(options.stiffness ?? 170, 'stiffness');
  const c = finite(options.damping ?? 20, 'damping'),
    v = finite(options.velocity ?? 0, 'velocity');
  if (c < 0) throw new RangeError('damping must be nonnegative');
  const w = Math.sqrt(k / m),
    a = c / (2 * m);
  positive(w, 'natural frequency');
  finite(a, 'decay');
  if (time <= 0) return 0;
  // displacement y=x-1; y(0)=-1 and y'(0)=v.
  const delta = w * w - a * a;
  if (!Number.isFinite(delta)) throw new RangeError('spring parameters exceed numeric range');
  let y: number;
  if (Math.abs(delta) <= 1e-10 * w * w) {
    const decay = Math.exp(-a * time);
    y = decay === 0 ? 0 : (-1 + (v - a) * time) * decay;
  } else if (delta > 0) {
    const b = Math.sqrt(delta),
      decay = Math.exp(-a * time);
    y = decay === 0 ? 0 : decay * (-Math.cos(b * time) + ((v - a) / b) * Math.sin(b * time));
  } else {
    const b = Math.sqrt(-delta),
      r2 = -a - b,
      r1 = -(w * w) / (a + b);
    const A = (v + r2) / (r1 - r2),
      B = -1 - A;
    y = A * Math.exp(r1 * time) + B * Math.exp(r2 * time);
  }
  return finite(1 + y, 'spring result');
}
