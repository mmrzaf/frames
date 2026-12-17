# Still life

An 8-second product film of a glass sphere, a copper sphere and a glazed ceramic vessel on a studio sweep, path traced in WebGL2: each pixel of each frame is the average of 128 light paths that bounce, reflect and refract through the scene the way light does. The camera arcs, the key softbox slides overhead and focus racks from the glass to the vessel.

![The opening on the glass, the rack to the vessel, and the closing title](poster.png)

**Shows:** physically based light transport in a production: soft shadows from area lights, glass that refracts and reflects by the Fresnel equations, rough metal, a clear-coated glaze, depth of field from a thin lens, motion blur from a 180° shutter, filmic tone mapping and grain. Every random choice is seeded by pixel, frame and sample, so frames render alone, in any order, on any worker.

**Format:** 1920×1080, 30 fps, 8 s, no sound. It needs a GPU: on the CPU a frame takes minutes, so the film refuses to start there and says so.

```sh
FRAME_GL=gpu ./bin/frame still examples/photoreal --at 0,120,239
FRAME_GL=gpu ./bin/frame render examples/photoreal     # about 8½ minutes on a laptop GPU
```

## Structure

| File             | Holds                                                                                |
| ---------------- | ------------------------------------------------------------------------------------ |
| `src/index.ts`   | the camera arc, the key light's slide, the focus rack, the sample loop and the title |
| `src/shaders.ts` | GLSL: the scene, its materials and lights, the path tracer, and the developing pass  |
| `src/gl.ts`      | shader compilation and a 32-bit float target                                         |

## How it works

1. **The scene is analytic.** Spheres and the light panels are intersected exactly; the sweep is a floor and a wall joined by a quarter cylinder; the vessel is the one shape that is ray-marched, a cylinder with rounded edges inside a bounding sphere.
2. **One draw per sample.** `render()` draws the tracer `SAMPLES` times into a pair of 32-bit float targets, each draw adding one path per pixel to the sum the last one wrote; the developing pass divides by the count. Short draws keep the GPU responsive, and the float sum stays exact.
3. **Light arrives two ways.** At a diffuse surface the tracer picks a point on each light and checks the shadow (next-event estimation); off glass and metal it follows the reflection and counts a light it hits. Each path counts each light once. Paths that bounce off a diffuse surface and then reach a light through glass or metal (caustics) are left out, as production renderers usually do, because they converge too slowly to show without speckle; the glass shadow lets a tinted share of light through instead.
4. **Samples spread evenly.** The pixel position, the lens, the shutter, the light points and direction at the first diffuse bounce, and the reflect-or-refract choice at the glass take R2 low-discrepancy sequences per pixel, each in its own permuted order. This converges much faster than independent random numbers, most visibly in what is seen through the glass. `SAMPLES` must be a power of two for that permutation.
5. **Lights stay out of the picture.** As in a studio, the camera sees through the light panels; reflections and lighting see them.
6. **Developing.** Exposure, the ACES filmic curve, a gentle vignette and per-frame grain that also dithers away banding in the dark sweep.

## Changing it

- **Quality and time:** `SAMPLES` in `src/index.ts`. Noise falls with its square root: 4× the samples is half the grain and 4× the time. Preview renders at half size, so it takes a quarter of the time.
- **The set:** positions, sizes and materials are constants at the top of the tracer in `src/shaders.ts`.
- **The light:** `keyAt()` in `src/index.ts` moves the key; the rim strip and the fill card are fixed in the shader.
- **The shot:** `eyeAt()` and `focusAt()` in `src/index.ts`. Focus is a distance from the lens; the aperture radius sets how shallow it is.
