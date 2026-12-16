# The paper boat

A 30-second illustrated short in one continuous shot. At golden hour a child sets a paper boat on the bay. The camera follows it out while the sun goes down, night falls and the boat is lost in the dark, until the lighthouse comes on and its beam comes to rest on it.

![Golden hour, sunset, the lighthouse at night, the light finding the boat](poster.png)

**Shows:** an original SVG world built once and only moved and recolored per frame; a camera with parallax layers that share one horizon; a single palette keyed through four moments of light; a sea of noise-driven wave lines and glints that is a closed-form function of time; a story told by timing rather than cuts.

**Format:** 1920×1080, 30 fps, 30 s, no sound. About a minute to render on an 8-thread laptop.

```sh
./bin/frame render examples/illustrated-story
```

## Structure

| File             | Holds                                                                          |
| ---------------- | ------------------------------------------------------------------------------ |
| `src/index.ts`   | the shot: camera keys, the boat's path, the beam's turn, and per-frame updates |
| `src/world.ts`   | world coordinates and the shapes: hills, shore, pier, child, lighthouse, boat  |
| `src/palette.ts` | golden hour, sunset, dusk and night palettes, and `paletteAt(time)`            |
| `src/sea.ts`     | wave rows and glints, computed from `noise(x, row, time)`                      |

## Techniques worth borrowing

- **Parallax around a horizon.** `layer(depth)` in `index.ts` gives each layer a camera that pans and zooms less the farther it is, and solves its center so the horizon lands on the same screen line in every layer.
- **One palette.** Every fill asks `paletteAt(time)`, so sky, hills, sea, paper and the child's coat change together; `nightfall(time)` drives everything that should only happen in the dark.
- **A beam seen from the side.** A turning light is a cone whose length is `cos(angle)` and whose flare is `sin(angle)`. To end on the boat, the turn decelerates uniformly over its last four seconds (`beamAngle`), so the stop has no jolt.
- **Reflections where the eye expects them.** The sun lives in the far layer; its glints are placed under its _screen_ position, converted back into world coordinates.
- **No accumulated state.** The boat bobs and the water moves with `noise(seed, time)`, so frames render in any order.
