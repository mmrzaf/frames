# First light

A four-second sunrise title: the smallest complete production, in one readable file.

![Stills at 0.7, 1.5, 2.5 and 4 s](poster.png)

**Shows:** the `setup`/`render` split, deriving every property from `time`, `progress`/`tween`/`stagger` from `@frame/motion`, a per-letter mask reveal, CSS gradients blended per frame, bundled fonts via `@font-face`.

**Format:** 1920×1080, 30 fps, 4 s, no sound.

```sh
./bin/frame still examples/first-light --at 0,45,119
./bin/frame render examples/first-light
```

## How it works

`setup()` writes the whole DOM once: sky, glow, sun, ground, horizon, and the title split into graphemes, each inside an `overflow: hidden` box. `render()` only sets styles. The sky blends between two three-stop palettes by `ease.inOutSine(progress(time, 0, 4))`. The sun's height and the letters' offsets come from eased progress over their own intervals. Because nothing is carried from frame to frame, any frame renders correctly on its own, which is what lets Frame render on several browsers at once.

Start your own production from this file's pattern: build once, set everything per frame.
