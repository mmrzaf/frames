import type { ActiveScene } from '@frame/motion';
import { ease, progress, stagger } from '@frame/motion';
import { appear, scale, svg } from '../chart.ts';
import { RESERVOIR, RESERVOIR_TARGET, YEARS } from '../data.ts';
import { COLOR } from '../style.ts';

const LEFT = 220;
const RIGHT = 1720;
const TOP = 330;
const BOTTOM = 880;
const SLOT = (RIGHT - LEFT) / YEARS.length;
const BAR = SLOT * 0.62;
const y = scale(0, 100, BOTTOM, TOP);

let header: HTMLElement[];
let axis: SVGGElement;
let bars: SVGRectElement[];
let values: SVGTextElement[];
let target: SVGGElement;
let bracket: SVGGElement;

export function build(layer: HTMLElement): void {
  layer.innerHTML = `
    <div class="kicker">Reservoir</div>
    <div class="headline">The reservoir followed, four years below its safe level.</div>
    <svg width="1920" height="1080"></svg>
    <div class="note">Reservoir level at year end, percent of capacity. Orange: below the ${RESERVOIR_TARGET}% safe level.</div>`;
  const root = layer.querySelector('svg')!;
  header = [...layer.querySelectorAll<HTMLElement>('.kicker, .headline, .note')];
  axis = svg(root, 'g');
  for (const v of [0, 25, 50, 75, 100]) {
    svg(axis, 'line', {
      x1: LEFT - 20,
      x2: RIGHT + 20,
      y1: y(v),
      y2: y(v),
      stroke: COLOR.grid,
      'stroke-width': 2,
    });
    svg(
      axis,
      'text',
      { x: LEFT - 40, y: y(v) + 8, 'text-anchor': 'end', 'font-size': 24, fill: COLOR.muted },
      `${v}%`,
    );
  }
  // The target line goes under the bars and labels; labels get a paper halo to stay legible.
  target = svg(root, 'g');
  bars = [];
  values = [];
  for (const [i, level] of RESERVOIR.entries()) {
    const cx = LEFT + SLOT * (i + 0.5);
    const fill = level < RESERVOIR_TARGET ? COLOR.warn : COLOR.water;
    bars.push(svg(root, 'rect', { x: cx - BAR / 2, width: BAR, y: BOTTOM, height: 0, rx: 6, fill }));
    values.push(
      svg(
        root,
        'text',
        {
          x: cx,
          y: y(level) - 18,
          'text-anchor': 'middle',
          'font-size': 28,
          'font-weight': 600,
          fill,
          stroke: COLOR.paper,
          'stroke-width': 10,
          'paint-order': 'stroke',
        },
        `${level}`,
      ),
    );
    svg(
      axis,
      'text',
      { x: cx, y: BOTTOM + 56, 'text-anchor': 'middle', 'font-size': 24, fill: COLOR.muted },
      String(YEARS[i]),
    );
  }
  svg(target, 'line', {
    x1: LEFT - 20,
    x2: RIGHT + 20,
    y1: y(RESERVOIR_TARGET),
    y2: y(RESERVOIR_TARGET),
    stroke: COLOR.ink,
    'stroke-width': 3,
    'stroke-dasharray': '10 10',
  });
  svg(
    target,
    'text',
    { x: LEFT - 40, y: y(RESERVOIR_TARGET) + 8, 'text-anchor': 'end', 'font-size': 24, 'font-weight': 600 },
    'Safe',
  );

  // A bracket over the run of years below the safe level.
  const below = RESERVOIR.flatMap((v, i) => (v < RESERVOIR_TARGET ? [i] : []));
  const x0 = LEFT + SLOT * below[0]! + 10;
  const x1 = LEFT + SLOT * (below.at(-1)! + 1) - 10;
  const top = y(RESERVOIR_TARGET) - 70;
  bracket = svg(root, 'g');
  svg(bracket, 'path', {
    d: `M${x0},${top + 16} V${top} H${x1} V${top + 16}`,
    fill: 'none',
    stroke: COLOR.warn,
    'stroke-width': 3,
  });
  svg(
    bracket,
    'text',
    {
      x: (x0 + x1) / 2,
      y: top - 16,
      'text-anchor': 'middle',
      'font-size': 28,
      'font-weight': 600,
      fill: COLOR.warn,
    },
    `${below.length} years below safe`,
  );
}

export function draw(s: ActiveScene): void {
  for (const [i, el] of header.entries())
    appear(el, ease.outCubic(progress(s.time, 0.1 + i * 0.25, 0.8 + i * 0.25)));
  axis.style.opacity = String(progress(s.time, 0.3, 1));
  for (const [i, bar] of bars.entries()) {
    const grow = stagger(s.time, i, 1, 0.9, 0.18, ease.outCubic);
    const height = (BOTTOM - y(RESERVOIR[i]!)) * grow;
    bar.setAttribute('y', String(BOTTOM - height));
    bar.setAttribute('height', String(height));
    values[i]!.style.opacity = String(progress(grow, 0.8, 1));
  }
  target.style.opacity = String(progress(s.time, 4, 4.8));
  appear(bracket, ease.outCubic(progress(s.time, 5.4, 6.2)));
}
