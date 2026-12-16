import type { ActiveScene } from '@frame/motion';
import { ease, progress } from '@frame/motion';
import { appear } from '../chart.ts';
import { PLACE, YEARS } from '../data.ts';
import { COLOR } from '../style.ts';

let kicker: HTMLElement;
let headline: HTMLElement;
let rule: HTMLElement;
let note: HTMLElement;

export function build(layer: HTMLElement): void {
  layer.innerHTML = `
    <div class="kicker" style="top:380px">${YEARS[0]}–${YEARS.at(-1)}</div>
    <div class="headline" style="top:430px;font-size:112px">A decade of water<br>in ${PLACE}</div>
    <div style="position:absolute;left:160px;top:720px;height:6px;width:420px;background:${COLOR.water};transform-origin:0 50%"></div>
    <div class="note">${PLACE} is fictional, and so is every number in this film.</div>`;
  [kicker, headline, rule, note] = [...layer.children] as [
    HTMLElement,
    HTMLElement,
    HTMLElement,
    HTMLElement,
  ];
}

export function draw(s: ActiveScene): void {
  appear(kicker, ease.outCubic(progress(s.time, 0.2, 0.8)));
  appear(headline, ease.outCubic(progress(s.time, 0.4, 1.2)), 30);
  rule.style.transform = `scaleX(${ease.inOutCubic(progress(s.time, 0.9, 1.8))})`;
  appear(note, progress(s.time, 1.6, 2.2), 0);
}
