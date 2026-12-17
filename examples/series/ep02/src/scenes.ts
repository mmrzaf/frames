import { clamp, ease, lerp, noise, stagger } from '@frame/motion';
import { captions } from '../../shared/components/captions.ts';
import type { Scene } from '../../shared/components/scene.ts';
import { COLOR } from '../../shared/style.ts';

// The estimate, rounded as the captions state it: a cumulus about a kilometre on each side, with
// about half a gram of liquid water per cubic metre, and an elephant of about five tonnes.
const VOLUME_M3 = 1e9;
const WATER_G_PER_M3 = 0.5;
export const TONNES = (VOLUME_M3 * WATER_G_PER_M3) / 1e6;
const ELEPHANT_TONNES = 5;
const ELEPHANTS = TONNES / ELEPHANT_TONNES;

/** Puffs of a cumulus: centre and radius in a 400×240 box, flat-bottomed. */
const PUFFS = [
  [70, 170, 58],
  [140, 135, 78],
  [225, 112, 96],
  [310, 140, 72],
  [360, 175, 46],
  [190, 180, 62],
  [270, 185, 58],
  [110, 190, 44],
] as const;

function cloudSvg(id: string): string {
  return `<defs><radialGradient id="${id}" cx="40%" cy="30%" r="80%">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.7" stop-color="#d9e2ea"/><stop offset="1" stop-color="#9fb0bf"/></radialGradient>
      <clipPath id="${id}-base"><rect x="-40" y="-40" width="480" height="270"/></clipPath></defs>
    <g clip-path="url(#${id}-base)">${PUFFS.map(() => `<circle fill="url(#${id})"/>`).join('')}</g>`;
}

/** Billow the puffs with slow noise, so the cloud is alive but never changes shape much. */
function billow(puffs: SVGCircleElement[], time: number, seed: number): void {
  for (const [i, puff] of puffs.entries()) {
    const [x, y, r] = PUFFS[i]!;
    puff.setAttribute('cx', String(x + 4 * noise(seed, time * 0.3 + i * 7.1)));
    puff.setAttribute('cy', String(y + 3 * noise(seed + 1, time * 0.3 + i * 3.7)));
    puff.setAttribute('r', String(r * (1 + 0.05 * noise(seed + 2, time * 0.4 + i * 5.3))));
  }
}

/** The cloud, then the cubic kilometre around it. */
export function cloud(): Scene {
  let puffs: SVGCircleElement[] = [];
  let cube: SVGGElement;
  let edges: SVGPathElement[] = [];
  let label: SVGTextElement;
  let group: SVGGElement;
  let caption: (time: number) => void;
  // An oblique cube: front face 300 px square, the back face up and to the right.
  const [fx, fy, side, dx, dy] = [450, 180, 300, 110, -80];
  const front = `M${fx} ${fy}h${side}v${side}h${-side}z`;
  const back = `M${fx + dx} ${fy + dy}h${side}v${side}h${-side}z`;
  const joins = [
    [0, 0],
    [side, 0],
    [side, side],
    [0, side],
  ]
    .map(([x, y]) => `M${fx + x!} ${fy + y!}l${dx} ${dy}`)
    .join('');
  return {
    build(layer) {
      layer.innerHTML = `
        <svg width="1280" height="720" style="position:absolute;inset:0">
          <g transform="translate(456 238) scale(0.72)">${cloudSvg('cumulus')}</g>
          <g stroke="${COLOR.amber}" stroke-width="2.5" fill="none">
            <path d="${back}" stroke-dasharray="6 8" opacity="0.7"/><path d="${joins}"/><path d="${front}"/>
          </g>
          <text x="${fx + side / 2}" y="${fy + side + 44}" fill="${COLOR.amber}" font-family="Measure Mono" font-size="22" text-anchor="middle">1 km × 1 km × 1 km</text>
        </svg>`;
      group = layer.querySelector('g[transform]')!;
      puffs = [...group.querySelectorAll('circle')];
      cube = layer.querySelector('g[stroke]')!;
      edges = [...cube.querySelectorAll('path')];
      label = layer.querySelector('text')!;
      caption = captions(layer, [
        { at: 0.4, text: 'A small fair-weather cumulus is about a kilometre across.' },
        { at: 3.6, text: 'Each cubic metre of it holds about half a gram of water.' },
      ]);
    },
    draw({ time }) {
      billow(puffs, time, 5);
      group.setAttribute('transform', `translate(${456 + 8 * Math.sin(time * 0.5)} 238) scale(0.72)`);
      for (const [i, edge] of edges.entries()) {
        const length = edge.getTotalLength();
        const t = stagger(time, i, 2.2, 0.9, 0.25, ease.inOutCubic);
        edge.style.strokeDasharray = i === 0 ? `6 8` : `${length}`;
        edge.style.strokeDashoffset = i === 0 ? '0' : String(length * (1 - t));
        if (i === 0) edge.style.opacity = String(0.7 * t);
      }
      label.style.opacity = String(clamp((time - 3.2) / 0.5));
      caption(time);
    },
  };
}

