import { clamp, ease, random } from '@frame/motion';
import { captions } from '../../shared/components/captions.ts';
import type { Scene } from '../../shared/components/scene.ts';
import { COLOR } from '../../shared/style.ts';

// The physics, rounded as the captions state them.
const LIGHT_KM_S = 299_792;
const EQUATOR_KM = 40_075;
const EARTH_RADIUS_KM = 6_371;
const MOON_RADIUS_KM = 1_737;
const MOON_DISTANCE_KM = 384_400;
export const LAPS = LIGHT_KM_S / EQUATOR_KM;

/** A field of faint stars that drifts slowly, so holds never freeze. */
function stars(seed: number, count = 90): string {
  return Array.from({ length: count }, (_, i) => {
    const x = random(seed, i * 3) * 1400;
    const y = random(seed, i * 3 + 1) * 720;
    const r = 0.6 + random(seed, i * 3 + 2) * 1.2;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${COLOR.muted}" opacity="${(0.25 + r / 4).toFixed(2)}"/>`;
  }).join('');
}

/** Light running round the equator, seen from above the pole, 6× slower than real time. */
export function equator(): Scene {
  const SLOW = 6;
  const R = 190;
  const [cx, cy] = [400, 330];
  let field: SVGGElement;
  let pulse: SVGCircleElement;
  let trail: SVGPathElement;
  let laps: HTMLElement;
  let clock: HTMLElement;
  let caption: (time: number) => void;
  return {
    build(layer) {
      layer.innerHTML = `
        <svg width="1280" height="720" style="position:absolute;inset:0">
          <g>${stars(11)}</g>
          <circle cx="${cx}" cy="${cy}" r="${R}" fill="${COLOR.panel}" stroke="${COLOR.sky}" stroke-width="3"/>
          <circle cx="${cx}" cy="${cy}" r="${R * 0.62}" fill="none" stroke="${COLOR.line}" stroke-width="1.5"/>
          <circle cx="${cx}" cy="${cy}" r="${R * 0.3}" fill="none" stroke="${COLOR.line}" stroke-width="1.5"/>
          <circle cx="${cx}" cy="${cy}" r="4" fill="${COLOR.muted}"/>
          <path fill="none" stroke="${COLOR.amber}" stroke-width="6" stroke-linecap="round"/>
          <circle r="9" fill="#fff4dc"/>
        </svg>
        <div class="kicker" style="position:absolute;left:700px;top:200px">Light, shown 6× slower</div>
        <div class="display mono" style="position:absolute;left:696px;top:236px;font-size:76px;color:${COLOR.amber}"></div>
        <div class="mono" style="position:absolute;left:700px;top:340px;font-size:24px;color:${COLOR.muted}"></div>`;
      field = layer.querySelector('g')!;
      trail = layer.querySelector('path')!;
      pulse = layer.querySelector('circle[r="9"]')!;
      [laps, clock] = [...layer.querySelectorAll<HTMLElement>('.mono')] as [HTMLElement, HTMLElement];
      caption = captions(layer, [
        { at: 0.4, text: `Light covers ${LIGHT_KM_S.toLocaleString('en-US')} km every second.` },
        { at: 3.6, text: `The equator is ${EQUATOR_KM.toLocaleString('en-US')} km around.` },
      ]);
    },
    draw({ time, duration }) {
      field.setAttribute('transform', `translate(${-time * 6} 0)`);
      // Light time runs from 0 to 1 s over six seconds of screen, starting 0.5 s in.
      const light = clamp((time - 0.5) / SLOW);
      const angle = light * LAPS * 2 * Math.PI - Math.PI / 2;
      const at = (a: number) => [cx + R * Math.cos(a), cy + R * Math.sin(a)];
      const [px, py] = at(angle);
      pulse.setAttribute('cx', px!.toFixed(2));
      pulse.setAttribute('cy', py!.toFixed(2));
      const tail = Math.min(angle + Math.PI / 2, 1.4);
      const [tx, ty] = at(angle - tail);
      trail.setAttribute(
        'd',
        tail > 0.01
          ? `M${tx!.toFixed(2)} ${ty!.toFixed(2)}A${R} ${R} 0 0 1 ${px!.toFixed(2)} ${py!.toFixed(2)}`
          : '',
      );
      laps.textContent = `${(light * LAPS).toFixed(2)} laps`;
      clock.textContent = `light time ${light.toFixed(2)} s`;
      const settle = ease.outCubic(clamp((time - (duration - 0.8)) / 0.8));
      laps.style.color = settle > 0 ? COLOR.paper : '';
      caption(time);
    },
  };
}

