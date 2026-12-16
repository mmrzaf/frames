// The film's running order: every scene's id and length in seconds, and how far it overlaps the
// one before. This is the only place where time is decided; video.json's durationFrames must
// equal ceil(timeline(FILM).duration × fps), which the example tests check.

export const FILM = [
  { id: 'title', duration: 8 },
  { id: 'ingredients', duration: 20, overlap: 1 },
  { id: 'gluten', duration: 24, overlap: 1 },
  { id: 'fermentation', duration: 30, overlap: 1 },
  { id: 'oven', duration: 32, overlap: 1 },
  { id: 'crumb', duration: 24, overlap: 1 },
  { id: 'outro', duration: 12, overlap: 1 },
] as const;
