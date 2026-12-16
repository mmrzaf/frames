# Changelog

## 1.0.0

First release.

- **Productions:** `videos/<id>/` with `video.json` (size, frame rate, length, seed), optional `audio.json`, and `src/index.ts` exporting `render(ctx)` and optionally `setup(ctx)`. Any HTML, CSS, SVG, Canvas or WebGL, in TypeScript without a bundler.
- **Rendering:** parallel headless Chromium workers feed one FFmpeg encoder in frame order. H.264/AAC MP4, half-size previews, frame ranges, a content-addressed cache, progress on stderr, and full decode validation before an output is published.
- **Determinism:** each frame depends only on its index and the seed. `Math.random`, `Date` and `performance.now` are derived from the frame, so output is identical for any worker count.
- **Interruption safety:** SIGINT, SIGTERM and SIGHUP stop browsers and encoder and remove scratch files; a lock left by a killed process is reclaimed and its processes are stopped.
- **Looking at the result:** `still` (several frames and a sheet in one launch), `inspect` (contact sheets, single frames, sequences, audio levels and waveform), `compare`, `verify` (full decode, format checks, black, freeze and silence warnings), and `studio` for scrubbing in a browser.
- **Inputs:** `capture` records real or offline pages with a scripted interaction API and pointer metadata; `media prepare` converts footage, sound and images; `media analyze` writes per-frame audio energy and onsets for driving visuals.
- **`@frame/motion`:** easing, tweens, keyframes, springs, stagger, fades, `timeline()` for scenes, a 2D camera, seeded randomness, noise and grapheme-safe text helpers.
- **Agent workflow:** a short `AGENTS.md`, focused docs, `--help` and `--json` on every command, and errors with a stable code and a `hint` naming the next step.
- **Examples:** eight original productions in `examples/`, from a four-second title to a 2 min 24 s explainer, each with a README and poster.
- **Development:** Biome and TypeScript pinned as development dependencies; tests in unit, integration, example and benchmark tiers. Frame has no runtime dependencies.
