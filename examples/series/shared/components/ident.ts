import { clamp, ease, escapeHtml, stagger } from '@frame/motion';
import { COLOR } from '../style.ts';
import type { Scene } from './scene.ts';

const WORD = 'MEASURE';

/** The series' ruler: 41 ticks from x 240 to 1040 above a baseline at `y`, as SVG. */
export function ruler(y: number): string {
  const ticks = Array.from({ length: 41 }, (_, i) => {
    const x = 240 + i * 20;
    const h = i % 10 === 0 ? 34 : i % 5 === 0 ? 22 : 12;
    return `<line class="tick" x1="${x}" x2="${x}" y1="${y}" y2="${y - h}" stroke="${COLOR.amber}" stroke-width="2"/>`;
  }).join('');
  return `<svg width="1280" height="720" style="position:absolute;inset:0">${ticks}
    <line x1="240" x2="1040" y1="${y}" y2="${y}" stroke="${COLOR.line}" stroke-width="2"/></svg>`;
}

/** The series ident: a ruler draws itself, the wordmark rises letter by letter, the episode slate settles. */
export function ident(episode: number, title: string): Scene {
  let ticks: SVGLineElement[] = [];
  let letters: HTMLElement[] = [];
  let slate: HTMLElement;
  return {
    build(layer) {
      layer.innerHTML = `${ruler(430)}
        <div class="display" style="position:absolute;left:0;right:0;top:250px;text-align:center;font-size:120px;letter-spacing:0.14em">
          ${[...WORD].map(c => `<span style="display:inline-block">${c}</span>`).join('')}</div>
        <div class="kicker" style="position:absolute;left:0;right:0;top:470px;text-align:center">
          Episode ${String(episode).padStart(2, '0')} · ${escapeHtml(title)}</div>`;
      ticks = [...layer.querySelectorAll<SVGLineElement>('.tick')];
      letters = [...layer.querySelectorAll<HTMLElement>('span')];
      slate = layer.querySelector<HTMLElement>('.kicker')!;
    },
    draw({ time }) {
      for (const [i, tick] of ticks.entries()) tick.style.opacity = String(clamp((time - i * 0.018) / 0.12));
      for (const [i, letter] of letters.entries()) {
        const rise = stagger(time, i, 0.08, 0.5, 0.06, ease.outBack);
        letter.style.opacity = String(clamp(rise * 1.4));
        letter.style.transform = `translateY(${(1 - rise) * 60}px)`;
      }
      const s = ease.outCubic(clamp((time - 1.1) / 0.6));
      slate.style.opacity = String(s);
      slate.style.transform = `translateY(${(1 - s) * 12}px)`;
    },
  };
}
