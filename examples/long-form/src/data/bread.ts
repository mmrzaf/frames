// The numbers behind the film: typical values for a lean bread dough and a home oven.

/** Baker's percentages: each ingredient by weight, relative to the flour. */
export const RECIPE = [
  { name: 'Flour', percent: 100 },
  { name: 'Water', percent: 65 },
  { name: 'Salt', percent: 2 },
  { name: 'Yeast', percent: 1 },
] as const;

export const FLOUR_GRAMS = 500;

/** Dough volume relative to the start, over two hours of proofing at room temperature. */
export const PROOF = { hours: 2, rise: 2 } as const;

/** Temperatures through a 35-minute bake, in °C: the middle of the loaf and its surface. */
export const BAKE = {
  minutes: 35,
  // Exponential approach to `to`: the core passes 60 °C near minute 8 and 95 °C near minute 34;
  // the surface passes 140 °C near minute 9.
  core: { from: 25, to: 100, rate: 0.08 },
  surface: { from: 25, to: 180, rate: 0.15 },
  thresholds: [
    { at: 60, label: 'yeast dies' },
    { at: 95, label: 'done inside' },
    { at: 140, label: 'crust browns' },
  ],
} as const;

/** A heating curve that rises fast and levels off, as a loaf's temperature does. */
export function heating(from: number, to: number, minute: number, rate: number): number {
  return to - (to - from) * Math.exp(-minute * rate);
}
