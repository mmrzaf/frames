import type { ActiveScene } from '@frame/motion';
import { ease, progress } from '@frame/motion';
import { captions } from '../components/captions.ts';
import { chapterCard } from '../components/chapter.ts';
import { type Net, net } from '../components/net.ts';
import { svg } from '../components/svg.ts';
import { CAPTIONS, CHAPTERS } from '../data/copy.ts';
import { COLOR } from '../style.ts';

let card: ReturnType<typeof chapterCard>;
let lines: ReturnType<typeof captions>;
let mesh: Net;
let stage: SVGGElement;
let legend: HTMLElement;

export function build(layer: HTMLElement): void {
  const root = svg('svg', { width: 1280, height: 720 }, layer);
  stage = svg('g', {}, root);
  mesh = net(stage, { x: 300, y: 170, width: 680, height: 380 }, 14, 9, 21);
  layer.insertAdjacentHTML(
    'beforeend',
    `<div class="mono" style="position:absolute;right:64px;top:52px;display:flex;gap:22px;align-items:center">
       <span><svg width="14" height="14" style="position:static;vertical-align:-1px;margin-right:6px"><circle cx="7" cy="7" r="6" fill="${COLOR.crust}"/></svg> GLUTENIN</span>
       <span><svg width="14" height="14" style="position:static;vertical-align:-1px;margin-right:6px"><circle cx="7" cy="7" r="4.5" fill="${COLOR.doughDark}"/></svg> GLIADIN</span>
     </div>`,
  );
  legend = layer.lastElementChild as HTMLElement;
  card = chapterCard(layer, CHAPTERS.gluten.number, CHAPTERS.gluten.title);
  lines = captions(layer, CAPTIONS.gluten);
}

export function draw(s: ActiveScene): void {
  card.draw(s.time);
  lines.draw(s.time, s.duration);
  const knead = ease.inOutSine(progress(s.time, 8.5, 16.5));
  // Stretch and fold while kneading: a slow horizontal pull that fades as the net forms.
  const working = progress(s.time, 8.5, 9.5) * (1 - progress(s.time, 15.5, 16.5));
  const stretch = 1 + 0.1 * working * Math.sin(((s.time - 8.5) / 1.8) * Math.PI * 2);
  // Then show what the net is for: it stretches without tearing.
  const swell =
    34 * ease.inOutSine(progress(s.time, 17, 20.5)) * (1 - 0.4 * ease.inOutSine(progress(s.time, 21, 23.5)));
  mesh.draw({ knead, stretch, swell, time: s.time });
  legend.style.opacity = String(progress(s.time, 2.6, 3.2));
  stage.setAttribute('opacity', String(ease.outCubic(progress(s.time, 2, 3))));
}
