// Every word on screen, kept out of layout code. Captions are cue lists in scene-local seconds,
// like a subtitle file: each cue shows until the next one starts.

export interface Cue {
  at: number;
  text: string;
}

export const TITLE = {
  headline: 'How bread rises',
  lede: 'Four ingredients, a couple of hours, and one hot oven.',
};

export const CHAPTERS = {
  ingredients: { number: 1, title: 'Four ingredients' },
  gluten: { number: 2, title: 'Gluten' },
  fermentation: { number: 3, title: 'Fermentation' },
  oven: { number: 4, title: 'The oven' },
  crumb: { number: 5, title: 'The crumb' },
} as const;

export type Chapter = keyof typeof CHAPTERS;

export const CAPTIONS: Record<Chapter, Cue[]> = {
  ingredients: [
    { at: 2.6, text: 'A plain loaf needs only flour, water, salt and yeast.' },
    { at: 7.5, text: 'Bakers weigh everything against the flour, which counts as 100%.' },
    { at: 13, text: 'This is a typical lean dough. For a 500 g bag of flour, it is just these numbers.' },
  ],
  gluten: [
    { at: 2.6, text: 'Flour holds two proteins, glutenin and gliadin.' },
    { at: 8.5, text: 'Water lets them unfold. Kneading links them into long chains.' },
    { at: 15.5, text: 'The result is gluten: a stretchy net that can hold gas.' },
  ],
  fermentation: [
    { at: 2.6, text: 'Yeast is alive. It feeds on sugars freed from the starch in flour.' },
    { at: 9.5, text: 'It breathes out carbon dioxide, and a little alcohol.' },
    { at: 16, text: 'The gluten net traps the gas, so the dough swells.' },
    { at: 22.5, text: 'At room temperature it roughly doubles in one to two hours.' },
  ],
  oven: [
    { at: 2.6, text: 'In the oven, the trapped gas expands and the loaf jumps up: oven spring.' },
    { at: 10, text: 'Around 60 °C the yeast dies, and the rise stops.' },
    {
      at: 17,
      text: 'The starch sets around the bubbles. On the surface, above about 140 °C, the crust browns.',
    },
    { at: 24, text: 'Inside, the loaf is done at around 95 °C.' },
  ],
  crumb: [
    { at: 2.6, text: 'Slice it open, and the whole story is there.' },
    { at: 9, text: 'Every hole is a bubble the yeast made.' },
    { at: 15, text: 'Every wall is gluten, set by the heat.' },
  ],
};

export const OUTRO = {
  headline: 'Flour, water, salt, yeast. And time.',
  credit: 'A Frame long-form example. Everything here is drawn in code.',
};
