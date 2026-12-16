import type { FrameContext, SetupContext } from '@frame/motion';
import { clamp, ease, lerp, progress } from '@frame/motion';
import analysis from '../assets/music.analysis.json' with { type: 'json' };
import score from '../assets/score.json' with { type: 'json' };
import { BAR, BARS, BEAT, type Note, SECTIONS } from './sound/song.ts';

// Sixteen bars of generated music, drawn from two sources: the score (exact note times, for
// hits) and `media analyze` (energy per frame, for things that should feel loud).

const S = 1080;
const C = { x: 540, y: 500 };
const DISC = 232;
const RING = 292;
const END = BARS * BAR;
const DROP = 8 * BAR;
/** Length of the prepared Game of Life clip, in seconds: the drop plus the ending. */
const CLIP = 18;

const notes = score.notes as Note[];
const byKind = (kind: Note['kind']) => notes.filter(n => n.kind === kind).map(n => n.time);
const kicks = byKind('kick');
const snares = byKind('snare');
const plucks = notes.filter(n => n.kind === 'pluck');

/** Seconds since the last of `times` at or before t (infinite before the first). */
function since(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo === 0 ? Number.POSITIVE_INFINITY : t - times[lo - 1]!;
}

const band = (values: readonly number[], frame: number) => values[clamp(frame, 0, values.length - 1)] ?? 0;
const sectionAt = (t: number) => SECTIONS.find(s => t >= s.from * BAR && t < s.to * BAR)?.name ?? 'end';

let video: HTMLVideoElement;
let life: HTMLCanvasElement;
let el: Record<string, HTMLElement | SVGElement>;
let segments: SVGPathElement[];
let pluckDots: SVGCircleElement[];
let strip: SVGRectElement[];
const STRIP = 60;
const MAX_PLUCKS = 16;

