import { clamp, finite, positive } from './timing.ts';

/** A scene by length. `overlap` makes it start that many seconds before the previous one ends. */
export interface SceneSpec<Id extends string = string> {
  id: Id;
  duration: number;
  overlap?: number;
}

export interface Placement<Id extends string = string> {
  id: Id;
  index: number;
  start: number;
  end: number;
  duration: number;
}

export interface ActiveScene<Id extends string = string> extends Placement<Id> {
  /** Seconds since this scene started. */
  time: number;
  /** 0..1 through the scene. */
  progress: number;
  /** 0..1 through this scene's incoming overlap; 1 once fully in (and for scenes without overlap). */
  enter: number;
  /** 0..1 through the next scene's overlap; 0 until the next scene starts. */
  exit: number;
}

export interface Timeline<Id extends string = string> {
  duration: number;
  scenes: readonly Placement<Id>[];
  /** Scenes visible at `time`, in order; two during an overlap, none past the end. */
  at(time: number): ActiveScene<Id>[];
  get(id: Id): Placement<Id>;
}

/**
 * Lay scenes end to end on one timeline (seconds). This is the backbone of a longer video:
 * each scene renders from its own local time, and the timeline alone decides when it plays.
 */
export function timeline<const Id extends string>(specs: readonly SceneSpec<Id>[]): Timeline<Id> {
  if (!specs.length) throw new RangeError('timeline needs at least one scene');
  const scenes: Placement<Id>[] = [];
  const overlaps: number[] = [];
  const seen = new Set<string>();
  let cursor = 0;
  for (const [index, spec] of specs.entries()) {
    if (seen.has(spec.id)) throw new RangeError(`duplicate scene id "${spec.id}"`);
    seen.add(spec.id);
    const duration = positive(spec.duration, `${spec.id} duration`);
    const overlap = finite(spec.overlap ?? 0, `${spec.id} overlap`);
    const previous = scenes.at(-1);
    if (
      overlap < 0 ||
      (index === 0 && overlap > 0) ||
      (previous && overlap > Math.min(previous.duration, duration))
    )
      throw new RangeError(`invalid overlap for "${spec.id}"`);
    const start = cursor - overlap;
    scenes.push({ id: spec.id, index, start, end: start + duration, duration });
    overlaps.push(overlap);
    cursor = start + duration;
  }
  const byId = new Map(scenes.map(s => [s.id, s]));
  return {
    duration: cursor,
    scenes,
    at(time) {
      finite(time, 'time');
      return scenes
        .filter(s => time >= s.start && time < s.end)
        .map(s => {
          const local = time - s.start;
          const incoming = overlaps[s.index]!;
          const outgoing = overlaps[s.index + 1] ?? 0;
          return {
            ...s,
            time: local,
            progress: local / s.duration,
            enter: incoming ? clamp(local / incoming) : 1,
            exit: outgoing ? clamp((local - (s.duration - outgoing)) / outgoing) : 0,
          };
        });
    },
    get(id) {
      const scene = byId.get(id);
      if (!scene) throw new RangeError(`no scene "${id}"`);
      return scene;
    },
  };
}
