import { ease, progress } from '@frame/motion';

// The light of the whole film is one palette that moves through four moments. Every layer asks
// for its color here, so the scene stays coherent while the sun goes down.

export type Color = readonly [number, number, number];

interface Palette {
  skyTop: Color;
  skyMid: Color;
  horizon: Color;
  sun: Color;
  far: Color;
  near: Color;
  sea: Color;
  deep: Color;
  wave: Color;
  land: Color;
}

const hex = (value: string): Color => [
  Number.parseInt(value.slice(1, 3), 16),
  Number.parseInt(value.slice(3, 5), 16),
  Number.parseInt(value.slice(5, 7), 16),
];

const palette = (colors: Record<keyof Palette, string>) =>
  Object.fromEntries(Object.entries(colors).map(([key, value]) => [key, hex(value)])) as unknown as Palette;

const GOLDEN = palette({
  skyTop: '#6f9bd1',
  skyMid: '#f0c995',
  horizon: '#ffb46a',
  sun: '#fff3d1',
  far: '#9a92b4',
  near: '#6a6890',
  sea: '#5a80aa',
  deep: '#2b4a74',
  wave: '#ffe7bd',
  land: '#3d3854',
});
const SUNSET = palette({
  skyTop: '#4a5a9c',
  skyMid: '#e48b7c',
  horizon: '#ff8b4d',
  sun: '#ffd38c',
  far: '#7a6795',
  near: '#4f4874',
  sea: '#5d6196',
  deep: '#2b3062',
  wave: '#ffbf8f',
  land: '#2c2742',
});
const DUSK = palette({
  skyTop: '#1d2256',
  skyMid: '#5a3e78',
  horizon: '#c2617a',
  sun: '#ff9d6c',
  far: '#3f3968',
  near: '#2d2a52',
  sea: '#323b6d',
  deep: '#171d44',
  wave: '#d98ca2',
  land: '#1d1a35',
});
const NIGHT = palette({
  skyTop: '#060a1d',
  skyMid: '#10183a',
  horizon: '#22305d',
  sun: '#ff9d6c',
  far: '#1a2248',
  near: '#111737',
  sea: '#142046',
  deep: '#070c23',
  wave: '#8ea6e0',
  land: '#090d22',
});

const STOPS = [
  { at: 0, palette: GOLDEN },
  { at: 9, palette: SUNSET },
  { at: 15, palette: DUSK },
  { at: 20.5, palette: NIGHT },
];

export function mix(a: Color, b: Color, t: number): Color {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function css(color: Color, alpha = 1): string {
  const [r, g, b] = color.map(Math.round);
  return alpha === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha.toFixed(3)})`;
}

/** The palette at `time`, eased between the neighboring stops. */
export function paletteAt(time: number): Palette {
  const next = STOPS.findIndex(stop => stop.at > time);
  if (next === -1) return STOPS.at(-1)!.palette;
  if (next === 0) return STOPS[0]!.palette;
  const from = STOPS[next - 1]!;
  const to = STOPS[next]!;
  const t = ease.inOutSine(progress(time, from.at, to.at));
  const keys = Object.keys(from.palette) as (keyof Palette)[];
  return Object.fromEntries(
    keys.map(key => [key, mix(from.palette[key], to.palette[key], t)]),
  ) as unknown as Palette;
}

/** How dark it is, 0 at golden hour to 1 at night: drives stars, lamps and window lights. */
export function nightfall(time: number): number {
  return ease.inOutSine(progress(time, 12, 20.5));
}