/** A simple elephant, facing right, in a 44×30 box. */
const ELEPHANT = `<path d="M6 10c2-6 14-8 22-6 5 1 8 5 9 9 1 3 1 7 2 10l-3 0c-1-3-1-6-2-8l-1 0v13h-5v-8h-12v8h-5v-11c-3-1-6-3-5-7z"/>
  <path d="M33 13c3 1 5 4 6 8 1 2 2 4 4 5l-1 2c-3-1-5-4-6-7"/>`;

/** The cloud on one pan, a hundred elephants on the other: the beam comes level. */
export function balance(): Scene {
  let beam: SVGGElement;
  let herd: SVGGElement[] = [];
  let count: HTMLElement;
  let puffs: SVGCircleElement[] = [];
  let caption: (time: number) => void;
  return {
    build(layer) {
      const herdSvg = Array.from({ length: ELEPHANTS }, (_, i) => {
        const x = (i % 10) * 34;
        const y = (9 - Math.floor(i / 10)) * 22;
        return `<g transform="translate(${x} ${y}) scale(0.72)" fill="${COLOR.muted}" stroke="${COLOR.muted}">${ELEPHANT}</g>`;
      }).join('');
      layer.innerHTML = `
        <svg width="1280" height="720" style="position:absolute;inset:0">
          <path d="M640 520l-40 70h80z" fill="${COLOR.line}"/>
          <g>
            <rect x="260" y="514" width="760" height="8" rx="4" fill="${COLOR.paper}"/>
            <g transform="translate(250 400) scale(0.5)">${cloudSvg('small')}</g>
            <g transform="translate(680 290)">${herdSvg}</g>
          </g>
        </svg>
        <div class="display mono" style="position:absolute;left:820px;top:150px;font-size:56px;color:${COLOR.amber}"></div>`;
      beam = layer.querySelector('svg > g')!;
      herd = [...layer.querySelectorAll<SVGGElement>('g[transform^="translate"][fill]')];
      puffs = [...layer.querySelectorAll<SVGCircleElement>('g[transform^="translate(250"] circle')];
      count = layer.querySelector<HTMLElement>('.mono')!;
      caption = captions(layer, [
        { at: 0.4, text: 'A billion cubic metres, half a gram of water in each.' },
        { at: 3.4, text: `About ${TONNES} tonnes: the weight of ${ELEPHANTS} elephants.` },
      ]);
    },
    draw({ time }) {
      billow(puffs, time, 9);
      let shown = 0;
      for (const [i, elephant] of herd.entries()) {
        const t = stagger(time, i, 0.8, 0.3, 0.022, ease.outCubic);
        elephant.style.opacity = String(t);
        if (t > 0.5) shown++;
      }
      // The beam leans under the cloud until the herd balances it.
      const tilt = lerp(-6, 0, ease.inOutCubic(shown / herd.length));
      beam.setAttribute('transform', `rotate(${tilt.toFixed(3)} 640 518)`);
      count.textContent = `× ${shown}`;
      caption(time);
    },
  };
}