const arc = (r: number, from: number, to: number) => {
  const p = (a: number) => [C.x + r * Math.cos(a), C.y + r * Math.sin(a)].map(v => v.toFixed(2)).join(' ');
  return `M${p(from)} A${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
};

export function setup({ root, asset }: SetupContext): void {
  const gap = 0.035;
  const segmentPaths = Array.from({ length: BARS }, (_, i) => {
    const from = -Math.PI / 2 + (i / BARS) * Math.PI * 2 + gap;
    const to = -Math.PI / 2 + ((i + 1) / BARS) * Math.PI * 2 - gap;
    return `<path d="${arc(RING, from, to)}" pathLength="1"/>`;
  }).join('');
  root.innerHTML = `
    <style>
      @font-face { font-family: Display; font-weight: 900; src: url(/assets/fonts/InterDisplay-Black.woff2); }
      @font-face { font-family: Display; font-weight: 500; src: url(/assets/fonts/InterDisplay-Medium.woff2); }
      @font-face { font-family: Mono; font-weight: 400; src: url(/assets/fonts/JetBrainsMono-Regular.woff2); }
      @font-face { font-family: Mono; font-weight: 700; src: url(/assets/fonts/JetBrainsMono-Bold.woff2); }
      .bg { position: absolute; inset: 0; background: radial-gradient(70% 70% at 50% 48%, #1d1638, #0b0916 70%); }
      .disc { position: absolute; left: ${C.x - DISC}px; top: ${C.y - DISC}px; width: ${DISC * 2}px; height: ${DISC * 2}px;
              border-radius: 50%; overflow: hidden; background: #120d24; }
      .disc > * { position: absolute; inset: 0; width: 100%; height: 100%; }
      .disc img { object-fit: cover; }
      .disc canvas { image-rendering: pixelated; }
      .flash { background: #fff4e8; mix-blend-mode: screen; }
      svg { position: absolute; inset: 0; overflow: visible; }
      .label { position: absolute; font: 400 22px Mono; color: #a79fc9; letter-spacing: 0.06em; text-transform: uppercase; }
      .label b { color: #f3efe6; font-weight: 700; }
      .title { position: absolute; left: 0; right: 0; top: ${C.y - 70}px; text-align: center; font: 900 120px/1 Display;
               color: #f3efe6; letter-spacing: -0.03em; text-shadow: 0 6px 40px #0b0916; }
      .title small { display: block; margin-top: 18px; font: 500 30px Display; letter-spacing: 0.02em; color: #d9d2f5; }
    </style>
    <div class="bg"></div>
    <div class="disc" data-id="disc">
      <img data-id="spiral" src="${asset('media/spiral/media.png')}" alt="">
      <canvas data-id="life" width="540" height="540"></canvas>
      <div class="flash" data-id="flash"></div>
    </div>
    <svg width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
      <circle data-id="rim" cx="${C.x}" cy="${C.y}" r="${DISC}" fill="none" stroke="#ff4f8b"/>
      <circle data-id="snare" cx="${C.x}" cy="${C.y}" fill="none" stroke="#ffb547"/>
      <g data-id="segments" fill="none" stroke-linecap="round" stroke-width="6">${segmentPaths}</g>
      <g data-id="plucks" fill="#5ee6eb">${'<circle/>'.repeat(MAX_PLUCKS)}</g>
      <g data-id="strip">${'<rect rx="2"/>'.repeat(STRIP * 2)}</g>
    </svg>
    <div class="label" style="left:64px;top:56px"><b>Sixteen bars</b></div>
    <div class="label" style="right:64px;top:56px;text-align:right">120 BPM · A minor</div>
    <div class="label" style="left:64px;bottom:56px" data-id="counter"></div>
    <div class="label" style="right:64px;bottom:56px;text-align:right" data-id="section"></div>
    <div class="title" data-id="title">Sixteen bars<small>a short piece, drawn from its own score</small></div>
    <div class="title" data-id="outro">Sixteen bars<small>music, footage and image all generated for this piece</small></div>
    <video muted preload="auto" style="display:none" src="${asset('media/life/media.webm')}"></video>`;
  el = Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-id]')].map(n => [n.dataset.id!, n]));
  video = root.querySelector('video')!;
  life = el.life as HTMLCanvasElement;
  segments = [...root.querySelectorAll<SVGPathElement>('[data-id="segments"] path')];
  pluckDots = [...root.querySelectorAll<SVGCircleElement>('[data-id="plucks"] circle')];
  strip = [...root.querySelectorAll<SVGRectElement>('[data-id="strip"] rect')];
}

export async function render({ time: t, frame, fps, seekVideo }: FrameContext): Promise<void> {
  const kick = Math.exp(-since(kicks, t) * 9);
  const snare = since(snares, t);
  const low = band(analysis.low, frame);
  const section = sectionAt(t);
  const riser = section === 'build' && t >= 7 * BAR ? progress(t, 7 * BAR, DROP) : 0;
  // The ending eases until the last frame, so the picture never settles into a freeze.
  const ending = ease.inOutSine(progress(t, END, END + 2));

  // The disc: it breathes with the kick, tightens through the riser and lets go at the drop.
  const scale = (1 + 0.06 * kick) * (1 - 0.12 * ease.inCubic(riser)) * (1 - 0.3 * ending);
  for (const key of ['disc', 'rim'] as const) el[key]!.style.transform = `scale(${scale})`;
  el.rim!.style.transformOrigin = `${C.x}px ${C.y}px`;
  el.rim!.setAttribute('stroke-width', (2 + 10 * low).toFixed(2));
  el.rim!.setAttribute('opacity', String(0.35 + 0.65 * low));

  const intro = clamp(t / (2 * BAR));
  const spiral = el.spiral as HTMLImageElement;
  spiral.style.opacity = String(lerp(0.25, 1, intro) * (1 - progress(t, DROP - 0.05, DROP + 0.4)));
  spiral.style.transform = `rotate(${t * 9}deg) scale(${1.25 + 0.15 * low})`;
  spiral.style.filter = `saturate(${0.6 + 0.6 * intro}) brightness(${0.55 + 0.45 * intro + 0.4 * riser})`;

  if (t >= DROP - 0.05) {
    await seekVideo(video, clamp(t - DROP, 0, CLIP - 1 / fps));
    const ctx = life.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(video, 0, 0, 540, 540);
  }
  life.style.opacity = String(progress(t, DROP - 0.05, DROP + 0.4) * (1 - 0.6 * ending));
  life.style.filter = `brightness(${0.75 + 0.6 * low + 0.5 * kick})`;
  el.flash!.style.opacity = String(
    Math.exp(-Math.max(0, t - DROP) * 5) * (t >= DROP ? 0.9 : 0) + 0.6 * riser ** 3,
  );

  // Snares throw a ring outward.
  const ringAge = snare < 0.6 ? snare / 0.6 : 1;
  el.snare!.setAttribute('r', String(DISC * scale + 150 * ease.outCubic(ringAge)));
  el.snare!.setAttribute('stroke-width', String(6 * (1 - ringAge)));
  el.snare!.setAttribute('opacity', String(1 - ringAge));

  // Bars: finished bars stay lit, the current one fills with the beat.
  const position = t / BAR;
  segments.forEach((path, i) => {
    const filled = clamp(position - i);
    const current = i === Math.floor(position) && t < END;
    path.setAttribute('stroke', current ? '#f3efe6' : filled >= 1 ? '#ff4f8b' : '#3a3160');
    path.setAttribute('stroke-dasharray', current ? `${filled} 1` : '1 0');
    path.setAttribute('opacity', String(1 - 0.85 * ending));
  });
  el.segments!.style.transform = `rotate(${720 * ease.inCubic(riser)}deg)`;
  el.segments!.style.transformOrigin = `${C.x}px ${C.y}px`;

  // Plucks appear at their angle in the bar and their height in pitch, then fade.
  const recent = plucks.filter(n => n.time <= t && t - n.time < 1.6).slice(-MAX_PLUCKS);
  pluckDots.forEach((dot, i) => {
    const note = recent[i];
    if (!note) {
      dot.setAttribute('r', '0');
      return;
    }
    const age = (t - note.time) / 1.6;
    const angle = -Math.PI / 2 + ((note.time % BAR) / BAR) * Math.PI * 2;
    const radius = RING + 30 + (note.pitch! - 69) * 3 + 26 * ease.outCubic(age);
    dot.setAttribute('cx', (C.x + radius * Math.cos(angle)).toFixed(1));
    dot.setAttribute('cy', (C.y + radius * Math.sin(angle)).toFixed(1));
    dot.setAttribute('r', (9 * note.velocity * (1 - age) + 1).toFixed(2));
    dot.setAttribute('opacity', (1 - age).toFixed(3));
  });

  // The last two seconds of analyzed energy: low band up, mid band down.
  const left = 400;
  const width = S - 2 * left;
  strip.forEach((bar, i) => {
    const column = i % STRIP;
    const source = i < STRIP ? analysis.low : analysis.mid;
    const value = band(source, frame - (STRIP - 1 - column)) * (1 - ending);
    const h = 2 + 40 * value;
    bar.setAttribute('x', String(left + (column * width) / STRIP));
    bar.setAttribute('width', String(width / STRIP - 3));
    bar.setAttribute('y', String(i < STRIP ? 1008 - h : 1012));
    bar.setAttribute('height', String(h));
    bar.setAttribute('fill', i < STRIP ? '#ff4f8b' : '#5ee6eb');
    bar.setAttribute('opacity', String(0.35 + 0.65 * (column / STRIP)));
  });

  // Type.
  const bar = Math.min(BARS, Math.floor(position) + 1);
  const beat = Math.floor((t % BAR) / BEAT) + 1;
  el.counter!.innerHTML =
    t < END
      ? `Bar <b>${String(bar).padStart(2, '0')}</b> / 16 · beat <b>${beat}</b>`
      : 'Bar <b>16</b> / 16 · <b>end</b>';
  el.section!.innerHTML = `<b>${section}</b> · ${Math.round(t * fps)} f`;
  el.title!.style.opacity = String(1 - progress(t, 3, 4));
  el.title!.style.transform = `scale(${lerp(0.96, 1.02, progress(t, 0, 4))})`;
  el.outro!.style.opacity = String(ease.outCubic(progress(t, END + 0.3, END + 1.3)));
  el.outro!.style.transform = `scale(${lerp(1.04, 1, ending)})`;
}
