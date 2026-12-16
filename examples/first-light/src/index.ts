import type { FrameContext, SetupContext } from '@frame/motion';
import { clamp, ease, graphemes, lerp, progress, stagger, tween } from '@frame/motion';

// The whole render contract in one file: build the scene once in setup(), then set every
// moving property from `time` in render(). Nothing depends on the previous frame.

const TITLE = 'First light';
const SUBTITLE = 'A four-second sunrise, drawn from time alone';

// Sky colors at night (t = 0) and at dawn (t = 1), top to bottom.
const NIGHT = ['#070b1a', '#111a38', '#28284f'];
const DAWN = ['#1b2550', '#c0607a', '#ffc58a'];

let sky: HTMLElement;
let sun: HTMLElement;
let glow: HTMLElement;
let horizon: HTMLElement;
let ground: HTMLElement;
let reflection: HTMLElement;
let letters: HTMLElement[];
let subtitle: HTMLElement;
let title: HTMLElement;

export function setup({ root }: SetupContext): void {
  root.innerHTML = `
    <style>
      @font-face { font-family: Display; font-weight: 300; src: url(/assets/fonts/InterDisplay-Light.woff2); }
      @font-face { font-family: Display; font-weight: 500; src: url(/assets/fonts/InterDisplay-Medium.woff2); }
      @font-face { font-family: Text; font-weight: 500; src: url(/assets/fonts/Inter-Medium.woff2); }
      .layer { position: absolute; inset: 0; }
      .sun { position: absolute; left: 50%; width: 180px; height: 180px; margin-left: -90px; border-radius: 50%;
             background: radial-gradient(circle, #fff6e0 0 55%, #ffd9a0 70%, #ffb46a00 72%); }
      .glow { position: absolute; left: 50%; top: 780px; width: 1600px; height: 900px; margin: -450px 0 0 -800px;
              background: radial-gradient(closest-side, #ffcf9a 0%, #ff9a7a55 40%, #ff9a7a00 100%); }
      .ground { position: absolute; left: 0; right: 0; top: 780px; bottom: 0; }
      .reflection { position: absolute; left: 50%; top: 780px; width: 260px; height: 220px; margin-left: -130px;
                    background: radial-gradient(50% 100% at 50% 0%, #ffd9a0, #ffd9a000); filter: blur(10px); }
      .horizon { position: absolute; left: 0; right: 0; top: 779px; height: 2px; background: #ffe2b8; transform-origin: 50% 50%; }
      .title { position: absolute; left: 0; right: 0; top: 300px; text-align: center; font: 300 168px/1 Display;
               letter-spacing: -0.02em; color: #fff8ee; }
      .title span { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: 0.12em; }
      .title i { display: inline-block; font-style: normal; white-space: pre; }
      .subtitle { position: absolute; left: 0; right: 0; top: 510px; text-align: center; font: 500 34px/1 Text;
                  letter-spacing: 0.04em; color: #ffe9d4; }
    </style>
    <div class="layer sky"></div>
    <div class="glow"></div>
    <div class="sun"></div>
    <div class="ground"></div>
    <div class="reflection"></div>
    <div class="horizon"></div>
    <div class="title">${graphemes(TITLE)
      .map(g => `<span><i>${g}</i></span>`)
      .join('')}</div>
    <div class="subtitle">${SUBTITLE}</div>`;
  sky = root.querySelector('.sky')!;
  sun = root.querySelector('.sun')!;
  glow = root.querySelector('.glow')!;
  horizon = root.querySelector('.horizon')!;
  ground = root.querySelector('.ground')!;
  reflection = root.querySelector('.reflection')!;
  letters = [...root.querySelectorAll<HTMLElement>('.title i')];
  subtitle = root.querySelector('.subtitle')!;
  title = root.querySelector('.title')!;
}

/** Blend two #rrggbb colors. */
function mix(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const rgb = [0, 1, 2].map(i => Math.round(lerp(channel(a, i), channel(b, i), t)));
  return `rgb(${rgb.join(' ')})`;
}

export function render({ time }: FrameContext): void {
  // Dawn arrives over the whole piece, slowly at first, so the last frames still move.
  const dawn = progress(time, 0, 4);
  const warm = ease.inOutSine(dawn);
  sky.style.background = `linear-gradient(${NIGHT.map((c, i) => mix(c, DAWN[i]!, warm)).join(', ')})`;

  // The sun climbs to half above the horizon (y 780); the glow and its reflection grow with it.
  const rise = ease.outCubic(progress(time, 0.3, 4));
  sun.style.top = `${lerp(820, 690, rise)}px`;
  reflection.style.opacity = String(0.4 * rise);
  ground.style.background = `linear-gradient(${mix('#0d0e1e', '#4a3346', warm)}, #06070e 70%)`;
  glow.style.opacity = String(0.15 + 0.85 * warm);
  glow.style.transform = `scale(${lerp(0.6, 1, rise)})`;

  // The horizon line draws outward from the center.
  horizon.style.transform = `scaleX(${tween(time, 0.1, 1.4, 0, 1, ease.inOutCubic)})`;
  horizon.style.opacity = String(lerp(0.9, 0.35, warm));

  // The title tightens slowly throughout; letters rise out of their own clipping boxes.
  title.style.letterSpacing = `${lerp(0.01, -0.025, ease.outCubic(progress(time, 0.9, 4)))}em`;
  for (const [i, letter] of letters.entries()) {
    const p = stagger(time, i, 0.9, 0.7, 0.05, ease.outCubic);
    letter.style.transform = `translateY(${(1 - p) * 110}%)`;
  }

  const sub = ease.outCubic(progress(time, 1.9, 2.7));
  subtitle.style.opacity = String(clamp(sub));
  subtitle.style.transform = `translateY(${(1 - sub) * 18}px)`;
}
