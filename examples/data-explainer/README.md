# Data explainer

A 37-second explainer about water in a fictional valley: a line chart, a bar chart, a share breakdown and a closing number, each its own scene.

![Title, rainfall, reservoir and breakdown scenes](poster.png)

**Shows:** a production split into `data.ts`, `style.ts`, `chart.ts` and `scenes/*.ts`; `timeline()` with crossfades between scenes; SVG charts built once with plain DOM calls and animated per frame (a pen-drawn line with `stroke-dashoffset`, staggered bars, a scaled stacked bar); annotation, emphasis by dimming, tabular figures, legible labels over lines (`paint-order: stroke`).

**Format:** 1920×1080, 30 fps, 37.6 s, no sound. Every number is invented and the film says so.

```sh
./bin/frame still examples/data-explainer --at 100,400,620,960
./bin/frame render examples/data-explainer
```

## Structure

| File              | Role                                                                           |
| ----------------- | ------------------------------------------------------------------------------ |
| `src/index.ts`    | the timeline, one layer per scene, the crossfade and a slow push-in            |
| `src/data.ts`     | the numbers; charts and headlines derive from them                             |
| `src/style.ts`    | palette, fonts, shared text styles                                             |
| `src/chart.ts`    | `svg()`, `scale()`, `drawPath()`, `smoothPath()`, `appear()`                   |
| `src/scenes/*.ts` | each exports `build(layer)` and `draw(scene)` and only sees its own local time |

To adapt it, replace `data.ts` and the headlines, then keep `durationFrames` equal to `film.duration × fps` (1128 here). A new chart is a new scene file plus one timeline entry.
