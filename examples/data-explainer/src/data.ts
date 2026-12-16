// Illustrative data for a fictional place. Every number here is invented for the example.

export const PLACE = 'Arden Valley';
export const YEARS = [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024] as const;

/** Annual rainfall, millimetres. */
export const RAINFALL = [812, 768, 731, 655, 512, 604, 701, 744, 790, 826];
export const RAINFALL_AVERAGE = Math.round(RAINFALL.reduce((a, b) => a + b, 0) / RAINFALL.length);

/** Reservoir level at the end of each year, percent of capacity. */
export const RESERVOIR = [78, 74, 69, 58, 41, 47, 55, 63, 71, 76];
export const RESERVOIR_TARGET = 60;

/** Where a typical year's water goes, percent. */
export const USES = [
  { name: 'Farms', share: 52 },
  { name: 'Homes', share: 24 },
  { name: 'Industry', share: 16 },
  { name: 'Lost in pipes', share: 8 },
] as const;
