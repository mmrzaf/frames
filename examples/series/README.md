# Measure

A two-episode series of short explainers, each answering one question with one number. The episodes share everything that makes them a series (look, fonts, ident, question and answer cards, captions, end card, sting and music bed, running order) through a `shared/` folder beside them, and supply only their own scenes and figures. It is built the way [series.md](../../docs/series.md) describes.

![Episode 1 and episode 2: the same ident and answer card around each episode's own scene](poster.png)

**Shows:** a series kit in `shared/` imported by relative path (`../../shared/episode.ts`); fonts served from `/shared/fonts/` in CSS; sound in `shared/audio/` used by both episodes' `audio.json` (`../shared/audio/sting.flac`, `../shared/audio/bed.flac`); a shared running order that every episode follows; episodes that are only content: a plan with a title, a question, two scenes and an answer.

**Format:** 1280×720, 30 fps, 25.5 s each, with sound. Episode 1: light covers 299,792 km a second, 7.5 laps of the 40,075 km equator, and reaches the Moon (384,400 km) in 1.28 s. Episode 2: a cumulus of about 1 km³ holding about 0.5 g of water per m³ weighs about 500 tonnes, the weight of 100 elephants of 5 tonnes.

```sh
./bin/frame still examples/series/ep01 --at 45,330,640
./bin/frame render examples/series/ep01
./bin/frame render examples/series/ep02
```

## Structure

| File                                     | Role                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| `shared/style.ts`                        | palette, fonts, text styles and the pace of the shared parts                             |
| `shared/running-order.ts`                | ident, question, the episode's scenes, answer, end card; pure data, so tests can read it |
| `shared/episode.ts`                      | `episode(plan)` returns `setup` and `render`: layers, crossfades, the ruler progress bar |
| `shared/components/ident.ts`             | the series ident with the episode number and title                                       |
| `shared/components/cards.ts`             | question, answer (a counted-up figure with its working) and end card                     |
| `shared/components/captions.ts`          | captions from a cue list in scene-local seconds                                          |
| `shared/fonts/`, `shared/audio/build.ts` | the bundled fonts, and the generator of the sting and the bed                            |
| `epNN/src/film.ts`                       | the episode's own parts and their lengths                                                |
| `epNN/src/scenes.ts`                     | the episode's scenes and the numbers they show                                           |
| `epNN/src/index.ts`                      | the episode's plan, passed to `episode()`                                                |
| `epNN/audio.json`                        | the sting under the ident and the end card, the bed from 1.2 s to the last frame         |

## Changing it

- **The look of every episode:** edit `shared/`. Every episode beside it re-renders on its next `render`, because `shared/` is part of each one's cache key. Check each episode with `still` afterwards.
- **A new episode:** `./bin/frame new examples/series/ep03 --width 1280 --height 720 --fps 30 --seconds 25.5`, then write its `film.ts`, `scenes.ts` and an `index.ts` like the others, and copy an `audio.json`. If its own parts do not add up to 13.5 s, its length changes: set `durationFrames` to `ceil(duration × 30)` of `timeline(runningOrder(BODY))`, start the second sting at its `get('end').start`, and end the bed on the last frame. `npm run test:examples` checks both for every episode.
- **Pacing of the shared parts:** `PACE` in `shared/style.ts` changes every episode's length, so update each `video.json` and `audio.json` with it.
- **The sound:** edit `shared/audio/build.ts`, then `node examples/series/shared/audio/build.ts`. The bed is 32 s; an episode trims it with `duration` and fades it out.

Parts change by passing through the background: the outgoing one fades out over the first 55% of the overlap and the incoming one in over the last 55%. `verify` reports two black intervals in episode 1 (0.27 s and 0.3 s), on the way into the Moon scene and the answer, whose first frames are mostly dark sky; episode 2 verifies without warnings.
