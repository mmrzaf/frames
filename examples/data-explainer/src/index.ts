import type { ActiveScene, FrameContext, SetupContext } from '@frame/motion';
import { ease, lerp, timeline } from '@frame/motion';
import * as rainfall from './scenes/rainfall.ts';
import * as reservoir from './scenes/reservoir.ts';
import * as takeaway from './scenes/takeaway.ts';
import * as title from './scenes/title.ts';
import * as uses from './scenes/uses.ts';
import { CSS } from './style.ts';

// The film is a list of scenes; each scene module builds its own layer once and draws from its
// local time. This file only decides which layers are visible and how they cross over.

interface Scene {
  build(layer: HTMLElement): void;
  draw(scene: ActiveScene): void;
}

const SCENES = { title, rainfall, reservoir, uses, takeaway } satisfies Record<string, Scene>;
type Id = keyof typeof SCENES;

export const film = timeline<Id>([
  { id: 'title', duration: 4.5 },
  { id: 'rainfall', duration: 11, overlap: 0.6 },
  { id: 'reservoir', duration: 9, overlap: 0.6 },
  { id: 'uses', duration: 10, overlap: 0.6 },
  { id: 'takeaway', duration: 5.5, overlap: 0.6 },
]);

const layers = new Map<Id, HTMLElement>();

export function setup({ root }: SetupContext): void {
  root.innerHTML = `<style>${CSS}</style>`;
  for (const [id, scene] of Object.entries(SCENES) as [Id, Scene][]) {
    const layer = document.createElement('div');
    layer.className = 'scene';
    root.append(layer);
    scene.build(layer);
    layers.set(id, layer);
  }
}

export function render({ time }: FrameContext): void {
  const active = film.at(Math.min(time, film.duration - 1e-6));
  for (const [id, layer] of layers) layer.style.display = active.some(s => s.id === id) ? '' : 'none';
  for (const [order, scene] of active.entries()) {
    const layer = layers.get(scene.id)!;
    // Cross over: the incoming scene slides up a little and fades in above the outgoing one.
    const enter = ease.inOutCubic(scene.enter);
    layer.style.zIndex = String(order);
    layer.style.opacity = String(enter);
    layer.style.transform = `translateY(${lerp(40, 0, enter)}px) scale(${lerp(1, 1.03, scene.progress)})`;
    SCENES[scene.id].draw(scene);
  }
}
