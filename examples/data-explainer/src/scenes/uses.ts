import type { ActiveScene } from '@frame/motion';
import { ease, lerp, progress, stagger } from '@frame/motion';
import { appear } from '../chart.ts';
import { USES } from '../data.ts';
import { COLOR } from '../style.ts';

// One bar split by share; then everything but the last share steps back.
const LEFT = 160;
const WIDTH = 1600;

let header: HTMLElement[];
let segments: HTMLElement[];
let captions: HTMLElement[];
let focus: HTMLElement;

export function build(layer: HTMLElement): void {
  let offset = 0;
  const parts = USES.map((use, i) => {
    const left = LEFT + (offset / 100) * WIDTH;
    const width = (use.share / 100) * WIDTH;
    offset += use.share;
    return `
      <div class="segment" style="position:absolute;top:470px;height:150px;left:${left}px;width:${width - 6}px;background:${COLOR.uses[i]};transform-origin:0 50%"></div>
      <div class="caption" style="position:absolute;top:650px;left:${left}px;width:${Math.max(width, 260)}px">
        <div style="font:700 64px Display;color:${COLOR.uses[i]}">${use.share}%</div>
        <div style="font:500 28px Text;margin-top:6px">${use.name}</div>
      </div>`;
  });
  layer.innerHTML = `
    <div class="kicker">Where it goes</div>
    <div class="headline">Farms use half the water. A twelfth never arrives.</div>
    ${parts.join('')}
    <div class="focus" style="position:absolute;left:${LEFT}px;top:850px;width:1100px;font:500 34px/1.35 Text">
      Fixing leaks is the cheapest water there is: the ${USES.at(-1)!.share}% lost in pipes is as much as a third of all homes use.
    </div>
    <div class="note">Share of a typical year's water, percent</div>`;
  header = [...layer.querySelectorAll<HTMLElement>('.kicker, .headline, .note')];
  segments = [...layer.querySelectorAll<HTMLElement>('.segment')];
  captions = [...layer.querySelectorAll<HTMLElement>('.caption')];
  focus = layer.querySelector('.focus')!;
}

export function draw(s: ActiveScene): void {
  for (const [i, el] of header.entries())
    appear(el, ease.outCubic(progress(s.time, 0.1 + i * 0.25, 0.8 + i * 0.25)));
  const dim = ease.inOutCubic(progress(s.time, 5.5, 6.3));
  for (const [i, segment] of segments.entries()) {
    const grow = stagger(s.time, i, 1, 0.8, 0.5, ease.outCubic);
    segment.style.transform = `scaleX(${grow})`;
    const last = i === segments.length - 1;
    const opacity = last ? 1 : lerp(1, 0.25, dim);
    segment.style.opacity = String(opacity);
    appear(captions[i]!, progress(grow, 0.6, 1) * opacity);
  }
  appear(focus, ease.outCubic(progress(s.time, 6.2, 7)));
}
