import type { ActiveScene, FrameContext, SetupContext } from '@frame/motion';
import { ease, lerp, timeline } from '@frame/motion';
import { FILM } from './film.ts';
import * as crumb from './scenes/crumb.ts';
import * as fermentation from './scenes/fermentation.ts';
import * as gluten from './scenes/gluten.ts';
import * as ingredients from './scenes/ingredients.ts';
import * as outro from './scenes/outro.ts';
import * as oven from './scenes/oven.ts';
import * as title from './scenes/title.ts';
import { COLOR, CSS } from './style.ts';

// Dispatch only: build every scene's layer once, then per frame show the active scenes, cross
// them over, and advance the progress bar. Scenes see only their own local time.

interface Scene {
  build(layer: HTMLElement): void;
  draw(scene: ActiveScene): void;
}

const SCENES = { title, ingredients, gluten, fermentation, oven, crumb, outro } satisfies Record<
  (typeof FILM)[number]['id'],
  Scene
>;
type Id = keyof typeof SCENES;

const film = timeline<Id>(FILM);
const layers = new Map<Id, HTMLElement>();
let bar: HTMLElement;

export function setup({ root }: SetupContext): void {
  root.innerHTML = `<style>${CSS}</style><div class="frame"></div>`;
  const frame = root.querySelector<HTMLElement>('.frame')!;
  for (const [id, scene] of Object.entries(SCENES) as [Id, Scene][]) {
    const layer = document.createElement('div');
    layer.className = 'scene';
    frame.append(layer);
    scene.build(layer);
    layers.set(id, layer);
  }
  // The progress bar: a thin line along the top with a notch at every chapter.
  const notches = film.scenes
    .slice(1, -1)
    .map(
      s =>
        `<i style="position:absolute;left:${(s.start / film.duration) * 100}%;top:0;width:2px;height:6px;background:${COLOR.paper}"></i>`,
    )
    .join('');
  frame.insertAdjacentHTML(
    'beforeend',
    `<div style="position:absolute;left:0;right:0;top:0;height:6px;background:${COLOR.line}"><b style="position:absolute;inset:0;background:${COLOR.accent};transform-origin:0 0"></b>${notches}</div>`,
  );
  bar = frame.querySelector('b')!;
}

export function render({ time }: FrameContext): void {
  const active = film.at(Math.min(time, film.duration - 1e-6));
  for (const [id, layer] of layers) layer.style.display = active.some(s => s.id === id) ? '' : 'none';
  for (const [order, scene] of active.entries()) {
    const layer = layers.get(scene.id)!;
    const enter = ease.inOutCubic(scene.enter);
    layer.style.zIndex = String(order);
    layer.style.opacity = String(enter);
    layer.style.background = COLOR.paper;
    // A slow push across every scene keeps the frame alive through the holds that let captions read.
    layer.style.transform = `translateY(${lerp(24, 0, enter)}px) scale(${lerp(1, 1.03, scene.progress)})`;
    SCENES[scene.id].draw(scene);
  }
  bar.style.transform = `scaleX(${Math.min(1, time / film.duration)})`;
}
