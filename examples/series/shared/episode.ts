import {
  type ActiveScene,
  clamp,
  ease,
  type FrameContext,
  lerp,
  type SetupContext,
  timeline,
} from '@frame/motion';
import { type Answer, answer, endCard, question } from './components/cards.ts';
import { ident } from './components/ident.ts';
import type { Scene } from './components/scene.ts';
import { type Part, runningOrder } from './running-order.ts';
import { COLOR, CSS } from './style.ts';

export interface Plan<Id extends string> {
  number: number;
  title: string;
  question: string;
  /** The episode's own parts (from its film.ts), between the question and the answer. */
  body: readonly (Part & { id: Id })[];
  /** The scene drawn for each body part. */
  scenes: Record<Id, Scene>;
  answer: Answer;
  /** The line on the end card. */
  next: string;
}

/** setup() and render() for one episode: the series supplies the frame, the plan the content. */
export function episode<const Id extends string>(plan: Plan<Id>) {
  const film = timeline(runningOrder(plan.body));
  const scenes = new Map<string, Scene>([
    ['ident', ident(plan.number, plan.title)],
    ['question', question(plan.question)],
    ...plan.body.map(part => [part.id, plan.scenes[part.id]] as const),
    ['answer', answer(plan.answer)],
    ['end', endCard(plan.next)],
  ]);
  const layers = new Map<string, HTMLElement>();
  let ruler: HTMLElement;
  return {
    setup({ root }: SetupContext): void {
      root.innerHTML = `<style>${CSS}</style><div class="frame"></div>`;
      const frame = root.querySelector<HTMLElement>('.frame')!;
      for (const [id, scene] of scenes) {
        const layer = document.createElement('div');
        layer.className = 'scene';
        frame.append(layer);
        scene.build(layer);
        layers.set(id, layer);
      }
      // The series' progress bar is a ruler along the bottom edge.
      frame.insertAdjacentHTML(
        'beforeend',
        `<div style="position:absolute;left:0;right:0;bottom:0;height:8px;background:${COLOR.panel}">
           <b style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,${COLOR.amber} 0 2px,transparent 2px 32px);transform-origin:0 0"></b></div>`,
      );
      ruler = frame.querySelector('b')!;
    },
    render({ time }: FrameContext): void {
      const active: ActiveScene[] = film.at(Math.min(time, film.duration - 1e-6));
      for (const [id, layer] of layers) layer.style.display = active.some(s => s.id === id) ? '' : 'none';
      for (const [order, scene] of active.entries()) {
        const layer = layers.get(scene.id)!;
        // Parts pass through the background: the outgoing one fades out over the first 55% of the
        // overlap and the incoming one in over the last 55%, so the two cards' text meets only
        // faintly, and the frame is never empty. A slow push through every part keeps the frame
        // alive while a card or caption holds.
        const enter = ease.outCubic(clamp((scene.enter - 0.45) / 0.55));
        layer.style.zIndex = String(order);
        layer.style.opacity = String(enter * (1 - ease.inCubic(clamp(scene.exit / 0.55))));
        layer.style.transform = `translateX(${lerp(24, 0, enter)}px) scale(${lerp(1, 1.035, scene.progress)})`;
        scenes.get(scene.id)!.draw(scene);
      }
      ruler.style.transform = `scaleX(${Math.min(1, time / film.duration)})`;
    },
  };
}
