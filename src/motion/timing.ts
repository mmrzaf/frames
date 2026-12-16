/** Pure numeric helpers. Time can be seconds or frames; use one unit consistently. */
export type Ease = (progress: number) => number;
export function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
}
export function positive(value: number, name: string): number {
  if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive`);
  return value;
}
export function clamp(value: number, min = 0, max = 1): number {
  finite(value, 'value');
  finite(min, 'min');
  finite(max, 'max');
  if (min > max) throw new RangeError('min must not exceed max');
  return Math.max(min, Math.min(max, value));
}
export function lerp(a: number, b: number, t: number): number {
  return finite(a, 'a') * (1 - finite(t, 'progress')) + finite(b, 'b') * t;
}
/** Clamped normalized progress. Zero-length interval is a step. */
export function progress(time: number, start: number, end: number): number {
  finite(time, 'time');
  finite(start, 'start');
  finite(end, 'end');
  if (end < start) throw new RangeError('end must be >= start');
  return start === end ? Number(time >= end) : clamp((time - start) / (end - start));
}
const linear: Ease = t => clamp(t);
const inCubic: Ease = t => clamp(t) ** 3;
const outCubic: Ease = t => 1 - (1 - clamp(t)) ** 3;
const inOutCubic: Ease = t => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
const inOutSine: Ease = t => (1 - Math.cos(Math.PI * clamp(t))) / 2;
const inExpo: Ease = t => {
  t = clamp(t);
  return t === 0 ? 0 : 2 ** (10 * t - 10);
};
const outExpo: Ease = t => {
  t = clamp(t);
  return t === 1 ? 1 : 1 - 2 ** (-10 * t);
};
const outBack: Ease = t => {
  t = clamp(t);
  return t === 0 || t === 1 ? t : 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;
};
const outElastic: Ease = t => {
  t = clamp(t);
  return t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin(((10 * t - 0.75) * 2 * Math.PI) / 3) + 1;
};
const outBounce: Ease = t => {
  t = clamp(t);
  const n = 7.5625,
    d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) {
    t -= 1.5 / d;
    return n * t * t + 0.75;
  }
  if (t < 2.5 / d) {
    t -= 2.25 / d;
    return n * t * t + 0.9375;
  }
  t -= 2.625 / d;
  return n * t * t + 0.984375;
};
export const ease = Object.freeze({
  linear,
  inCubic,
  outCubic,
  inOutCubic,
  inOutSine,
  inExpo,
  outExpo,
  outBack,
  outElastic,
  outBounce,
});
export function tween(
  time: number,
  start: number,
  end: number,
  from: number,
  to: number,
  easing: Ease = linear,
): number {
  return lerp(from, to, easing(progress(time, start, end)));
}
export interface Keyframe {
  at: number;
  value: number;
  ease?: Ease;
}
/** Easing belongs to the outgoing segment. Holds before first/after last. */
export function keyframes(time: number, keys: readonly Keyframe[]): number {
  finite(time, 'time');
  if (!keys.length) throw new RangeError('keyframes requires at least one key');
  let previous: Keyframe | undefined;
  for (const key of keys) {
    finite(key.at, 'key time');
    finite(key.value, 'key value');
    if (previous && key.at <= previous.at) throw new RangeError('key times must be strictly increasing');
    previous = key;
  }
  const first = keys[0]!;
  if (time <= first.at) return first.value;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!;
    const b = keys[i]!;
    if (time <= b.at) return time === b.at ? b.value : tween(time, a.at, b.at, a.value, b.value, a.ease);
  }
  return keys.at(-1)!.value;
}
export function stagger(
  time: number,
  index: number,
  start: number,
  duration: number,
  gap: number,
  easing: Ease = linear,
): number {
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError('index must be a nonnegative integer');
  positive(duration, 'duration');
  if (finite(gap, 'gap') < 0) throw new RangeError('gap must be nonnegative');
  const at = start + index * gap;
  return easing(progress(time, at, at + duration));
}
/** Half-open clip on the source timeline; localTime/progress are clamped. */
export function clip(time: number, start: number, duration: number) {
  positive(duration, 'duration');
  finite(time, 'time');
  finite(start, 'start');
  const localTime = clamp(time - start, 0, duration);
  return { active: time >= start && time < start + duration, localTime, progress: localTime / duration };
}
/** Opacity envelope, zero outside [start,end); fades cannot overlap. */
export function fade(
  time: number,
  start: number,
  end: number,
  fadeIn = 0,
  fadeOut = 0,
  easing: Ease = linear,
): number {
  positive(end - start, 'interval');
  if (
    finite(fadeIn, 'fadeIn') < 0 ||
    finite(fadeOut, 'fadeOut') < 0 ||
    fadeIn + fadeOut > end - start + 1e-12
  )
    throw new RangeError('invalid fade durations');
  if (!clip(time, start, end - start).active) return 0;
  return clamp(
    Math.min(
      fadeIn ? easing(progress(time, start, start + fadeIn)) : 1,
      fadeOut ? 1 - easing(progress(time, end - fadeOut, end)) : 1,
    ),
  );
}
/** Crossfade weights, sum to 1 even if an overshooting ease is supplied. */
export function crossfade(time: number, start: number, end: number, easing: Ease = linear) {
  const incoming = clamp(easing(progress(time, start, end)));
  return { outgoing: 1 - incoming, incoming };
}
