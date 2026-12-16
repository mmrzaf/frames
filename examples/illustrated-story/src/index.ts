import type { FrameContext, SetupContext } from '@frame/motion';
import { cameraTransform, clamp, ease, keyframes, lerp, noise, progress, random } from '@frame/motion';
import { css, mix, nightfall, paletteAt } from './palette.ts';
import { GLINTS, glints, WAVE_ROWS, waves } from './sea.ts';
import {
  boat,
  CHILD,
  child,
  farHills,
  H,
  HORIZON,
  LIGHTHOUSE,
  lighthouse,
  MOON,
  nearHills,
  pier,
  SEA_BOTTOM,
  SEA_LEFT,
  SEA_RIGHT,
  STREETLAMP,
  SUN,
  shore,
  W,
} from './world.ts';

// One continuous shot. A child sets a paper boat on the bay at golden hour; the camera follows it
// out while the sun sets. Night falls and the boat is lost in the dark, until the lighthouse
// comes on and its beam finds it. Everything is a function of time.

const STARS = 170;
const LAMP_ON = 19.5;
/** The beam turns once every six seconds, then slows over SLOWING seconds to rest on the boat at REST. */
const TURN = 6;
const SLOWING = 4;
const REST = 26;

/** Parallax depth of each layer: 1 moves with the world, 0 stays fixed on screen. */
const DEPTH = { sky: 0.08, far: 0.35, near: 0.6 };

const { inOutSine, linear } = ease;
const track = (time: number, keys: readonly (readonly [number, number])[], easing = inOutSine) =>
  keyframes(
    time,
    keys.map(([at, value]) => ({ at, value, ease: easing })),
  );

function cameraAt(time: number) {
  const keys = [
    [0, 790, 712, 1.6],
    [3, 830, 700, 1.55],
    [13, 1850, 640, 1.22],
    [19, 2120, 612, 1.12],
    [23.5, 2280, 610, 1.12],
    [28, 1700, 482, 0.66],
    [30, 1690, 478, 0.645],
  ] as const;
  const pick = (i: 1 | 2 | 3) =>
    keyframes(
      time,
      keys.map((k, n) => ({ at: k[0], value: k[i], ease: n === keys.length - 2 ? linear : inOutSine })),
    );
  return { x: pick(1), y: pick(2), zoom: pick(3) };
}

function boatAt(time: number) {
  const x = track(time, [
    [2.5, 1040],
    [15, 1980],
    [23, 2230],
    [30, 2330],
  ]);
  const y = track(time, [
    [2.5, 905],
    [15, 800],
    [23, 776],
    [30, 766],
  ]);
  // Distance shrinks the boat the way the sea's perspective does.
  const scale = (y - HORIZON) / (905 - HORIZON);
  const bob = noise(21, time * 0.9) * 3 * scale;
  const roll = noise(22, time * 0.7) * 6;
  return { x, y: y + bob, scale, roll };
}

/** The beam's heading: 0 points right, π left toward the boat, π/2 at the viewer. */
function beamAngle(time: number): number {
  const speed = (Math.PI * 2) / TURN;
  const remaining = Math.max(0, REST - time);
  // Steady turning, then a uniform deceleration that ends pointing at the boat.
  const travel =
    remaining > SLOWING
      ? speed * (remaining - SLOWING) + (speed * SLOWING) / 2
      : (speed * remaining * remaining) / (2 * SLOWING);
  return Math.PI - travel;
}

/** 0 off, 1 on: the lamp flickers to life at LAMP_ON. */
function lampAt(time: number): number {
  if (time < LAMP_ON) return 0;
  const warm = progress(time, LAMP_ON, LAMP_ON + 0.9);
  const flicker = warm < 1 ? clamp(0.5 + noise(31, time * 14)) : 1;
  return ease.outCubic(warm) * flicker;
}

let svg: SVGSVGElement;
const el: Record<string, SVGElement> = {};
let waveRows: SVGPathElement[] = [];
let glintRects: SVGRectElement[] = [];
let stars: SVGCircleElement[] = [];
let title: HTMLElement;
let ending: HTMLElement;

