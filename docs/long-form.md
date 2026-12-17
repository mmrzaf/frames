# Long-form productions

Minutes of video are the same contract as seconds: one `render(frame)`. What changes is organization, so that any scene can be found, changed and checked on its own.

## Structure

```
src/
  index.ts          setup builds every scene's layer; render shows the active ones
  film.ts           the running order: every scene's id, length and overlap
  scenes/intro.ts   export build(layer) and draw(scene): one file per chapter or scene
  scenes/...
  components/       shared pieces: chapter card, captions, chart parts
  data/             numbers, copy and cue lists as plain modules
  style.ts          palette, type scale, spacing
```

`film.ts` owns time. Scenes receive their local `scene.time` and `scene.progress` from `timeline().at()` and never see absolute time, so moving or lengthening one scene changes no other file. Derive `durationFrames` from `film.duration` once and keep `video.json` in step (the [long-form example](../examples/long-form/) checks this in its test).

`index.ts` builds each scene's DOM once, in `setup`, inside its own layer, and per frame shows the active layers and hides the rest (`display: none`). Hidden layers are not rasterized, and their images are not decoded until a frame shows them. Every worker builds every scene, which stays cheap: measured per worker, 400 hidden scenes of 300 SVG shapes each add about 140 MiB, and 100 hidden 1080p images about 90 MiB, against roughly 300 MiB for the browser itself. Build a scene on first use instead only if its setup is expensive in itself (large Canvas or WebGL buffers).

Copy lives in `data/`, not in markup, so wording changes never touch layout code. Narration-style captions are a cue list: `[{ at: 12.5, text: '…' }]` in scene-local seconds.

## Working on one part

- Stills across the whole film: `still <id> --at 0,900,1800,2700,3600` (frames) shows every chapter in one sheet.
- One chapter: `preview <id> --from 1800 --to 2700`, then `inspect` that file.
- Find a scene's frames: `Math.round(film.get('chart').start * fps)`.
- Final: one full `render`. Workers parallelize it: the 2 min 24 s long-form example (SVG and HTML at 720p) renders in about 77 s with 4 workers on an 8-thread laptop; WebGL or heavy filters are slower ([rendering](rendering.md)).

## Sound for long pieces

Put the music bed and cues in `audio.json` (generated from the timeline if cues follow scenes). `media analyze` gives per-frame energy for the whole file. Long renders print progress on stderr; run them in the background and wait for the exit.
