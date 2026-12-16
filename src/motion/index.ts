// @frame/motion: optional, dependency-free helpers for frame-derived animation. Every function is
// pure: the same arguments give the same result in any order, so any frame can be rendered alone.
export { type Camera, cameraMatrix, cameraTransform, focusCamera, shake } from './camera.ts';
export { type AudioTrack, audioCue, type FrameContext, type SetupContext, seconds } from './context.ts';
export { bezier, fitRect, type Rect, type Vec2, vec } from './geometry.ts';
export { noise, random, rng } from './random.ts';
export { type SpringOptions, spring } from './spring.ts';
export { escapeHtml, graphemes, revealText, wrapText } from './text.ts';
export { type ActiveScene, type Placement, type SceneSpec, type Timeline, timeline } from './timeline.ts';
export {
  clamp,
  clip,
  crossfade,
  type Ease,
  ease,
  fade,
  type Keyframe,
  keyframes,
  lerp,
  progress,
  stagger,
  tween,
} from './timing.ts';
