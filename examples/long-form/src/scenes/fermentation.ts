import type { ActiveScene } from '@frame/motion';
import { clamp, ease, noise, progress, random } from '@frame/motion';
import { captions } from '../components/captions.ts';
import { chapterCard } from '../components/chapter.ts';
import { type Net, net } from '../components/net.ts';
import { attrs, svg } from '../components/svg.ts';
import { PROOF } from '../data/bread.ts';
import { CAPTIONS, CHAPTERS } from '../data/copy.ts';
import { COLOR } from '../style.ts';

const PANEL = { x: 120, y: 165, width: 500, height: 310 };
const CHART = { x: 790, y: 190, width: 390, height: 300 };
const YEAST = 12;
const SUGAR = 70;
/** Scene seconds that stand for the two hours of proofing. */
const CLOCK = { from: 8, to: 26 };

let card: ReturnType<typeof chapterCard>;
let lines: ReturnType<typeof captions>;
let mesh: Net;
let panel: SVGGElement;
let chart: SVGGElement;
let bubbles: { shape: SVGCircleElement; x: number; y: number; born: number; size: number }[];
let yeast: SVGEllipseElement[];
let sugar: SVGRectElement[];
let curve: SVGPathElement;
let marker: SVGCircleElement;
let readout: SVGTextElement;

/** Dough volume after `hours` of proofing: fast at first, slowing toward double. */
const volume = (hours: number) =>
  1 + (PROOF.rise - 1) * ((1 - Math.exp(-1.2 * hours)) / (1 - Math.exp(-1.2 * PROOF.hours)));
const chartX = (hours: number) => CHART.x + (hours / PROOF.hours) * CHART.width;
const chartY = (v: number) => CHART.y + CHART.height - ((v - 1) / (PROOF.rise - 1)) * CHART.height * 0.85;

export function build(layer: HTMLElement): void {
  const root = svg('svg', { width: 1280, height: 720 }, layer);
  panel = svg('g', {}, root);
  // The dough: the net, bubbles, sugar and yeast are all clipped to its rounded outline.
  const dough = {
    x: PANEL.x - 30,
    y: PANEL.y - 30,
    width: PANEL.width + 60,
    height: PANEL.height + 60,
    rx: 28,
  };
  svg('rect', { ...dough, id: 'dough-outline', fill: COLOR.dough }, panel);
  svg('use', { href: '#dough-outline' }, svg('clipPath', { id: 'dough-clip' }, panel));
  const inside = svg('g', { 'clip-path': 'url(#dough-clip)' }, panel);
  mesh = net(inside, PANEL, 11, 8, 33);
  const bubbleGroup = svg('g', { fill: COLOR.gas, stroke: COLOR.doughDark, 'stroke-width': 2 }, inside);
  bubbles = mesh.cells.map((cell, i) => ({
    ...cell,
    shape: svg('circle', { cx: cell.x, cy: cell.y, r: 0 }, bubbleGroup),
    born: 9.5 + random(51, i) * 13,
    size: 7 + 15 * random(52, i) ** 2,
  }));
  sugar = Array.from({ length: SUGAR }, (_, i) =>
    svg(
      'rect',
      {
        x: PANEL.x + random(61, i) * PANEL.width,
        y: PANEL.y + random(62, i) * PANEL.height,
        width: 5,
        height: 5,
        fill: COLOR.flour,
      },
      inside,
    ),
  );
  yeast = Array.from({ length: YEAST }, () =>
    svg('ellipse', { rx: 9, ry: 7, fill: COLOR.yeast, stroke: '#56662a', 'stroke-width': 1.5 }, inside),
  );

  chart = svg('g', { 'font-size': 15, fill: COLOR.muted }, root);
  svg(
    'line',
    {
      x1: CHART.x,
      x2: CHART.x + CHART.width,
      y1: CHART.y + CHART.height,
      y2: CHART.y + CHART.height,
      stroke: COLOR.line,
      'stroke-width': 2,
    },
    chart,
  );
  for (const v of [1, 1.5, 2]) {
    svg(
      'line',
      {
        x1: CHART.x,
        x2: CHART.x + CHART.width,
        y1: chartY(v),
        y2: chartY(v),
        stroke: COLOR.line,
        'stroke-dasharray': '4 6',
      },
      chart,
    );
    svg('text', { x: CHART.x - 12, y: chartY(v) + 5, 'text-anchor': 'end' }, chart).textContent = `${v}×`;
  }
  for (const h of [0, 1, 2])
    svg(
      'text',
      { x: chartX(h), y: CHART.y + CHART.height + 26, 'text-anchor': 'middle' },
      chart,
    ).textContent = `${h} h`;
  svg(
    'text',
    { x: CHART.x, y: CHART.y - 26, 'font-size': 18, 'font-weight': 600, fill: COLOR.ink },
    chart,
  ).textContent = 'Dough volume';
  curve = svg(
    'path',
    { fill: 'none', stroke: COLOR.accent, 'stroke-width': 4, 'stroke-linecap': 'round' },
    root,
  );
  marker = svg('circle', { r: 7, fill: COLOR.accent }, root);
  readout = svg('text', { 'font-size': 20, 'font-weight': 600, fill: COLOR.ink }, root);
  card = chapterCard(layer, CHAPTERS.fermentation.number, CHAPTERS.fermentation.title);
  lines = captions(layer, CAPTIONS.fermentation);
}

