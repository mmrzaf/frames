# Motion toolkit

Optional pure TypeScript functions; no scene graph, component library, runtime scheduler or dependencies. Import from `@frame/motion` in browser production code. The renderer resolves this single alias with a standard import map. Ordinary local imports and raw browser APIs still work.

```ts
import { tween, ease, stagger, spring, random } from '@frame/motion';
import type { FrameContext } from '@frame/motion';

export function render({ root, time, width, height, seed }: FrameContext) {
  const x = tween(time, 0, 2, width * 0.15, width * 0.85, ease.inOutCubic);
  const r = 30 + 20 * spring(time - 0.3);
  const opacity = stagger(time, 0, 0, 0.4, 0.08);
  const hue = Math.floor(random(seed, 0) * 360);
  root.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%">
    <circle cx="${x}" cy="${height / 2}" r="${r}" opacity="${opacity}" fill="hsl(${hue} 70% 60%)"/>
  </svg>`;
}
```

For Node scripts and tests, import the actual `src/motion/index.ts` via an explicit relative path; the browser alias is not a Node package. The root tsconfig maps the alias for editor/TypeScript checks. Use `import type` for types. A production is not required to import any helper. Keep the toolkit small; do not add generic wrappers just to use it.

## Timing

Time arguments in this table accept either frame indices or seconds; use the same unit throughout a call. `ctx.time` is seconds and `ctx.frame` is the absolute zero-based frame index. Springs, shake and audio have specific units below.

| Helper                                          | Contract                                                                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clamp(x, min=0, max=1)`                        | Bound finite x; inverted bounds throw.                                                                                                                                                      |
| `lerp(a,b,t)`                                   | Linear interpolation, deliberately allows extrapolation.                                                                                                                                    |
| `progress(t,start,end)`                         | Normalized, clamped 0–1; a zero-duration interval is a step at end.                                                                                                                         |
| `tween(t,start,end,from,to,easing=ease.linear)` | Clamped time interpolation, eased value may overshoot.                                                                                                                                      |
| `keyframes(t, [{at,value,ease?}, ...])`         | Strictly increasing times; ease belongs to outgoing segment; hold first/last outside range.                                                                                                 |
| `stagger(t,index,start,duration,gap,easing?)`   | Per-item normalized progress; nonnegative integer index, positive duration, nonnegative gap.                                                                                                |
| `clip(t,start,duration)`                        | `{active,localTime,progress}`; active over half-open `[start,start+duration)`, local time and progress clamped.                                                                             |
| `fade(t,start,end,fadeIn=0,fadeOut=0,easing?)`  | Opacity 0 outside half-open interval; fades must fit and not overlap.                                                                                                                       |
| `crossfade(t,start,end,easing?)`                | `{outgoing,incoming}`; complementary weights in [0,1]. For two opaque DOM/SVG layers, keep the bottom layer opaque and animate the top opacity to avoid unintended background show-through. |

`ease`: `linear`, `inCubic`, `outCubic`, `inOutCubic`, `inOutSine`, `inExpo`, `outExpo`, `outBack`, `outElastic`, `outBounce`. Inputs clamp to 0–1; back and elastic intentionally overshoot. Pass your own `(t:number)=>number` when needed. Use `clamp()` on overshooting values before setting CSS opacity or other bounded properties.

`spring(elapsedSeconds,{mass=1,stiffness=170,damping=20,velocity=0}={})` solves the damped oscillator analytically from 0 toward 1. All three damping regimes are supported, initial velocity is units/sec, positive mass/stiffness, nonnegative damping. It returns 0 before start and may overshoot; zero damping never settles. It does not snap to 1 at a prescribed duration. Use `lerp(a,b,spring(...))` or a keyframe tween for exact deadlines. No integration or previous frame is required. Extreme floating-point parameters are not a supported physics simulation.

## Geometry and camera

`Vec2` is a readonly `[x,y]`; `Rect` is `{x,y,width,height}` with positive dimensions. `vec.add`, `sub`, `scale`, `length`, `distance`, `lerp`, `rotate` (radians), `normalize` (zero stays zero). `bezier(a,b,c,d,t)` returns a cubic Bézier point by parameter t, not constant-speed distance. `fitRect(source,target,'contain'|'cover'='contain')` returns centered, scaled bounds. Use a clip for cover overflow.

