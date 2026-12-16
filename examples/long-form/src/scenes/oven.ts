import type { ActiveScene } from '@frame/motion';
import { clamp, ease, lerp, progress } from '@frame/motion';
import { captions } from '../components/captions.ts';
import { chapterCard } from '../components/chapter.ts';
import { loafPath, scorePath } from '../components/loaf.ts';
import { attrs, svg } from '../components/svg.ts';
import { type Wisps, wisps } from '../components/wisps.ts';
import { BAKE, heating } from '../data/bread.ts';
import { CAPTIONS, CHAPTERS } from '../data/copy.ts';
import { COLOR } from '../style.ts';

const OVEN = { x: 90, y: 130, width: 560, height: 370 };
const CHART = { x: 770, y: 170, width: 330, height: 330 };
const MAX_C = 200;
/** Scene seconds that stand for the 35 minutes in the oven. */
const CLOCK = { from: 3, to: 28 };

let card: ReturnType<typeof chapterCard>;
let lines: ReturnType<typeof captions>;
let loaf: SVGPathElement;
let marks: SVGPathElement;
let glow: SVGRectElement[];
let curves: { path: SVGPathElement; dot: SVGCircleElement; spec: typeof BAKE.core | typeof BAKE.surface }[];
let thresholds: { line: SVGLineElement; label: SVGTextElement; at: number }[];
let timer: SVGTextElement;
let stage: SVGGElement;
let shimmer: Wisps;

const chartX = (minute: number) => CHART.x + (minute / BAKE.minutes) * CHART.width;
const chartY = (c: number) => CHART.y + CHART.height - (c / MAX_C) * CHART.height;

export function build(layer: HTMLElement): void {
  stage = svg('g', {}, svg('svg', { width: 1280, height: 720 }, layer));
  const root = stage;
  svg('rect', { ...OVEN, rx: 22, fill: '#3b2d24' }, root);
  svg(
    'rect',
    {
      x: OVEN.x + 24,
      y: OVEN.y + 24,
      width: OVEN.width - 48,
      height: OVEN.height - 48,
      rx: 10,
      fill: '#241a14',
    },
    root,
  );
  glow = [OVEN.y + 44, OVEN.y + OVEN.height - 50].map(y =>
    svg('rect', { x: OVEN.x + 60, y, width: OVEN.width - 120, height: 6, rx: 3, fill: COLOR.heat }, root),
  );
  svg(
    'rect',
    {
      x: OVEN.x + 90,
      y: OVEN.y + OVEN.height - 100,
      width: OVEN.width - 180,
      height: 8,
      rx: 2,
      fill: '#7a6a5c',
    },
    root,
  );
  shimmer = wisps(root, {
    columns: [OVEN.x + 130, OVEN.x + 230, OVEN.x + 330, OVEN.x + 430],
    base: OVEN.y + OVEN.height - 60,
    rise: 200,
    length: 90,
    period: 2.6,
    color: COLOR.heat,
    width: 2,
    opacity: 0.35,
    seed: 81,
  });
  loaf = svg('path', { 'stroke-width': 3 }, root);
  marks = svg('path', { fill: 'none', 'stroke-width': 6, 'stroke-linecap': 'round' }, root);
  timer = svg(
    'text',
    {
      x: OVEN.x + OVEN.width / 2,
      y: OVEN.y + OVEN.height + 44,
      'text-anchor': 'middle',
      'font-size': 22,
      'font-weight': 600,
      fill: COLOR.ink,
    },
    root,
  );

  const chart = svg('g', { 'font-size': 15, fill: COLOR.muted }, root);
  svg(
    'text',
    { x: CHART.x, y: CHART.y - 24, 'font-size': 18, 'font-weight': 600, fill: COLOR.ink },
    chart,
  ).textContent = 'Temperature, °C';
  for (const c of [0, 100, 200])
    svg('text', { x: CHART.x - 12, y: chartY(c) + 5, 'text-anchor': 'end' }, chart).textContent = String(c);
  for (const m of [0, 10, 20, 30])
    svg(
      'text',
      { x: chartX(m), y: CHART.y + CHART.height + 26, 'text-anchor': 'middle' },
      chart,
    ).textContent = `${m} min`;
  svg(
    'line',
    {
      x1: CHART.x,
      x2: CHART.x + CHART.width,
      y1: chartY(0),
      y2: chartY(0),
      stroke: COLOR.line,
      'stroke-width': 2,
    },
    chart,
  );
  thresholds = BAKE.thresholds.map(t => {
    const line = svg(
      'line',
      {
        x1: CHART.x,
        x2: CHART.x + CHART.width,
        y1: chartY(t.at),
        y2: chartY(t.at),
        stroke: COLOR.muted,
        'stroke-dasharray': '4 6',
      },
      chart,
    );
    const label = svg('text', { x: CHART.x + CHART.width + 10, y: chartY(t.at) + 5 }, chart);
    label.textContent = `${t.at}° ${t.label}`;
    return { line, label, at: t.at };
  });
  curves = [
    { spec: BAKE.surface, color: COLOR.crust, name: 'SURFACE' },
    { spec: BAKE.core, color: COLOR.accent, name: 'INSIDE' },
  ].map(({ spec, color, name }, i) => {
    const key = svg(
      'text',
      {
        x: CHART.x + i * 120,
        y: CHART.y + CHART.height + 58,
        fill: color,
        'font-family': 'Mono',
        'font-size': 15,
      },
      root,
    );
    key.textContent = `━ ${name}`;
    return {
      spec,
      path: svg('path', { fill: 'none', stroke: color, 'stroke-width': 4, 'stroke-linecap': 'round' }, root),
      dot: svg('circle', { r: 6, fill: color }, root),
    };
  });
  card = chapterCard(layer, CHAPTERS.oven.number, CHAPTERS.oven.title);
  lines = captions(layer, CAPTIONS.oven);
}

