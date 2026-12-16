# Spiral

A 20-second flight over a procedural spiral galaxy: 300,000 stars generated on the GPU from nothing but their index and the time, over a noise nebula, with type laid on top in HTML.

![The galaxy edge-on, then from above as the camera rises](poster.png)

**Shows:** WebGL2 in a production: shaders, a floating-point render target, additive point sprites, bloom, filmic tone mapping; a 3D camera with a lens shift; closed-form motion that needs no simulation state.

**Format:** 1920×1080, 30 fps, 20 s, no sound.

```sh
./bin/frame render examples/procedural                # about 3 minutes on the CPU
FRAME_GL=gpu ./bin/frame render examples/procedural   # about 1 minute on a laptop GPU
```

Headless Chromium draws WebGL on the CPU (SwiftShader) unless `FRAME_GL=gpu` is set; `./bin/frame doctor` shows which renderer you get. Both are deterministic across workers on one machine; GPU pixels can differ between GPUs.

## Structure

| File             | Holds                                                                   |
| ---------------- | ----------------------------------------------------------------------- |
| `src/index.ts`   | setup, the camera path, the passes in order, and the HTML type          |
| `src/shaders.ts` | GLSL: nebula, stars, bloom, tone mapping                                |
| `src/gl.ts`      | shader compilation, a floating-point target, `lookAt` with a lens shift |

## How it works

1. **Stars from an index.** The vertex shader hashes `gl_VertexID` into a few random numbers and turns them into a place: a radius from an exponential disc, an angle on one of two logarithmic arms, a height that thins with radius, and a color by population (blue in the arms, gold in the bulge, a few pink star-forming knots). Time only turns the pattern and lets each star drift at its own orbital speed, so frame 400 needs nothing from frame 399.
2. **Light adds up.** Stars draw with additive blending into an RGBA16F target, so the dense core sums instead of clipping.
3. **Bloom** is the usual cheap one: copy the light above a threshold to quarter size, blur it twice in each direction, and add it back.
4. **Tone mapping** compresses the HDR image with a filmic curve, then adds a vignette and a per-frame grain derived from the frame number.
5. **The nebula is drawn at quarter size**, because it has no fine detail; on the CPU that saves a third of the render time.

The canvas backing store is `width × height × devicePixelRatio`, so a preview (half scale) draws a quarter of the pixels.
