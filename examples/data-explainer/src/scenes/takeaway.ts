import type { ActiveScene } from '@frame/motion';
import { ease, progress } from '@frame/motion';
import { appear } from '../chart.ts';
import { RESERVOIR, YEARS } from '../data.ts';
import { COLOR } from '../style.ts';

const LOW = RESERVOIR.indexOf(Math.min(...RESERVOIR));
const GAIN = RESERVOIR.at(-1)! - RESERVOIR[LOW]!;

let number: HTMLElement;
let lines: HTMLElement[];

export function build(layer: HTMLElement): void {
  layer.style.background = COLOR.ink;
  layer.style.color = COLOR.paper;
  layer.innerHTML = `
    <div style="position:absolute;left:160px;top:250px;font:700 300px/1 Display;color:${COLOR.waterSoft};font-variant-numeric:tabular-nums">+0</div>
    <div class="line" style="position:absolute;left:170px;top:600px;font:600 48px Text">points of storage regained since ${YEARS[LOW]}</div>
    <div class="line" style="position:absolute;left:170px;top:680px;width:1300px;font:400 34px/1.4 Text;color:#c9ced4">
      Rain did most of the work. Keeping it will take fewer leaks and a plan for the next dry year.</div>`;
  number = layer.firstElementChild as HTMLElement;
  lines = [...layer.querySelectorAll<HTMLElement>('.line')];
}

export function draw(s: ActiveScene): void {
  const count = ease.outCubic(progress(s.time, 0.3, 2.3));
  number.textContent = `+${Math.round(GAIN * count)}`;
  appear(number, ease.outCubic(progress(s.time, 0.2, 0.8)), 30);
  for (const [i, line] of lines.entries())
    appear(line, ease.outCubic(progress(s.time, 1.4 + i * 0.6, 2.2 + i * 0.6)));
}