export function draw(s: ActiveScene): void {
  card.draw(s.time);
  lines.draw(s.time, s.duration);
  const hours = clamp(progress(s.time, CLOCK.from, CLOCK.to)) * PROOF.hours;
  const v = volume(hours);

  // The dough panel grows with the volume (by area), and the gas pushes the net outward.
  const scale = 0.78 * Math.sqrt(v);
  const cx = PANEL.x + PANEL.width / 2;
  const cy = PANEL.y + PANEL.height / 2;
  // The illustration and its chart arrive once the chapter card has moved out of the way.
  attrs(chart, { opacity: progress(s.time, 2.2, 3) });
  attrs(panel, {
    transform: `translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})`,
    opacity: progress(s.time, 2.2, 3),
  });
  mesh.draw({ knead: 1, stretch: 1, swell: 18 * (v - 1), time: s.time });
  for (const b of bubbles)
    attrs(b.shape, { r: b.size * ease.outCubic(progress(s.time, b.born, b.born + 5)) });
  // Sugar is eaten a grain at a time.
  for (const [i, dot] of sugar.entries()) {
    const eaten = 4 + random(63, i) * 16;
    attrs(dot, { opacity: 1 - progress(s.time, eaten, eaten + 1) });
  }
  yeast.forEach((cell, i) => {
    const x = cx + (PANEL.width / 2.4) * noise(71, i * 1.7, s.time * 0.25);
    const y = cy + (PANEL.height / 2.4) * noise(72, i * 1.7, s.time * 0.25);
    attrs(cell, { cx: x, cy: y, transform: `rotate(${noise(73, i, s.time * 0.5) * 50} ${x} ${y})` });
  });

  // The chart draws the curve up to the current hour.
  let d = '';
  for (let h = 0; h <= hours + 1e-9; h += PROOF.hours / 80)
    d += `${d ? 'L' : 'M'}${chartX(h).toFixed(1)} ${chartY(volume(h)).toFixed(1)}`;
  const shown = progress(s.time, CLOCK.from - 0.4, CLOCK.from);
  attrs(curve, { d: d || `M${chartX(0)} ${chartY(1)}`, opacity: shown });
  attrs(marker, { cx: chartX(hours), cy: chartY(v), opacity: shown });
  attrs(readout, {
    x: chartX(hours) + (hours > 1.6 ? -12 : 14),
    y: chartY(v) - 16,
    'text-anchor': hours > 1.6 ? 'end' : 'start',
    opacity: shown,
  });
  readout.textContent = `${v.toFixed(2)}× · ${Math.floor(hours)} h ${String(Math.floor((hours % 1) * 60)).padStart(2, '0')} min`;
}
