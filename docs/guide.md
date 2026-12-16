# Production guide

Work from the Frame root. Start from the brief: story, audience, length, format and look. Pick a clear idea and build it directly; a few lines in `brief.md` are enough planning for a short video.

## The loop

```sh
./bin/frame new demo --width 1920 --height 1080 --fps 30 --seconds 8
# Write videos/demo/src/index.ts (docs/authoring.md).
./bin/frame still demo --at 0,60,120,200     # native PNGs + one labeled sheet
./bin/frame preview demo                     # half-size draft video
./bin/frame inspect demo --source preview    # contact sheet of decoded frames
# Open each PNG, fix what you see, repeat.
./bin/frame render demo
./bin/frame inspect demo --source final
./bin/frame verify demo
```

Deliver `videos/demo/build/final.mp4`. Each step is done when its PNG has been opened and looked at, or its command reports ok. `still` is the cheapest look; `preview` is for motion and pacing.

Frames and seconds: `render`/`preview` ranges and `still --at` take zero-based source **frames** (ranges are half-open). `inspect`, `capture` and `audio.json` take **seconds**. A partial render starts at time zero in its file.

## Look selectively

| Need                             | Command                                                 |
| -------------------------------- | ------------------------------------------------------- |
| Layout or type at a few moments  | `still demo --at 45,90`                                 |
| Draft of one difficult shot      | `preview demo --from 30 --to 90`                        |
| Review that partial draft        | `inspect videos/demo/build/preview-30-90.mp4`           |
| Fine detail in the encoded video | `inspect demo --source final --at 1.5`                  |
| A cut or a move                  | `inspect demo --source preview --from 1 --to 2 --fps 8` |
| Sound levels and waveform        | `inspect demo --source final --audio`                   |
| Two revisions side by side       | `compare before.mp4 after.mp4`                          |
| Watch it live while editing      | `studio demo` (for a person with a browser)             |

Check the sheet for composition, hierarchy, legibility, consistency, cuts and accidental empty areas. Use a still for detail and a short sequence for suspicious motion. Warnings from `verify` (black, freeze, silence) are facts to judge in context: an intended hold is not a defect.

## What a review can claim

Stills, sheets and waveforms are evidence about pixels and levels. They are not playback. Say what you looked at; say that playback, motion feel and listening were not reviewed unless someone did them.

## Stopping

Stop when the brief and delivery format are met, no observed issue remains and `verify` passes. Report the output path, what was checked, unresolved warnings and limits. Escalate what you cannot review instead of looping.

## When a command fails

Read the one-line error and its hint first; open the named log only if needed. A failed render keeps the previous output in place: never deliver it as the new one. `--fresh` ignores the cache. `doctor` checks the toolchain. Do not turn off browser policies or the sandbox to get past an error.

## Read when needed

- [Authoring](authoring.md): the render contract, determinism, assets, fonts, video.
- [Motion](motion.md): easing, springs, timeline, noise and other pure helpers.
- [Long-form](long-form.md): structuring minutes of video in files and scenes.
- [Audio and media](audio-media.md): `audio.json`, preparing footage, driving visuals from sound.
- [Capture](capture.md): recording real or offline interfaces.
- [Inspection](inspection.md): exact sampling and verification semantics.
- [Rendering](rendering.md): outputs, cache, workers, performance.
- [Troubleshooting](troubleshooting.md): specific errors and fixes.
- [Examples](../examples/README.md): complete productions by technique.
