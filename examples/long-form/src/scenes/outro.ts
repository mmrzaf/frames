import type { ActiveScene } from '@frame/motion';
import { ease, lerp, progress } from '@frame/motion';
import { loafPath, scorePath } from '../components/loaf.ts';
import { attrs, svg } from '../components/svg.ts';
import { type Wisps, wisps } from '../components/wisps.ts';
import { OUTRO } from '../data/copy.ts';
import { COLOR } from '../style.ts';

let group: SVGGElement;
let steam: Wisps;
let headline: HTMLElement;
let credit: HTMLElement;

export function build(layer: HTMLElement): void {
  const root = svg('svg', { width: 1280, height: 720 }, layer);
  group = svg('g', {}, root);
  svg(
    'path',
    { d: loafPath(640, 300, 220, 104), fill: COLOR.crust, stroke: COLOR.crustDark, 'stroke-width': 3 },
    group,
  );
  svg(
    'path',
    {
      d: scorePath(640, 300, 220, 104),
      fill: 'none',
      stroke: COLOR.dough,
      'stroke-width': 5,
      'stroke-linecap': 'round',
    },
    group,
  );
  steam = wisps(group, {
    columns: [605, 640, 675],
    base: 182,
    rise: 50,
    length: 46,
    period: 3.2,
    color: COLOR.muted,
    width: 2.5,
    opacity: 0.5,
    seed: 41,
  });
  layer.insertAdjacentHTML(
    'beforeend',
    `<div class="display" style="position:absolute;left:0;right:0;top:350px;text-align:center;font-size:56px">${OUTRO.headline}</div>
     <div class="lede" style="position:absolute;left:0;right:0;top:440px;text-align:center;font-size:20px">${OUTRO.credit}</div>`,
  );
  [headline, credit] = [...layer.querySelectorAll<HTMLElement>('div')] as [HTMLElement, HTMLElement];
}

export function draw(s: ActiveScene): void {
  const drift = lerp(1, 1.04, ease.inOutSine(s.progress));
  attrs(group, { transform: `translate(640 260) scale(${drift}) translate(-640 -260)` });
  steam.draw(s.time, progress(s.time, 0.4, 1.6));
  headline.style.opacity = String(ease.outCubic(progress(s.time, 0.8, 1.8)));
  headline.style.transform = `scale(${drift})`;
  credit.style.opacity = String(ease.outCubic(progress(s.time, 1.8, 2.8)));
}
