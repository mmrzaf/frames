import type { ActiveScene } from '@frame/motion';
import { ease, lerp, progress, rng } from '@frame/motion';
import { captions } from '../components/captions.ts';
import { chapterCard } from '../components/chapter.ts';
import { attrs, svg } from '../components/svg.ts';
import { CAPTIONS, CHAPTERS } from '../data/copy.ts';
import { COLOR } from '../style.ts';

const SLICE = { x: 640, y: 380, rx: 430, ry: 230 };

let card: ReturnType<typeof chapterCard>;
let lines: ReturnType<typeof captions>;
let slice: SVGGElement;
let holes: SVGEllipseElement[];
let focus: SVGCircleElement;
let biggest: { x: number; y: number; r: number };

/** Holes placed once in setup from a seeded generator: many small, a few large, none touching. */
function placeHoles() {
  const next = rng(17);
  const placed: { x: number; y: number; r: number }[] = [];
  for (let attempt = 0; attempt < 6000 && placed.length < 230; attempt++) {
    const r = 4 + 26 * next() ** 3.2;
    const a = next() * Math.PI * 2;
    const d = Math.sqrt(next()) * 0.86;
    const x = SLICE.x + Math.cos(a) * d * (SLICE.rx - 40);
    const y = SLICE.y + Math.sin(a) * d * (SLICE.ry - 34);
    if (placed.every(p => Math.hypot(p.x - x, p.y - y) > p.r + r + 5)) placed.push({ x, y, r });
  }
  return placed;
}

export function build(layer: HTMLElement): void {
  const root = svg('svg', { width: 1280, height: 720 }, layer);
  slice = svg('g', {}, root);
  svg(
    'ellipse',
    {
      cx: SLICE.x,
      cy: SLICE.y,
      rx: SLICE.rx,
      ry: SLICE.ry,
      fill: COLOR.crust,
      stroke: COLOR.crustDark,
      'stroke-width': 4,
    },
    slice,
  );
  svg(
    'ellipse',
    { cx: SLICE.x, cy: SLICE.y + 4, rx: SLICE.rx - 20, ry: SLICE.ry - 20, fill: COLOR.flour },
    slice,
  );
  const group = svg('g', { fill: COLOR.dough, stroke: COLOR.doughDark }, slice);
  const placed = placeHoles();
  holes = placed.map(h => svg('ellipse', { cx: h.x, cy: h.y, rx: h.r, ry: h.r * 0.82 }, group));
  biggest = placed.reduce((a, b) => (b.r > a.r && Math.abs(b.x - SLICE.x) < 200 ? b : a));
  focus = svg(
    'circle',
    { cx: biggest.x, cy: biggest.y, fill: 'none', stroke: COLOR.accent, 'stroke-width': 4 },
    slice,
  );
  card = chapterCard(layer, CHAPTERS.crumb.number, CHAPTERS.crumb.title);
  lines = captions(layer, CAPTIONS.crumb);
}

export function draw(s: ActiveScene): void {
  card.draw(s.time);
  lines.draw(s.time, s.duration);
  const open = ease.outCubic(progress(s.time, 2, 3.4));
  // A slow push toward the largest bubble while the captions talk about it.
  const push = ease.inOutSine(progress(s.time, 3, s.duration));
  const zoom = lerp(0.92, 1.2, push) * lerp(0.96, 1, open);
  const fx = lerp(SLICE.x, biggest.x, push * 0.6);
  const fy = lerp(SLICE.y, biggest.y, push * 0.6);
  attrs(slice, {
    transform: `translate(640 ${lerp(400, 380, open)}) scale(${zoom}) translate(${-fx} ${-fy})`,
    opacity: open,
  });
  const ring = ease.outBack(progress(s.time, 9, 9.8)) * (1 - progress(s.time, 14.6, 15.2));
  attrs(focus, { r: (biggest.r + 12) * ring, opacity: ring > 0 ? 1 : 0 });
  const walls = ease.inOutSine(progress(s.time, 15, 16.2));
  for (const hole of holes)
    attrs(hole, {
      'stroke-width': lerp(1.2, 3.6, walls),
      stroke: walls > 0.01 ? COLOR.crust : COLOR.doughDark,
    });
}
