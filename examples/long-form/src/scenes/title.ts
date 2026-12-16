import type { ActiveScene } from '@frame/motion';
import { ease, lerp, progress } from '@frame/motion';
import { loafPath, scorePath } from '../components/loaf.ts';
import { attrs, svg } from '../components/svg.ts';
import { type Wisps, wisps } from '../components/wisps.ts';
import { TITLE } from '../data/copy.ts';
import { COLOR } from '../style.ts';

let loaf: SVGPathElement;
let marks: SVGPathElement;
let steam: Wisps;
let headline: HTMLElement;
let lede: HTMLElement;

export function build(layer: HTMLElement): void {
  const root = svg('svg', { width: 1280, height: 720 }, layer);
  svg('ellipse', { cx: 640, cy: 352, rx: 230, ry: 14, fill: COLOR.line }, root);
  loaf = svg('path', { fill: COLOR.crust, stroke: COLOR.crustDark, 'stroke-width': 3 }, root);
  marks = svg(
    'path',
    { fill: 'none', stroke: COLOR.dough, 'stroke-width': 7, 'stroke-linecap': 'round' },
    root,
  );
  steam = wisps(root, {
    columns: [570, 640, 710],
    base: 140,
    rise: 70,
    length: 60,
    period: 3.2,
    color: COLOR.muted,
    width: 3,
    opacity: 0.55,
    seed: 3,
  });
  layer.insertAdjacentHTML(
    'beforeend',
    `<div class="display" style="position:absolute;left:0;right:0;top:400px;text-align:center;font-size:80px">${TITLE.headline}</div>
     <div class="lede" style="position:absolute;left:0;right:0;top:500px;text-align:center">${TITLE.lede}</div>`,
  );
  [headline, lede] = [...layer.querySelectorAll<HTMLElement>('div')] as [HTMLElement, HTMLElement];
}

export function draw(s: ActiveScene): void {
  const rise = ease.outCubic(progress(s.time, 0, 2.4));
  const height = lerp(120, 190, rise);
  attrs(loaf, { d: loafPath(640, 350, 400, height) });
  attrs(marks, { d: scorePath(640, 350, 400, height) });
  steam.draw(s.time, progress(s.time, 1.2, 2.6));
  headline.style.opacity = String(ease.outCubic(progress(s.time, 0.8, 1.8)));
  headline.style.transform = `translateY(${lerp(16, 0, ease.outCubic(progress(s.time, 0.8, 1.8)))}px)`;
  lede.style.opacity = String(ease.outCubic(progress(s.time, 1.6, 2.6)));
}
