import { ease, progress } from '@frame/motion';
import type { Cue } from '../data/copy.ts';
import { COLOR } from '../style.ts';

// Narration-style captions from a cue list. Each cue holds until the next one, or until the
// scene is about to end; cues fade in and out so cuts between lines never pop.

export interface Captions {
  draw(time: number, duration: number): void;
}

export function captions(layer: HTMLElement, cues: readonly Cue[]): Captions {
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:50%;bottom:44px;max-width:980px;transform:translateX(-50%);padding:12px 22px;border-radius:10px;background:${COLOR.flour}e6;box-shadow:0 1px 0 ${COLOR.line};font:500 24px/1.35 Text;color:${COLOR.ink};text-align:center`;
  layer.append(box);
  return {
    draw(time, duration) {
      const index = cues.findLastIndex(cue => cue.at <= time);
      const cue = cues[index];
      if (!cue) {
        box.style.opacity = '0';
        return;
      }
      const end = cues[index + 1]?.at ?? duration - 0.6;
      if (box.textContent !== cue.text) box.textContent = cue.text;
      box.style.opacity = String(
        ease.outCubic(progress(time, cue.at, cue.at + 0.35)) * (1 - progress(time, end - 0.3, end)),
      );
    },
  };
}
