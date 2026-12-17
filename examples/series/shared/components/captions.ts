import { clamp, ease } from '@frame/motion';
import type { Cue } from './scene.ts';

/** Captions from a cue list in scene-local seconds: each line fades up and holds until the next. */
export function captions(layer: HTMLElement, cues: readonly Cue[]): (time: number) => void {
  const line = document.createElement('div');
  line.className = 'caption';
  layer.append(line);
  return time => {
    const index = cues.findLastIndex(cue => time >= cue.at);
    const cue = cues[index];
    line.textContent = cue?.text ?? '';
    if (!cue) return;
    const t = ease.outCubic(clamp((time - cue.at) / 0.45));
    line.style.opacity = String(t);
    line.style.transform = `translateY(${(1 - t) * 14}px)`;
  };
}