/** Earth and Moon to scale, and a pulse of light crossing in real time. */
export function moon(): Scene {
  const scale = 15 / EARTH_RADIUS_KM;
  const earthX = 200;
  const moonX = earthX + MOON_DISTANCE_KM * scale;
  const y = 300;
  let field: SVGGElement;
  let beam: SVGLineElement;
  let pulse: SVGCircleElement;
  let glow: SVGCircleElement;
  let timer: HTMLElement;
  let caption: (time: number) => void;
  return {
    build(layer) {
      layer.innerHTML = `
        <svg width="1280" height="720" style="position:absolute;inset:0">
          <g>${stars(23)}</g>
          <line x1="${earthX}" x2="${moonX}" y1="${y + 60}" y2="${y + 60}" stroke="${COLOR.line}" stroke-width="2" stroke-dasharray="4 8"/>
          <text x="${(earthX + moonX) / 2}" y="${y + 92}" fill="${COLOR.muted}" font-family="Measure Mono" font-size="20" text-anchor="middle">${MOON_DISTANCE_KM.toLocaleString('en-US')} km · drawn to scale</text>
          <circle cx="${earthX}" cy="${y}" r="${EARTH_RADIUS_KM * scale}" fill="${COLOR.sky}"/>
          <circle cx="${moonX}" cy="${y}" r="16" fill="${COLOR.paper}" opacity="0"/>
          <circle cx="${moonX}" cy="${y}" r="${(MOON_RADIUS_KM * scale).toFixed(2)}" fill="#c9ced3"/>
          <line y1="${y}" y2="${y}" stroke="${COLOR.amber}" stroke-width="3" stroke-linecap="round"/>
          <circle cy="${y}" r="6" fill="#fff4dc"/>
          <text x="${earthX}" y="${y - 34}" fill="${COLOR.paper}" font-family="Measure Text" font-size="22" text-anchor="middle">Earth</text>
          <text x="${moonX}" y="${y - 34}" fill="${COLOR.paper}" font-family="Measure Text" font-size="22" text-anchor="middle">Moon</text>
        </svg>
        <div class="display mono" style="position:absolute;left:0;right:0;top:420px;text-align:center;font-size:64px;color:${COLOR.amber}"></div>`;
      field = layer.querySelector('g')!;
      glow = layer.querySelector('circle[r="16"]')!;
      beam = layer.querySelectorAll('line')[1]!;
      pulse = layer.querySelector('circle[r="6"]')!;
      timer = layer.querySelector<HTMLElement>('.mono')!;
      caption = captions(layer, [
        { at: 0.4, text: 'The Moon, at its average distance.' },
        { at: 3.2, text: 'Light from Earth reaches it in 1.28 seconds.' },
      ]);
    },
    draw({ time }) {
      field.setAttribute('transform', `translate(${-time * 6} 0)`);
      const travel = MOON_DISTANCE_KM / LIGHT_KM_S;
      const t = clamp((time - 1.2) / travel);
      const x = earthX + (moonX - earthX) * t;
      pulse.setAttribute('cx', x.toFixed(2));
      pulse.setAttribute('opacity', t > 0 && t < 1 ? '1' : '0');
      beam.setAttribute('x1', String(earthX));
      beam.setAttribute('x2', x.toFixed(2));
      beam.setAttribute(
        'opacity',
        String(t > 0 ? 0.35 + 0.65 * (1 - clamp((time - 1.2 - travel) / 1.5)) : 0),
      );
      const arrived = clamp((time - 1.2 - travel) / 0.4);
      glow.setAttribute('opacity', String(arrived * (0.25 + 0.1 * Math.sin(time * 3))));
      timer.textContent = `${(t * travel).toFixed(2)} s`;
      caption(time);
    },
  };
}
