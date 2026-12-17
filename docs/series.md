# Series

Several videos that share a look, components or sound are ordinary productions in one group, plus a `shared/` folder beside them. Frame has no other notion of a series.

```
videos/field-notes/
  shared/                  the kit: no video.json, so it is not a production
    style.ts               palette, type, spacing
    components/            ident, title card, lower third, end card
    episode.ts             the running order every episode follows
    fonts/  audio/
  ep01/  ep02/  ...        ordinary productions: video.json, src/, assets/
```

## Using the kit

- **Code:** import with ordinary relative paths, which resolve the same on disk and in the browser: `import { endCard } from '../../shared/components/end-card.ts';` from `ep01/src/index.ts`.
- **Files:** `shared/` is served at `/shared/`, next to `/assets/`: `url(/shared/fonts/Display.woff2)` in CSS, `src="/shared/logo.svg"` in markup.
- **Sound:** `audio.json` names shared files relative to the production: `{ "asset": "../shared/audio/sting.wav" }`.

A production sees only the `shared/` folder beside it, never one further up and never a sibling's `src/`. Symbolic links are refused here as everywhere else, and no production ID may use the name `shared`.

## What it means for renders

`shared/` is an input of every production beside it: it is part of their cache key, so changing the kit re-renders exactly those episodes on their next `render`, and an edit during a render fails it with `INPUT_CHANGED`. The kit is live: an old episode rendered again picks up today's kit. The delivered MP4s are the record of what shipped; tag the repository to rebuild an episode exactly.

## Working on a series

- Put in `shared/` what must stay the same, and keep each episode's own content (its scenes, words and data) in the episode. A shared function that lays out the episode's running order, such as an ident, the episode's scenes, then an end card, keeps every episode's structure identical.
- A new episode: `./bin/frame new <series>/ep03` with the series format, then import the kit.
- Check the kit against every episode after changing it: `still` each episode at the frames that use the changed component.

The [series example](../examples/series/) is a two-episode series built this way.
