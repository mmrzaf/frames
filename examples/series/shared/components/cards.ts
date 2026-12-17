import { clamp, ease, escapeHtml, lerp, stagger } from '@frame/motion';
import { COLOR } from '../style.ts';
import { ruler } from './ident.ts';
import type { Scene } from './scene.ts';

/** The episode's question, set large and revealed word by word. */
export function question(text: string): Scene {
  let words: HTMLElement[] = [];
  let kicker: HTMLElement;
  return {
    build(layer) {
      layer.innerHTML = `
        <div class="kicker" style="position:absolute;left:120px;top:200px">The question</div>
        <div class="display" style="position:absolute;left:120px;right:160px;top:248px;font-size:76px">
          ${text
            .split(' ')
            .map(w => `<span style="display:inline-block;margin-right:0.24em">${escapeHtml(w)}</span>`)
            .join('')}</div>`;
      kicker = layer.querySelector<HTMLElement>('.kicker')!;
      words = [...layer.querySelectorAll<HTMLElement>('span')];
    },
    draw({ time }) {
      kicker.style.opacity = String(clamp(time / 0.4));
      for (const [i, word] of words.entries()) {
        const t = stagger(time, i, 0.2, 0.45, 0.09, ease.outCubic);
        word.style.opacity = String(t);
        word.style.transform = `translateY(${(1 - t) * 28}px)`;
      }
    },
  };
}

export interface Answer {
  /** The figure, counted up to as the card opens. */
  value: number;
  decimals: number;
  unit: string;
  /** The arithmetic behind it, in small type. */
  working: string;
}

/** The answer: one number counted up, its unit, and the working underneath. */
export function answer({ value, decimals, unit, working }: Answer): Scene {
  let figure: HTMLElement;
  let label: HTMLElement;
  let note: HTMLElement;
  let rule: HTMLElement;
  return {
    build(layer) {
      layer.innerHTML = `
        <div class="kicker" style="position:absolute;left:120px;top:170px">The answer</div>
        <div class="display mono" style="position:absolute;left:112px;top:204px;font-size:200px;color:${COLOR.amber}"></div>
        <div class="display" style="position:absolute;left:120px;top:440px;font-size:48px"></div>
        <div style="position:absolute;left:120px;top:520px;height:2px;width:620px;background:${COLOR.line};transform-origin:0 0"></div>
        <div class="mono" style="position:absolute;left:120px;top:540px;font-size:22px;color:${COLOR.muted}"></div>`;
      [, figure, label, rule, note] = [...layer.children] as HTMLElement[] as [
        HTMLElement,
        HTMLElement,
        HTMLElement,
        HTMLElement,
        HTMLElement,
      ];
      label.textContent = unit;
      note.textContent = working;
    },
    draw({ time }) {
      const count = ease.outCubic(clamp((time - 0.2) / 1.4));
      figure.textContent = lerp(0, value, count).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      const l = ease.outCubic(clamp((time - 0.9) / 0.5));
      label.style.opacity = String(l);
      label.style.transform = `translateY(${(1 - l) * 16}px)`;
      rule.style.transform = `scaleX(${ease.inOutCubic(clamp((time - 1.4) / 0.7))})`;
      note.style.opacity = String(clamp((time - 1.9) / 0.5));
    },
  };
}

/** The closing card: the wordmark on the ident's ruler, and what comes next in the series. */
export function endCard(next: string): Scene {
  let parts: (HTMLElement | SVGElement)[] = [];
  return {
    build(layer) {
      layer.innerHTML = `
        ${ruler(400)}
        <div class="display" style="position:absolute;left:0;right:0;top:268px;text-align:center;font-size:88px;letter-spacing:0.14em">MEASURE</div>
        <div class="kicker" style="position:absolute;left:0;right:0;top:440px;text-align:center">${escapeHtml(next)}</div>`;
      // Wordmark, then ruler, then the line underneath.
      const [rule, word, line] = [...layer.children] as (HTMLElement | SVGElement)[];
      parts = [word!, rule!, line!];
    },
    draw({ time }) {
      for (const [i, part] of parts.entries()) {
        const t = stagger(time, i, 0.1, 0.6, 0.25, ease.outCubic);
        part.style.opacity = String(t);
        part.style.transform = `translateY(${(1 - t) * 18}px)`;
      }
    },
  };
}
