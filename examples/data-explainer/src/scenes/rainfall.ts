import type { ActiveScene } from '@frame/motion';
import { ease, progress, stagger } from '@frame/motion';
import { appear, drawPath, scale, smoothPath, svg } from '../chart.ts';
import { RAINFALL, RAINFALL_AVERAGE, YEARS } from '../data.ts';
import { COLOR } from '../style.ts';

// Frame of the plot area.
const LEFT = 220;
const RIGHT = 1720;
const TOP = 330;
const BOTTOM = 880;

const x = scale(0, YEARS.length - 1, LEFT, RIGHT);
const y = scale(400, 900, BOTTOM, TOP);
const LOW = RAINFALL.indexOf(Math.min(...RAINFALL));

let header: HTMLElement[];
let gridLines: SVGGElement;
let line: SVGPathElement;
let area: SVGPathElement;
let dots: SVGCircleElement[];
let labels: SVGTextElement[];
let average: SVGGElement;
let callout: SVGGElement;

export function build(layer: HTMLElement): void {
  layer.innerHTML = `
    <div class="kicker">Rainfall</div>
    <div class="headline">Rain fell by a third in four years, then came back.</div>
    <svg width="1920" height="1080"></svg>
    <div class="note">Annual rainfall, millimetres</div>`;
  const root = layer.querySelector('svg')!;
  header = [...layer.querySelectorAll<HTMLElement>('.kicker, .headline, .note')];

  gridLines = svg(root, 'g');
  for (const v of [400, 500, 600, 700, 800, 900]) {
    svg(gridLines, 'line', {
      x1: LEFT - 20,
      x2: RIGHT + 20,
      y1: y(v),
      y2: y(v),
      stroke: COLOR.grid,
      'stroke-width': 2,
    });
    svg(
      gridLines,
      'text',
      { x: LEFT - 40, y: y(v) + 8, 'text-anchor': 'end', 'font-size': 24, fill: COLOR.muted },
      String(v),
    );
  }
  labels = YEARS.map((year, i) =>
    svg(
      root,
      'text',
      { x: x(i), y: BOTTOM + 56, 'text-anchor': 'middle', 'font-size': 24, fill: COLOR.muted },
      String(year),
    ),
  );

  const points = RAINFALL.map((v, i) => [x(i), y(v)] as const);
  const path = smoothPath(points);
  area = svg(root, 'path', {
    d: `${path} L${RIGHT},${BOTTOM} L${LEFT},${BOTTOM} Z`,
    fill: COLOR.waterSoft,
    opacity: 0.25,
  });
  line = svg(root, 'path', {
    d: path,
    fill: 'none',
    stroke: COLOR.water,
    'stroke-width': 7,
    'stroke-linecap': 'round',
  });
  dots = points.map(([cx, cy]) =>
    svg(root, 'circle', { cx, cy, r: 10, fill: COLOR.paper, stroke: COLOR.water, 'stroke-width': 5 }),
  );

  average = svg(root, 'g');
  svg(average, 'line', {
    x1: LEFT - 20,
    x2: RIGHT + 20,
    y1: y(RAINFALL_AVERAGE),
    y2: y(RAINFALL_AVERAGE),
    stroke: COLOR.ink,
    'stroke-width': 3,
    'stroke-dasharray': '10 10',
  });
  svg(
    average,
    'text',
    { x: RIGHT + 20, y: y(RAINFALL_AVERAGE) - 16, 'text-anchor': 'end', 'font-size': 26, 'font-weight': 600 },
    `Average ${RAINFALL_AVERAGE} mm`,
  );

  callout = svg(root, 'g');
  const [lx, ly] = points[LOW]!;
  svg(callout, 'circle', { cx: lx, cy: ly, r: 22, fill: 'none', stroke: COLOR.warn, 'stroke-width': 4 });
  svg(callout, 'line', {
    x1: lx + 16,
    y1: ly + 16,
    x2: lx + 90,
    y2: ly + 90,
    stroke: COLOR.warn,
    'stroke-width': 3,
  });
  svg(
    callout,
    'text',
    { x: lx + 100, y: ly + 100, 'font-size': 30, 'font-weight': 600, fill: COLOR.warn },
    `${YEARS[LOW]}: ${RAINFALL[LOW]} mm`,
  );
  svg(
    callout,
    'text',
    { x: lx + 100, y: ly + 138, 'font-size': 24, fill: COLOR.ink },
    'the driest year of the decade',
  );
}

export function draw(s: ActiveScene): void {
  for (const [i, el] of header.entries())
    appear(el, ease.outCubic(progress(s.time, 0.1 + i * 0.25, 0.8 + i * 0.25)));
  gridLines.style.opacity = String(progress(s.time, 0.3, 1));
  for (const [i, label] of labels.entries()) label.style.opacity = String(stagger(s.time, i, 0.5, 0.4, 0.05));

  // The line draws over four seconds; each dot pops when the pen passes it.
  const pen = ease.inOutSine(progress(s.time, 1.2, 5.2));
  drawPath(line, pen);
  area.style.opacity = String(0.25 * progress(s.time, 4.6, 5.6));
  for (const [i, dot] of dots.entries()) {
    const reached = ease.outBack(progress(pen * (YEARS.length - 1), i - 0.45, i));
    dot.setAttribute('r', String(10 * reached));
  }
  average.style.opacity = String(progress(s.time, 6, 6.8));
  callout.style.opacity = String(ease.outCubic(progress(s.time, 7.4, 8.2)));
}
