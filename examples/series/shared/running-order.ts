import type { SceneSpec } from '@frame/motion';
import { PACE } from './style.ts';

// Every episode's running order: ident, question, the episode's own scenes, answer, end card,
// each crossfading into the next. Pure data, so tests and audio cues can use it outside a browser.

export interface Part {
  id: string;
  duration: number;
}

export function runningOrder(body: readonly Part[]): SceneSpec[] {
  const overlap = PACE.crossfade;
  return [
    { id: 'ident', duration: PACE.ident },
    { id: 'question', duration: PACE.question, overlap },
    ...body.map(part => ({ ...part, overlap })),
    { id: 'answer', duration: PACE.answer, overlap },
    { id: 'end', duration: PACE.end, overlap },
  ];
}
