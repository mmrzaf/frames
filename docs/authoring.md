# Authoring

A production is an ordinary browser page drawn at explicit frames. Use whatever HTML, CSS, SVG, Canvas or WebGL suits the piece; Frame imposes no style, scene graph or UI library.

## Layout

```
videos/<id>/
  video.json      size, frame rate, length, seed (authoritative)
  audio.json      optional sound tracks (audio-media.md)
  brief.md        optional working notes
  src/index.ts    entry: exports render(), optionally setup()
  src/**          your other modules, imported with explicit ./x.ts paths
  assets/**       images, fonts, video, sound, data
  build/          generated; safe to delete with `frame clean <id>`
```

`video.json`:

```json
{
  "schemaVersion": 1,
  "title": "Launch",
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "durationFrames": 240,
  "seed": 1
}
```

Width and height are even (H.264 needs it), at most 8192. `fps` is an integer up to 120. Duration in seconds is `durationFrames / fps`.

## The contract

```ts
import type { FrameContext, SetupContext } from '@frame/motion';

let title: HTMLElement;

export function setup({ root }: SetupContext) {
  // once per browser, before any frame
  root.innerHTML = '<h1>Launch</h1>';
  title = root.querySelector('h1')!;
}

export function render({ time }: FrameContext) {
  // every frame; may be async
  title.style.opacity = String(Math.min(1, time / 0.5));
}
```

`FrameContext` has `root`, `frame` (zero-based), `time` (`frame / fps`), `fps`, `durationFrames`, `width`, `height`, `seed`, `asset(path)` and `seekVideo(video, seconds)`. `SetupContext` is the same without `frame` and `time`. `root` is `width × height` logical pixels, clipped, black underneath.

Modules are TypeScript with erasable syntax only (no `enum`, `namespace` or parameter properties), loaded natively without a bundler. Import local files with explicit extensions. `@frame/motion` resolves through an import map. npm packages are not resolved: copy a browser-ready ES module into `src/` and keep its license beside it.

## Determinism

A frame must look the same however it was reached. Renders run several browsers at once, each taking a different slice of frames, and `still` jumps straight to a frame. Treat `render` as a function of `frame`/`time`:

- Set every visible property in every frame. Persistent elements made in `setup` are fine; state carried over from the previous frame is not.
- Use `random(seed, index)` or `rng(seed)` from `@frame/motion` for chosen randomness, and `noise(seed, x)` for smooth variation.
- `Math.random`, `Date`, `performance.now` and the timestamp given to `requestAnimationFrame` callbacks are made safe anyway: randomness is seeded per frame, and the clocks read the frame time from 2000-01-01. Code that uses them stays reproducible, but cannot carry state between frames.
- CSS animations are paused, transitions are off, and the page's animation clock is stopped, so `element.animate()` holds its first frame unless you set the animation's `currentTime` from `time` in every frame. Derive motion from `time`. Simulations (physics, particles) must be computed from time zero or in closed form, never stepped across calls.
- Timers (`setTimeout`, `setInterval`) run in wall-clock time and `crypto` randomness is not seeded: never let them decide what a frame shows.
- Await anything asynchronous inside `render`. Frame waits for fonts, the decode of every `<img>` on screen, pending requests and one animation frame before capturing; a broken image on screen fails the frame.

Pixels are reproducible on the same host and toolchain, not bit-identical across machines with other fonts, browser builds or GPUs.

## Assets and fonts

`asset('images/sky.png')` returns the URL of `assets/images/sky.png`; CSS can use `/assets/...` directly. Only the production's own `src/` and `assets/` are served, plus the `shared/` folder beside it ([series](series.md)). Remote URLs are blocked, and a missing file fails the render.

System fonts differ between hosts. For anything that must look the same elsewhere, put the font files (with their license) in `assets/fonts/` and load them with `@font-face`:

```css
@font-face {
  font-family: Display;
  src: url(/assets/fonts/Display.woff2);
  font-weight: 100 900;
}
```

Frame waits for `document.fonts.ready`. A font that is declared but never used in the DOM is not loaded, so Canvas text should use a font that is already on the page, or call `document.fonts.load()` in `setup`.

## Video inside a frame

Keep a muted, paused `<video>` and position it with `await seekVideo(video, seconds)` in every frame that shows it. Drawing it onto a Canvas (`ctx.drawImage(video, ...)`) after the seek is the most reliable path headless. VP9 WebM is tested; `frame media prepare` converts other footage. Sound inside a video is ignored: add it to `audio.json`.

## Graphics notes

- Canvas and WebGL: size the backing store at `width × height × devicePixelRatio` and draw everything each frame. Previews render at half scale, so they then draw a quarter of the pixels.
- WebGL: runs on SwiftShader (CPU) by default and on the GPU with `FRAME_GL=gpu`; `doctor` prints the renderer ([rendering](rendering.md#gpu-or-cpu)). Use `preserveDrawingBuffer: true` so the capture sees the result after the animation frame. Keep heavy fragment work at reduced resolution when its content is soft.
- SVG and HTML: fastest to write, and as fast to render as anything else here. The cost per frame is dominated by rasterizing and encoding the screenshot, not by your code.

Structure for longer videos is in [long-form](long-form.md); helpers are in [motion](motion.md).
