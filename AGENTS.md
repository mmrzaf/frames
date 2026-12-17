# Frame

Make the video, not a framework. A production is `videos/<id>/src/index.ts` exporting `render(ctx)`: ordinary TypeScript drawing HTML, SVG, CSS, Canvas or WebGL in a real browser. Style is open; follow the brief.

## Loop

1. `./bin/frame new <id> --width W --height H --fps F --seconds S`. `video.json` is authoritative; `brief.md` holds notes.
2. Write `src/index.ts` ([authoring](docs/authoring.md)). Every frame is a function of `frame`/`time`: frames render in parallel and out of order.
3. `./bin/frame still <id> --at 0,45,90` and open the sheet PNG. Iterate with stills (under a second each).
4. `./bin/frame preview <id>`, then `./bin/frame inspect <id> --source preview` and open the PNG. Fix what you see.
5. `./bin/frame render <id>`, `./bin/frame inspect <id> --source final`, `./bin/frame verify <id>`. Deliver `videos/<id>/build/final.mp4`.

Each step is done when its PNG was opened and looked at, or its command reported ok. Stop when the brief is met, nothing observed remains and `verify` passes.

## Rules

- Frames for `render`/`preview` ranges and `still --at` (zero-based, `[from, to)`); seconds for `inspect`, `capture` and `audio.json`.
- Report what you checked. Stills, sheets and waveforms are not playback: say so, and list unresolved warnings.
- Bundle fonts and assets in the production; use original, licensed or approved material and data only.
- Never overwrite another production. On an error, read its `hint:` first.
- Long renders print progress on stderr. Run them in the background and wait for exit.

## Read when

- Starting any production: [guide](docs/guide.md) (also `./bin/frame help workflow`).
- Easing, springs, scenes, noise: [motion](docs/motion.md).
- Over a minute, or many scenes: [long-form](docs/long-form.md).
- Several videos sharing a look or components: [series](docs/series.md).
- Sound, footage, music-driven visuals: [audio and media](docs/audio-media.md).
- Recording an app or web page: [capture](docs/capture.md).
- Exact review semantics: [inspection](docs/inspection.md). Speed, cache, workers: [rendering](docs/rendering.md).
- Something failed: [troubleshooting](docs/troubleshooting.md).
- A technique to borrow: [examples](examples/README.md). Read the one you need, not all.
- Changing Frame itself: [architecture](docs/architecture.md), [testing](docs/testing.md); run `npm run check` and `npm run test:integration`.
