# How bread rises

A 2 min 24 s illustrated explainer in five chapters, with a title and a closing card: the four ingredients, how kneading builds gluten, how yeast fills it with gas, what the oven does, and what the crumb shows. It is built the way [long-form.md](../../docs/long-form.md) describes, so any scene can be found, changed and checked on its own.

![Title, ingredients, gluten, fermentation, the oven and the crumb](poster.png)

**Shows:** a production split into `film.ts`, one file per scene, shared components and data modules; `timeline()` with crossfades; a chapter card that settles into a corner label; narration-style captions from cue lists in scene-local seconds; a progress bar with a notch per chapter; charts drawn from the same functions as the pictures (the dough's volume, the loaf's temperatures), so the illustration and the chart cannot disagree; seeded layouts (`rng`, `random`) and `noise` for things that should look alive.

**Format:** 1280×720, 30 fps, 144 s, no sound. The baking facts are the textbook ones, rounded: about 60 °C kills yeast, about 95 °C inside means done, browning takes off above about 140 °C, and dough roughly doubles in one to two hours.

```sh
./bin/frame still examples/long-form --at 75,720,1440,2250,3060,3750
./bin/frame render examples/long-form     # about 77 s with 4 workers on an 8-thread laptop
```

## Structure

| File                         | Role                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `src/film.ts`                | the running order: scene ids, lengths and overlaps; the only place time is decided         |
| `src/index.ts`               | dispatch: builds every scene's layer once, shows the active ones, crossfades, progress bar |
| `src/scenes/*.ts`            | each exports `build(layer)` and `draw(scene)` and sees only its own local time             |
| `src/components/chapter.ts`  | the chapter card                                                                           |
| `src/components/captions.ts` | captions from a cue list                                                                   |
| `src/components/net.ts`      | the gluten net, shared by the gluten and fermentation scenes                               |
| `src/components/wisps.ts`    | rising wisps: steam over a loaf, heat in the oven                                          |
| `src/components/loaf.ts`     | the loaf outline and its score marks                                                       |
| `src/data/copy.ts`           | every word on screen: title, chapter names, caption cues, closing line                     |
| `src/data/bread.ts`          | the recipe, the proof and the bake; scenes and charts derive from it                       |
| `src/style.ts`               | palette, fonts and shared text styles                                                      |

## Changing it

- **Wording:** edit `data/copy.ts`. Cue times are in seconds from the start of their scene.
- **Pacing:** change a scene's `duration` in `film.ts`, then set `durationFrames` in `video.json` to `ceil(duration × 30)` of the new timeline. `npm run test:examples` fails until they agree.
- **A new chapter:** a new file in `scenes/`, one line in `film.ts`, one entry in `SCENES` in `index.ts`, and its cues in `copy.ts`. Each scene's beats are timed to its own cues, so moving a scene moves its captions with it.
- **Checking one chapter:** find its first frame with `Math.round(film.get('oven').start * 30)`, then `still` or `preview --from … --to …` that range.

`verify` reports about 18 freeze intervals, each under a second: reading holds while a caption is up and only small things move (steam, the slowing temperature curves). Every scene keeps something moving, so no hold lasts longer.