export function draw(s: ActiveScene): void {
  card.draw(s.time);
  lines.draw(s.time, s.duration);
  stage.setAttribute('opacity', String(ease.outCubic(progress(s.time, 2, 3))));
  const minute = clamp(progress(s.time, CLOCK.from, CLOCK.to)) * BAKE.minutes;
  const core = heating(BAKE.core.from, BAKE.core.to, minute, BAKE.core.rate);
  const surface = heating(BAKE.surface.from, BAKE.surface.to, minute, BAKE.surface.rate);

  // Oven spring until the yeast stops; browning once the surface is hot enough.
  const spring = ease.outCubic(clamp((core - 25) / (60 - 25)));
  const brown = clamp((surface - 120) / (BAKE.surface.to - 120));
  const height = lerp(105, 150, spring);
  const shape = loafPath(OVEN.x + OVEN.width / 2, OVEN.y + OVEN.height - 100, 300, height);
  attrs(loaf, {
    d: shape,
    fill: brown > 0 ? mixColor(COLOR.dough, COLOR.crust, brown) : COLOR.dough,
    stroke: mixColor(COLOR.doughDark, COLOR.crustDark, brown),
  });
  attrs(marks, {
    d: scorePath(OVEN.x + OVEN.width / 2, OVEN.y + OVEN.height - 100, 300, height),
    stroke: mixColor(COLOR.doughDark, COLOR.dough, brown),
    opacity: lerp(0.5, 1, brown),
  });
  shimmer.draw(s.time, 1);
  for (const g of glow) attrs(g, { opacity: 0.55 + 0.45 * Math.abs(Math.sin(s.time * 1.3)) });
  timer.textContent = `${Math.floor(minute)} min in the oven`;

  const shown = progress(s.time, CLOCK.from - 0.5, CLOCK.from);
  for (const c of curves) {
    let d = '';
    for (let m = 0; m <= minute + 1e-9; m += BAKE.minutes / 120)
      d += `${d ? 'L' : 'M'}${chartX(m).toFixed(1)} ${chartY(heating(c.spec.from, c.spec.to, m, c.spec.rate)).toFixed(1)}`;
    attrs(c.path, { d: d || `M${chartX(0)} ${chartY(c.spec.from)}`, opacity: shown });
    attrs(c.dot, {
      cx: chartX(minute),
      cy: chartY(heating(c.spec.from, c.spec.to, minute, c.spec.rate)),
      opacity: shown,
    });
  }
  // A threshold lights up when the curve that matters crosses it.
  for (const t of thresholds) {
    const reached = (t.at === 140 ? surface : core) >= t.at;
    attrs(t.line, { stroke: reached ? COLOR.ink : COLOR.line });
    attrs(t.label, {
      fill: reached ? COLOR.ink : COLOR.muted,
      'font-weight': reached ? 600 : 400,
      opacity: shown,
    });
  }
}

function mixColor(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const rgb = [0, 1, 2].map(i => Math.round(lerp(channel(a, i), channel(b, i), clamp(t))));
  return `rgb(${rgb.join(' ')})`;
}
