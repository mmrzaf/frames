import type { ActiveScene } from '@frame/motion';

/** One part of an episode: built once into its own layer, drawn from its own local time. */
export interface Scene {
  build(layer: HTMLElement): void;
  draw(scene: ActiveScene): void;
}

/** A caption line shown from `at` seconds of its scene. */
export interface Cue {
  at: number;
  text: string;
}