export function setup({ root }: SetupContext): void {
  const starMarkup = Array.from({ length: STARS }, (_, i) => {
    const x = -700 + random(41, i) * 3400;
    const y = -500 + random(42, i) ** 1.4 * 1120;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(0.7 + random(43, i) * 1.6).toFixed(2)}"/>`;
  }).join('');
  root.innerHTML = `
    <style>
      @font-face { font-family: Display; font-weight: 300; src: url(/assets/fonts/InterDisplay-Light.woff2); }
      @font-face { font-family: Display; font-weight: 500; src: url(/assets/fonts/InterDisplay-Medium.woff2); }
      svg { position: absolute; inset: 0; }
      .type { position: absolute; left: 0; right: 0; text-align: center; color: #fff6e8; font-family: Display; }
      .title { top: 150px; font-weight: 300; font-size: 76px; letter-spacing: 0.02em; text-shadow: 0 2px 24px #3b2a4a55; }
      .title small { display: block; margin-top: 14px; font-size: 26px; font-weight: 500; letter-spacing: 0.28em; text-transform: uppercase; opacity: 0.8; }
      .ending { top: 200px; font-weight: 300; font-size: 88px; }
    </style>
    <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs>
        <linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="${H}">
          <stop offset="0" id="sky0"/><stop offset="0.6" id="sky1"/><stop offset="1" id="sky2"/>
        </linearGradient>
        <linearGradient id="sea" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${HORIZON}" y2="${SEA_BOTTOM}">
          <stop offset="0" id="sea0"/><stop offset="0.18" id="sea1"/><stop offset="1" id="sea2"/>
        </linearGradient>
        <linearGradient id="hazePaint" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" id="haze0" stop-opacity="0"/><stop offset="0.55" id="haze1"/><stop offset="1" id="haze2" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="sunPaint"><stop offset="0" id="sg0"/><stop offset="1" id="sg1" stop-opacity="0"/></radialGradient>
        <radialGradient id="warm"><stop offset="0" stop-color="#ffd79a" stop-opacity="0.85"/><stop offset="0.3" stop-color="#ffc06a" stop-opacity="0.3"/><stop offset="1" stop-color="#ffb050" stop-opacity="0"/></radialGradient>
        <linearGradient id="beamPaint" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#fff1c8" stop-opacity="0.75"/><stop offset="1" stop-color="#fff1c8" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="haloPaint" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="#fff1c8" stop-opacity="0.6"/><stop offset="0.85" stop-color="#fff1c8" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75">
          <stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/>
        </radialGradient>
        <filter id="soft" x="-25%" y="-60%" width="150%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>
        <filter id="softer" x="-25%" y="-60%" width="150%" height="220%"><feGaussianBlur stdDeviation="28"/></filter>
        <mask id="crescent"><circle r="${MOON.radius}" fill="#fff"/><circle cx="-14" cy="-8" r="${MOON.radius}" fill="#000"/></mask>
      </defs>
      <rect width="${W}" height="${H}" fill="url(#sky)"/>
      <g data-layer="sky">
        <g id="stars" fill="#fff">${starMarkup}</g>
        <g id="moon" transform="translate(${MOON.x} ${MOON.y})">
          <circle r="${MOON.radius * 3}" fill="url(#warm)" opacity="0.25"/>
          <circle r="${MOON.radius}" fill="#f6edd6" mask="url(#crescent)"/>
        </g>
      </g>
      <g data-layer="far">
        <circle id="sunglow" r="${SUN.radius * 6}" fill="url(#sunPaint)"/>
        <circle id="sun" r="${SUN.radius}"/>
        <path id="farHills" d="${farHills}"/>
      </g>
      <g data-layer="near"><path id="nearHills" d="${nearHills}"/></g>
      <g data-layer="world">
        <rect x="${SEA_LEFT}" y="${HORIZON}" width="${SEA_RIGHT - SEA_LEFT}" height="${SEA_BOTTOM - HORIZON}" fill="url(#sea)"/>
        <g id="waves" fill="none" stroke-linecap="round">${'<path/>'.repeat(WAVE_ROWS)}</g>
        <g id="glints">${'<rect rx="1"/>'.repeat(GLINTS * 2)}</g>
        <rect id="haze" x="${SEA_LEFT}" y="${HORIZON - 90}" width="${SEA_RIGHT - SEA_LEFT}" height="150" fill="url(#hazePaint)"/>
        <polygon id="beamHalo" fill="url(#haloPaint)" filter="url(#softer)"/>
        <polygon id="beam" fill="url(#beamPaint)" filter="url(#soft)"/>
        <ellipse id="pool" rx="110" ry="16" fill="url(#warm)"/>
        <g id="lighthouse">${lighthouse}</g>
        <circle id="lampglow" cx="${LIGHTHOUSE.x}" cy="${LIGHTHOUSE.lamp}" r="260" fill="url(#warm)"/>
        <g id="boat">
          <circle id="boatglow" r="90" fill="url(#warm)"/>
          <g id="reflection" transform="scale(1 -0.55)" opacity="0.28">${boat}</g>
          <g id="hull">${boat}</g>
        </g>
        <path id="shore" d="${shore}"/>
        <g id="pier">${pier}</g>
        <circle id="streetglow" cx="${STREETLAMP.x}" cy="${STREETLAMP.y + 9}" r="190" fill="url(#warm)"/>
        <g id="child" transform="translate(${CHILD.x} ${CHILD.y})">${child}</g>
      </g>
      <rect width="${W}" height="${H}" fill="url(#vignette)"/>
    </svg>
    <div class="type title">The Paper Boat<small>An illustrated short</small></div>
    <div class="type ending">Keep a light on.</div>`;
  svg = root.querySelector('svg')!;
  for (const node of svg.querySelectorAll<SVGElement>('[id]')) el[node.id] = node;
  waveRows = [...svg.querySelectorAll<SVGPathElement>('#waves path')];
  glintRects = [...svg.querySelectorAll<SVGRectElement>('#glints rect')];
  stars = [...svg.querySelectorAll<SVGCircleElement>('#stars circle')];
  title = root.querySelector('.title')!;
  ending = root.querySelector('.ending')!;
}

