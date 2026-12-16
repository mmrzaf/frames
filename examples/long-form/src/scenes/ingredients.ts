import type { ActiveScene } from '@frame/motion';
import { ease, lerp, progress, stagger } from '@frame/motion';
import { captions } from '../components/captions.ts';
import { chapterCard } from '../components/chapter.ts';
import { attrs, svg } from '../components/svg.ts';
import { FLOUR_GRAMS, RECIPE } from '../data/bread.ts';
import { CAPTIONS, CHAPTERS } from '../data/copy.ts';
import { COLOR } from '../style.ts';

const LEFT = 330;
const PER_PERCENT = 5.6;
const TOP = 160;
const ROW = 80;
const TOTAL = RECIPE.reduce((sum, item) => sum + (FLOUR_GRAMS * item.percent) / 100, 0);
/** When each beat starts, in scene seconds: names, then bars, then grams, then the total. */
const AT = { names: 2.8, bars: 7.9, grams: 13.4, total: 15 };
const FILL = [COLOR.dough, '#a9c6e6', COLOR.muted, COLOR.yeast];

let card: ReturnType<typeof chapterCard>;
let lines: ReturnType<typeof captions>;
let rows: {
  track: SVGRectElement;
  bar: SVGRectElement;
  value: SVGTextElement;
  name: SVGTextElement;
  grams: SVGTextElement;
}[];
let gramsHead: SVGTextElement;
let rule: SVGLineElement;
let total: SVGTextElement;

export function build(layer: HTMLElement): void {
  const root = svg('svg', { width: 1280, height: 720 }, layer);
  gramsHead = svg(
    'text',
    { x: 1140, y: TOP - 40, 'text-anchor': 'end', 'font-size': 15, fill: COLOR.muted },
    root,
  );
  gramsHead.textContent = `FOR ${FLOUR_GRAMS} G OF FLOUR`;
  rows = RECIPE.map((item, i) => {
    const y = TOP + i * ROW;
    const name = svg(
      'text',
      { x: LEFT - 24, y: y + 30, 'text-anchor': 'end', 'font-size': 26, 'font-weight': 600, fill: COLOR.ink },
      root,
    );
    name.textContent = item.name;
    const track = svg(
      'rect',
      { x: LEFT, y, width: 100 * PER_PERCENT, height: 44, rx: 6, fill: COLOR.line },
      root,
    );
    const bar = svg('rect', { x: LEFT, y, height: 44, rx: 6, fill: FILL[i]! }, root);
    const value = svg('text', { y: y + 30, 'font-size': 24, 'font-weight': 600, fill: COLOR.ink }, root);
    const grams = svg(
      'text',
      { x: 1140, y: y + 30, 'text-anchor': 'end', 'font-size': 26, fill: COLOR.ink },
      root,
    );
    return { track, bar, value, name, grams };
  });
  const ruleY = TOP + RECIPE.length * ROW + 4;
  rule = svg(
    'line',
    { x1: 1140, x2: 1140, y1: ruleY, y2: ruleY, stroke: COLOR.ink, 'stroke-width': 2 },
    root,
  );
  total = svg(
    'text',
    { x: 1140, y: ruleY + 40, 'text-anchor': 'end', 'font-size': 26, 'font-weight': 600, fill: COLOR.ink },
    root,
  );
  card = chapterCard(layer, CHAPTERS.ingredients.number, CHAPTERS.ingredients.title);
  lines = captions(layer, CAPTIONS.ingredients);
}

export function draw(s: ActiveScene): void {
  card.draw(s.time);
  lines.draw(s.time, s.duration);
  rows.forEach((row, i) => {
    const name = ease.outCubic(stagger(s.time, i, AT.names, 1, 0.8));
    const grow = ease.outCubic(stagger(s.time, i, AT.bars, 1.4, 0.5));
    const grams = ease.outCubic(stagger(s.time, i, AT.grams, 0.5, 0.3));
    const item = RECIPE[i]!;
    const width = Math.max(4, item.percent * PER_PERCENT * grow);
    attrs(row.bar, { width, opacity: name });
    attrs(row.value, { x: LEFT + width + 14, opacity: grow });
    row.value.textContent = `${Math.round(item.percent * grow)}%`;
    attrs(row.name, { opacity: name, transform: `translate(${lerp(-12, 0, name)} 0)` });
    attrs(row.track, { width: 100 * PER_PERCENT * name, opacity: 0.5 * name });
    attrs(row.grams, { opacity: grams });
    row.grams.textContent = `${Math.round(((FLOUR_GRAMS * item.percent) / 100) * grams)} g`;
  });
  attrs(gramsHead, { opacity: progress(s.time, AT.grams - 0.2, AT.grams + 0.4) });
  const sum = ease.inOutCubic(progress(s.time, AT.total, AT.total + 1.6));
  attrs(rule, { x1: 1140 - 180 * ease.outCubic(progress(s.time, AT.total, AT.total + 0.6)) });
  attrs(total, { opacity: progress(s.time, AT.total + 0.2, AT.total + 0.6) });
  total.textContent = `${Math.round(TOTAL * sum)} g of dough`;
}
