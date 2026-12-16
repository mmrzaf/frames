import type { ActiveScene, FrameContext, SetupContext } from '@frame/motion';
import { clamp, ease, lerp, progress, stagger, timeline } from '@frame/motion';

// Kinetic typography on a beat grid. Every cue is a beat number, so the piece can be re-timed by
// changing BPM, and each card animates from its own local time.

const BPM = 120;
const BEAT = 60 / BPM;
const beats = (n: number) => n * BEAT;

const film = timeline([
  { id: 'small', duration: beats(4) },
  { id: 'steps', duration: beats(4), overlap: beats(0.5) },
  { id: 'taken', duration: beats(5), overlap: beats(0.5) },
  { id: 'count', duration: beats(5) },
  { id: 'become', duration: beats(3) },
  { id: 'long', duration: beats(3) },
]);
type Card = (typeof film.scenes)[number]['id'];

const INK = '#111014';
const PAPER = '#f3efe6';
const ACCENT = '#ff4d2e';
const COOL = '#2e5bff';

const CSS = `
  @font-face { font-family: Display; font-weight: 900; src: url(/assets/fonts/InterDisplay-Black.woff2); }
  @font-face { font-family: Display; font-weight: 500; src: url(/assets/fonts/InterDisplay-Medium.woff2); }
  @font-face { font-family: Display; font-weight: 300; src: url(/assets/fonts/InterDisplay-Light.woff2); }
  @font-face { font-family: Mono; font-weight: 700; src: url(/assets/fonts/JetBrainsMono-Bold.woff2); }
  .card { position: absolute; inset: 0; overflow: hidden; font-family: Display; }
  .mask { position: absolute; overflow: hidden; }
  .mask > span { display: block; padding-bottom: 0.14em; }
  .huge { font-weight: 900; line-height: 0.82; letter-spacing: -0.045em; }
  .label { font-weight: 500; font-size: 44px; letter-spacing: 0.02em; }
  .grid { position: absolute; inset: 0; background-image: linear-gradient(90deg, #0000000f 1px, transparent 1px);
          background-size: 135px 100%; }
`;

const cards = {} as Record<Card, HTMLElement>;
const parts = new Map<string, HTMLElement>();
const part = (key: string) => parts.get(key)!;

export function setup({ root }: SetupContext): void {
  root.innerHTML = `<style>${CSS}</style>
    <div class="card" data-card="small" style="background:${PAPER};color:${INK}">
      <div class="grid"></div>
      <div class="mask" style="left:60px;top:470px"><span class="huge" data-part="small" style="font-size:268px;transform-origin:0 100%">SMALL</span></div>
      <div class="label" data-part="small-label" style="position:absolute;left:66px;top:780px">1 — a beginning</div>
    </div>
    <div class="card" data-card="steps" style="background:${INK};color:${PAPER}">
      ${[0, 1, 2, 3]
        .map(
          i => `<div class="mask" style="left:60px;top:${170 + i * 250}px">
            <span class="huge" data-part="steps-${i}" style="font-size:250px;color:${i === 3 ? ACCENT : PAPER}">steps</span></div>`,
        )
        .join('')}
    </div>
    <div class="card" data-card="taken" style="background:${ACCENT};color:${INK}">
      ${['taken', 'every', 'single', 'day']
        .map(
          (
            w,
            i,
          ) => `<div class="mask" style="left:0;right:0;top:${200 + i * 235}px;text-align:${i % 2 ? 'right' : 'left'};padding:0 60px">
            <span class="huge" data-part="taken-${i}" style="font-size:240px">${w}</span></div>`,
        )
        .join('')}
    </div>
    <div class="card" data-card="count" style="background:${PAPER};color:${INK}">
      <div data-part="count-number" style="position:absolute;left:0;right:0;top:360px;text-align:center;font:700 330px/1 Mono;letter-spacing:-0.06em;font-variant-numeric:tabular-nums">0</div>
      <div data-part="count-bar" style="position:absolute;left:90px;top:760px;height:24px;width:900px;background:${INK};transform-origin:0 50%"></div>
      <div class="label" data-part="count-label" style="position:absolute;left:90px;top:820px">days, one after another</div>
    </div>
    <div class="card" data-card="become" style="background:${COOL};color:${PAPER}">
      <div data-part="become" style="position:absolute;left:0;right:0;top:560px;text-align:center;font-weight:300;font-size:190px;white-space:nowrap">become</div>
    </div>
    <div class="card" data-card="long" style="background:${INK};color:${PAPER}">
      <div class="label" data-part="long-a" style="position:absolute;left:90px;top:470px;font-size:64px">a</div>
      <div data-part="long" style="position:absolute;left:90px;top:560px;font-weight:900;font-size:300px;line-height:1;transform-origin:0 50%;white-space:nowrap">long</div>
      <div class="label" data-part="long-way" style="position:absolute;right:90px;top:930px;font-size:64px;color:${ACCENT}">way.</div>
    </div>`;
  for (const el of root.querySelectorAll<HTMLElement>('[data-card]')) cards[el.dataset.card as Card] = el;
  for (const el of root.querySelectorAll<HTMLElement>('[data-part]')) parts.set(el.dataset.part!, el);
}

