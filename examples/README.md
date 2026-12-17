# Examples

Ten complete examples, one of them a two-episode series. Each one is original, renders offline from what is in its folder, and has a README that explains its structure and how to adapt it. Read the one closest to your brief; you don't need the others.

```sh
./bin/frame list                              # every production, examples included
./bin/frame still examples/<name> --at 0,60   # a quick look
./bin/frame render examples/<name>            # the final video, in examples/<name>/build/
```

| Example                                 | Format                      | What it is                                                                     |
| --------------------------------------- | --------------------------- | ------------------------------------------------------------------------------ |
| [first-light](first-light/)             | 1920×1080, 4 s              | A sunrise title: the smallest complete production, in one file                 |
| [kinetic-type](kinetic-type/)           | 1080×1350, 11.5 s           | Six typographic cards on a 120 BPM grid, in portrait                           |
| [data-explainer](data-explainer/)       | 1920×1080, 37.6 s           | Charts that draw themselves, one scene per chart, from a separate data module  |
| [interface-demo](interface-demo/)       | 1920×1080, 14 s             | A fictional app recorded from a real browser, with camera, cursor and captions |
| [illustrated-story](illustrated-story/) | 1920×1080, 30 s             | An SVG short in one shot: golden hour to night, a child, a boat, a lighthouse  |
| [procedural](procedural/)               | 1920×1080, 20 s             | A WebGL galaxy of 300,000 stars with bloom, under HTML type                    |
| [photoreal](photoreal/)                 | 1920×1080, 8 s, GPU         | A path-traced studio still life: glass, copper and glaze, with a focus rack    |
| [music-driven](music-driven/)           | 1080×1080, 34 s, sound      | Visuals driven by a score and audio analysis, with footage and an image        |
| [long-form](long-form/)                 | 1280×720, 2 min 24 s        | A five-chapter explainer: one file per scene, shared components, captions      |
| [series](series/)                       | 1280×720, 2 × 25.5 s, sound | Two episodes of a series built from one shared kit of look, cards and sound    |

## By technique

| Technique                                                     | Where                                                                                     |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Easing, `progress`, `stagger`, text reveals                   | [first-light](first-light/), [kinetic-type](kinetic-type/)                                |
| `keyframes` for camera paths                                  | [interface-demo](interface-demo/), [illustrated-story](illustrated-story/)                |
| CSS masks, clip paths, layered type                           | [kinetic-type](kinetic-type/)                                                             |
| Timing to a beat grid without audio                           | [kinetic-type](kinetic-type/)                                                             |
| `timeline()` scenes with crossfades                           | [kinetic-type](kinetic-type/), [data-explainer](data-explainer/), [long-form](long-form/) |
| SVG charts built once, animated per frame                     | [data-explainer](data-explainer/), [long-form](long-form/)                                |
| Data in its own module                                        | [data-explainer](data-explainer/), [long-form](long-form/)                                |
| Recording an app with `capture`                               | [interface-demo](interface-demo/)                                                         |
| Compositing footage with `seekVideo`                          | [interface-demo](interface-demo/), [music-driven](music-driven/)                          |
| Camera moves (`cameraTransform`, parallax)                    | [interface-demo](interface-demo/), [illustrated-story](illustrated-story/)                |
| Illustration, palettes over time                              | [illustrated-story](illustrated-story/)                                                   |
| `noise` for organic motion                                    | [illustrated-story](illustrated-story/), [long-form](long-form/)                          |
| WebGL, HDR buffers, bloom, `FRAME_GL=gpu`                     | [procedural](procedural/), [photoreal](photoreal/)                                        |
| Path tracing: area lights, glass, depth of field, motion blur | [photoreal](photoreal/)                                                                   |
| Generated sound, `audio.json`, `media analyze`                | [music-driven](music-driven/)                                                             |
| `media prepare` for video and images                          | [music-driven](music-driven/)                                                             |
| Seeded layouts (`random`, `rng`)                              | [illustrated-story](illustrated-story/), [long-form](long-form/)                          |
| Chapters, shared components, narration captions               | [long-form](long-form/)                                                                   |
| A series kit in `shared/` used by every episode               | [series](series/)                                                                         |

## By need

| You need to make…                                | Start from                              |
| ------------------------------------------------ | --------------------------------------- |
| a title, logo sting or lower third               | [first-light](first-light/)             |
| a social clip, lyric or quote video              | [kinetic-type](kinetic-type/)           |
| a report, dashboard or statistics video          | [data-explainer](data-explainer/)       |
| a product walkthrough or tutorial                | [interface-demo](interface-demo/)       |
| a story, an animated short or an ad with a scene | [illustrated-story](illustrated-story/) |
| abstract visuals, particles, a background loop   | [procedural](procedural/)               |
| a photographic product shot or packshot          | [photoreal](photoreal/)                 |
| a music video, visualizer or beat-cut montage    | [music-driven](music-driven/)           |
| anything over a minute, a lesson, a documentary  | [long-form](long-form/)                 |
| episodes of a series that must look the same     | [series](series/)                       |

The examples bundle their fonts (Inter, Inter Display, JetBrains Mono under the SIL Open Font License; the license is beside each copy, in `assets/fonts/` or `shared/fonts/`). Every image and sound in them is made in code, and every number is invented or a rounded textbook fact, so they are safe to copy from. `npm run test:examples` lists, loads and renders a still of each, and checks the generators and timelines the READMEs describe.