export function render({ time }: FrameContext): void {
  const p = paletteAt(time);
  const night = nightfall(time);
  const cam = cameraAt(time);
  const lamp = lampAt(time);
  const ship = boatAt(time);

  // Parallax: each layer zooms and pans less the farther it is, around the shared horizon.
  const layer = (d: number) => {
    const zoom = 1 + (cam.zoom - 1) * d;
    const cx = W / 2 + (cam.x - W / 2) * d;
    const cy = HORIZON - ((HORIZON - cam.y) * cam.zoom) / zoom;
    return { zoom, cx, cy, transform: cameraTransform(W, H, { center: [cx, cy], zoom }) };
  };
  const views = {
    sky: layer(DEPTH.sky),
    far: layer(DEPTH.far),
    near: layer(DEPTH.near),
    world: layer(1),
  };
  for (const g of svg.querySelectorAll<SVGGElement>('[data-layer]'))
    g.setAttribute('transform', views[g.dataset.layer as keyof typeof views].transform);
  const horizonOnScreen = H / 2 + (HORIZON - cam.y) * cam.zoom;
  const toWorldX = (screenX: number) => cam.x + (screenX - W / 2) / cam.zoom;

  // Sky and sea colors.
  el.sky0!.setAttribute('stop-color', css(p.skyTop));
  el.sky1!.setAttribute('stop-color', css(p.skyMid));
  el.sky2!.setAttribute('stop-color', css(p.horizon));
  el.sky1!.setAttribute('offset', String(clamp((horizonOnScreen / H) * 0.62, 0.05, 0.95)));
  el.sky2!.setAttribute('offset', String(clamp(horizonOnScreen / H, 0.1, 1)));
  el.sea0!.setAttribute('stop-color', css(mix(p.horizon, p.sea, 0.55)));
  el.sea1!.setAttribute('stop-color', css(p.sea));
  el.sea2!.setAttribute('stop-color', css(p.deep));
  el.haze1!.setAttribute('stop-color', css(p.horizon));
  el.haze1!.setAttribute('stop-opacity', String(0.35 + 0.25 * night));
  for (const id of ['haze0', 'haze2']) el[id]!.setAttribute('stop-color', css(p.horizon));

  // Sun goes down behind the far hills; its glow fades with it.
  const sunY = lerp(470, 790, progress(time, 0, 14) ** 1.6);
  for (const id of ['sun', 'sunglow']) {
    el[id]!.setAttribute('cx', String(SUN.x));
    el[id]!.setAttribute('cy', String(sunY));
  }
  el.sun!.setAttribute('fill', css(p.sun));
  el.sg0!.setAttribute('stop-color', css(p.sun));
  el.sg0!.setAttribute('stop-opacity', String(0.55 * (1 - night)));
  el.sg1!.setAttribute('stop-color', css(p.horizon));
  el.farHills!.setAttribute('fill', css(p.far));
  el.nearHills!.setAttribute('fill', css(p.near));

  // Stars twinkle in as night falls; the moon rises a little.
  const starLight = ease.inOutSine(progress(time, 15, 22));
  stars.forEach((star, i) => {
    const twinkle = 0.55 + 0.45 * noise(51, i * 0.73, time * 1.3);
    star.setAttribute('opacity', (starLight * twinkle * (0.35 + 0.65 * random(44, i))).toFixed(3));
  });
  el.moon!.setAttribute('opacity', String(ease.inOutSine(progress(time, 16, 21))));
  el.moon!.setAttribute('transform', `translate(${MOON.x} ${MOON.y - 30 * progress(time, 16, 30)})`);

  // The sea.
  const view = { left: toWorldX(-40), right: toWorldX(W + 40) };
  waves(time, view.left, view.right).forEach((wave, i) => {
    const path = waveRows[i]!;
    path.setAttribute('d', wave.d);
    path.setAttribute('stroke', css(mix(p.wave, p.sea, 0.35)));
    path.setAttribute('stroke-width', wave.width.toFixed(2));
    path.setAttribute('opacity', wave.opacity.toFixed(3));
  });
  const sunScreenX = W / 2 + (SUN.x - views.far.cx) * views.far.zoom;
  const sunGlints = glints(time, toWorldX(sunScreenX), clamp(1 - progress(time, 9, 14.5)), 900, 61);
  const lampGlints = glints(time, LIGHTHOUSE.x, lamp * 0.85, 520, 62);
  [...sunGlints, ...lampGlints].forEach((g, i) => {
    const rect = glintRects[i]!;
    rect.setAttribute('x', (g.x - g.width / 2).toFixed(1));
    rect.setAttribute('y', g.y.toFixed(1));
    rect.setAttribute('width', g.width.toFixed(1));
    rect.setAttribute('height', g.height.toFixed(2));
    rect.setAttribute('fill', i < GLINTS ? css(p.sun) : '#ffe2a8');
    rect.setAttribute('opacity', g.opacity.toFixed(3));
  });

  // Lighthouse: the beam turns; side-on we see it swing out, shorten as it turns away, and
  // flare when it faces us. As it comes to rest it dips to light the boat.
  const angle = beamAngle(time);
  const along = Math.cos(angle);
  const toward = Math.sin(angle);
  const aim = lamp * ease.inOutSine(progress(time, REST - 2.5, REST + 0.3));
  const toBoat = { x: LIGHTHOUSE.x - ship.x, y: ship.y - LIGHTHOUSE.lamp };
  // At rest the beam reaches past the boat and fades out on the water beyond it: no end edge.
  const length = lerp(1700, toBoat.x * 1.45, aim);
  const slope = lerp(150 / 1700, toBoat.y / toBoat.x, aim);
  const end = {
    x: LIGHTHOUSE.x + length * along,
    y: LIGHTHOUSE.lamp + slope * length * Math.abs(along),
  };
  const spread = 26 + lerp(150, 60, aim) * Math.abs(along);
  const cone = (width: number) =>
    `${LIGHTHOUSE.x},${LIGHTHOUSE.lamp - 7} ${end.x},${end.y - width} ${end.x},${end.y + width} ${LIGHTHOUSE.x},${LIGHTHOUSE.lamp + 7}`;
  const beamLight = lamp * (0.25 + 0.75 * Math.abs(along));
  el.beam!.setAttribute('points', cone(spread));
  el.beam!.setAttribute('opacity', String(beamLight));
  el.beamHalo!.setAttribute('points', cone(spread * 2));
  el.beamHalo!.setAttribute('opacity', String(beamLight * 0.45));
  el.pool!.setAttribute('cx', String(ship.x));
  el.pool!.setAttribute('cy', String(ship.y + 4 * ship.scale));
  el.pool!.setAttribute('opacity', String(aim));
  for (const paint of [el.beamPaint!, el.haloPaint!]) {
    paint.setAttribute('x1', String(LIGHTHOUSE.x));
    paint.setAttribute('y1', String(LIGHTHOUSE.lamp));
    paint.setAttribute('x2', String(end.x));
    paint.setAttribute('y2', String(end.y));
  }
  const flare = Math.max(0, toward) ** 6;
  el.lampglow!.setAttribute('opacity', String(lamp * (0.45 + 0.9 * flare)));
  el.lampglow!.setAttribute('r', String(160 + 260 * flare));
  for (const node of el.lighthouse!.querySelectorAll<SVGElement>('.rock'))
    node.setAttribute('fill', css(mix(p.near, p.land, 0.5)));
  for (const node of el.lighthouse!.querySelectorAll<SVGElement>('.tower, .house'))
    node.setAttribute('fill', css(mix([238, 232, 220], p.near, 0.25 + 0.6 * night)));
  for (const node of el.lighthouse!.querySelectorAll<SVGElement>('.band'))
    node.setAttribute('fill', css(mix([196, 72, 64], p.near, 0.2 + 0.6 * night)));
  for (const node of el.lighthouse!.querySelectorAll<SVGElement>('.glass'))
    node.setAttribute('fill', css(mix(mix([120, 130, 150], p.near, night), [255, 236, 190], lamp)));
  const windowLight = progress(time, 16, 18);
  for (const node of el.lighthouse!.querySelectorAll<SVGElement>('.window'))
    node.setAttribute('fill', css(mix(p.near, [255, 205, 130], windowLight)));

  // The boat. The beam lights it when the beam points its way.
  const found = lamp * clamp((-along - 0.72) / 0.22) ** 1.5;
  const paper = mix(mix([246, 240, 228], p.skyMid, 0.2), p.near, 0.15 + 0.75 * night);
  const litPaper = mix(paper, [255, 244, 214], found);
  el.boat!.setAttribute('transform', `translate(${ship.x} ${ship.y}) scale(${ship.scale})`);
  el.hull!.setAttribute('transform', `rotate(${ship.roll})`);
  el.reflection!.setAttribute('transform', `rotate(${-ship.roll}) scale(1 -0.55)`);
  for (const node of el.boat!.querySelectorAll<SVGElement>('.paper'))
    node.setAttribute('fill', css(litPaper));
  for (const node of el.boat!.querySelectorAll<SVGElement>('.paper-shade'))
    node.setAttribute('fill', css(mix(litPaper, p.deep, 0.22)));
  el.boatglow!.setAttribute('opacity', String(found * 0.9));
  el.boatglow!.setAttribute('r', String(70 + 50 * found));

  // The shore, the pier, the child. The streetlamp comes on at dusk.
  const ink = css(mix(p.land, [20, 16, 30], 0.2));
  el.shore!.setAttribute('fill', css(p.land));
  el.pier!.setAttribute('fill', ink);
  const street = clamp(progress(time, 15.5, 16.3)) * (0.9 + 0.1 * noise(71, time * 3));
  el.streetglow!.setAttribute('opacity', String(street));
  for (const node of el.pier!.querySelectorAll<SVGElement>('path'))
    node.setAttribute('fill', street > 0.1 ? '#ffd48f' : ink);
  for (const node of el.child!.querySelectorAll<SVGElement>('.ink')) node.setAttribute('fill', ink);
  for (const node of el.child!.querySelectorAll<SVGElement>('.coat'))
    node.setAttribute('fill', css(mix([236, 178, 58], p.land, 0.15 + 0.6 * night)));
  for (const node of el.child!.querySelectorAll<SVGElement>('.skin'))
    node.setAttribute('fill', css(mix([232, 186, 150], p.land, 0.25 + 0.6 * night)));
  // A wave goodbye while the boat leaves, and again when the light finds it.
  const waving = Math.max(
    progress(time, 2.4, 3.2) * (1 - progress(time, 7, 8.5)),
    progress(time, 26.4, 27.2) * (1 - progress(time, 29.2, 30)),
  );
  const arm = lerp(70, -50 + 16 * Math.sin(time * 5.5), waving);
  (el.child!.querySelector('.arm') as SVGElement).setAttribute(
    'transform',
    `translate(10 -66) rotate(${arm})`,
  );

  // Type.
  title.style.opacity = String(progress(time, 0.6, 1.8) * (1 - progress(time, 4.2, 5.4)));
  title.style.transform = `translateY(${lerp(10, -10, progress(time, 0, 5.4))}px)`;
  const outro = ease.outCubic(progress(time, 25.8, 27.8));
  ending.style.opacity = String(outro);
  ending.style.letterSpacing = `${lerp(0.1, 0.03, ease.inOutSine(progress(time, 25.8, 30)))}em`;
}
