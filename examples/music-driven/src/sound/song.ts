// The song's shape, shared by the sound generator and the visuals.

export const BPM = 120;
export const BEAT = 60 / BPM;
export const BAR = BEAT * 4;
export const BARS = 16;

/** A minor, F, C, G: one chord per bar, as MIDI note numbers. */
export const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [55, 60, 64],
  [55, 59, 62],
];

export const SECTIONS = [
  { name: 'intro', from: 0, to: 2 },
  { name: 'groove', from: 2, to: 4 },
  { name: 'build', from: 4, to: 8 },
  { name: 'drop', from: 8, to: 16 },
] as const;

export interface Note {
  kind: 'kick' | 'snare' | 'hat' | 'bass' | 'pluck' | 'chord' | 'riser';
  /** Seconds from the start of the music. */
  time: number;
  duration: number;
  velocity: number;
  pitch?: number;
  chord?: number;
}
