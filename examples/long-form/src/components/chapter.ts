import { ease, lerp, progress } from '@frame/motion';
import { COLOR } from '../style.ts';

// A chapter opens with its number and title large in the middle, then the same element shrinks
// into the top-left corner and stays there as the chapter's label.

export interface ChapterCard {
  draw(time: number): void;
}

export function chapterCard(layer: HTMLElement, number: number, title: string): ChapterCard {
  const card = document.createElement('div');
  card.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;transform-origin:0 0;font:700 84px/1 Display;letter-spacing:-0.02em;color:${COLOR.ink}`;
  card.innerHTML = `<span style="color:${COLOR.accent};margin-right:0.35em">${String(number).padStart(2, '0')}</span>${title}`;
  layer.append(card);
  let width = 0;
  return {
    draw(time) {
      width ||= card.offsetWidth;
      const settle = ease.inOutCubic(progress(time, 1.7, 2.6));
      // Before it settles the title grows slowly, so the opening card never sits still.
      const scale = lerp(1 + 0.04 * progress(time, 0, 1.7), 0.34, settle);
      const x = lerp((1280 - width) / 2, 64, settle);
      const y = lerp(300, 44, settle);
      card.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      card.style.opacity = String(ease.outCubic(progress(time, 0, 0.6)));
    },
  };
}