```ts
const camera = { center: [520, 300] as const, zoom: 1.4 };
const transform = cameraTransform(width, height, camera);
// SVG: <g transform="${transform}">...world content...</g>
// CSS: transform-origin: 0 0; transform: matrix(...)
```

`cameraMatrix(width,height,{center,zoom=1,rotation=0,offset=[0,0]})` returns `[a,b,c,d,e,f]`, the SVG/CSS affine matrix. World center maps to viewport center plus offset in pixels. Positive rotation is clockwise in screen coordinates, measured in radians. `cameraTransform` formats that matrix. `focusCamera(width,height,rect,padding=0)` fits a world rectangle to the viewport; animate center and zoom as ordinary numeric values. `shake(timeSeconds,seed,amplitude=10,frequency=8)` gives a continuous seeded offset in pixels; multiply by a fade for a temporary impact. No hidden camera state.

## Timeline

`timeline([{id, duration, overlap?}, ...])` lays scenes end to end in seconds; `overlap` starts a scene that many seconds before the previous one ends. It returns `{duration, scenes, at(time), get(id)}`. `at(time)` lists the scenes visible at `time` (two during an overlap, none at or past the end), each with local `time`, `progress` (0..1), `enter` (0..1 through its incoming overlap, else 1) and `exit` (0..1 through the next scene's overlap, else 0). Ids are typed from the specs, so `get('outro')` is checked.

```ts
const film = timeline([
  { id: 'title', duration: 3 },
  { id: 'chart', duration: 8, overlap: 0.6 },
  { id: 'outro', duration: 2, overlap: 0.4 },
]);
export function render(ctx: FrameContext) {
  for (const scene of film.at(ctx.time)) scenes[scene.id](ctx, scene); // opacity = enter * (1 - exit)
}
```

Set `durationFrames` to `Math.ceil(film.duration * fps)`. See [long-form](long-form.md).

## Randomness and text

- `noise(seed, x, y=0, z=0)` is smooth value noise in [-1, 1]: continuous in every coordinate, stable for a given seed. Feed it `time` for drift, position for texture, or both.
- `random(seed,index=0)` returns a stable value in [0,1). Both arguments are uint32. Indexed access is safe in any order; `rng(seed)` is a local sequential generator, so recreate it in each render or use it once in setup for immutable data. Not cryptographic.
- `graphemes(text)` returns Unicode grapheme clusters; `revealText(text,progress)` reveals a clamped proportion without splitting clusters. A reveal is not full multilingual layout; use native HTML/CSS for bidirectional shaping and complex scripts.
- `escapeHtml(text)` escapes text and quoted attribute characters, not arbitrary URLs, CSS or scripts. `wrapText(text,maxWidth,measure)` wraps with caller-supplied measurements (e.g. `s => canvas.measureText(s).width` after loading the font). Preserves explicit newlines; collapses other whitespace; splits long words by grapheme. A single grapheme wider than the limit is kept whole. No font sizing or hyphenation engine.

## Audio and context

`FrameContext` and `SetupContext` type what `render` and `setup` receive; use their `asset()` for production-local files and `seekVideo()` to show a video frame. `seconds(frame,fps)` converts units. `audioCue('assets/hit.wav', 30, 24, {gain:.5,fadeOut:.1})` returns an audio track with `start:1.25` seconds. Build track arrays in a Node script and write them to `audio.json`; the browser plays no sound. Other options (`trimStart`, `duration`, `fadeIn`, `fadeOut`) are seconds. Tracks are checked against their source files when rendering.

## Examples

[first-light](../examples/first-light/) uses easing and `stagger` in one file; [kinetic-type](../examples/kinetic-type/), [data-explainer](../examples/data-explainer/) and [long-form](../examples/long-form/) use `timeline`; [interface-demo](../examples/interface-demo/) and [illustrated-story](../examples/illustrated-story/) drive a camera with `keyframes` and `cameraTransform`; [illustrated-story](../examples/illustrated-story/) and [long-form](../examples/long-form/) use `noise` and `random`. Shared helper changes invalidate every cached render.