/** Rise out of a mask: 0 hidden below, 1 in place. */
const rise = (el: HTMLElement, p: number) => {
  el.style.transform = `translateY(${(1 - p) * 105}%)`;
};

const animate: Record<Card, (s: ActiveScene<Card>) => void> = {
  small(s) {
    rise(part('small'), ease.outExpo(progress(s.time, 0, beats(1))));
    const label = progress(s.time, beats(1), beats(1.5));
    part('small-label').style.opacity = String(label);
  },
  steps(s) {
    // One word per half beat, each landing with a short overshoot.
    for (let i = 0; i < 4; i++)
      rise(part(`steps-${i}`), stagger(s.time, i, beats(0.5), beats(0.5), beats(0.5), ease.outBack));
  },
  taken(s) {
    for (let i = 0; i < 4; i++) {
      const p = stagger(s.time, i, beats(0.5), beats(0.75), beats(0.75), ease.outExpo);
      const el = part(`taken-${i}`);
      el.style.transform = `translateX(${(1 - p) * (i % 2 ? 110 : -110)}%)`;
    }
  },
  count(s) {
    // Counts to 365 on an ease, so the digits slow into place.
    const p = ease.outCubic(progress(s.time, 0, beats(3.5)));
    part('count-number').textContent = String(Math.round(365 * p));
    part('count-bar').style.transform = `scaleX(${p})`;
    part('count-label').style.opacity = String(progress(s.time, beats(1), beats(2)));
  },
  become(s) {
    const p = ease.outCubic(progress(s.time, 0, beats(2.5)));
    const el = part('become');
    el.style.letterSpacing = `${lerp(-0.08, 0.35, p)}em`;
    el.style.opacity = String(clamp(p * 3));
  },
  long(s) {
    part('long-a').style.opacity = String(progress(s.time, 0, beats(0.5)));
    // "long" stretches across the frame; the overshoot makes the stretch feel elastic.
    const stretch = ease.outBack(progress(s.time, beats(0.25), beats(1.75)));
    part('long').style.transform = `scaleX(${lerp(0.4, 1.3, stretch)})`;
    const way = ease.outExpo(progress(s.time, beats(1.5), beats(2.25)));
    part('long-way').style.transform = `translateY(${(1 - way) * 60}px)`;
    part('long-way').style.opacity = String(way);
  },
};

export function render({ time }: FrameContext): void {
  const active = film.at(Math.min(time, film.duration - 1e-6));
  for (const [id, card] of Object.entries(cards))
    card.style.display = active.some(s => s.id === id) ? '' : 'none';
  for (const [order, scene] of active.entries()) {
    const card = cards[scene.id];
    card.style.zIndex = String(order);
    // Every card pushes in slowly, so reading holds never freeze.
    card.style.transform = `scale(${lerp(1, 1.05, scene.progress)})`;
    // An incoming card wipes in from below during its overlap.
    card.style.clipPath = scene.enter < 1 ? `inset(${(1 - ease.inOutCubic(scene.enter)) * 100}% 0 0 0)` : '';
    animate[scene.id](scene);
  }
}
