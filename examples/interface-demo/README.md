# Interface demo

A 14-second product walkthrough of Tasklane, a fictional task board, recorded from a real browser and composed with a camera that follows the clicks, a cursor, click ripples and step captions.

![Intro, typing, starting and finishing a task, outro](poster.png)

**Shows:** `frame capture --html` with a scripted interaction (`src/capture.ts`), using the recording's `pointerEvents` metadata to drive the overlay, `seekVideo` into a canvas inside a window frame, a keyframed camera via `cameraTransform`, and importing JSON metadata as a module.

**Format:** 1920×1080, 30 fps, 14 s, no sound.

```sh
./bin/frame render examples/interface-demo
```

## Two stages

1. **Record** (done once; the result is committed in `assets/captures/board/`):

   ```sh
   ./bin/frame capture examples/interface-demo --html assets/app.html --name board --script src/capture.ts \
     --ready '#todo .card' --width 1280 --height 800 --seconds 9 --fps 20
   ```

   `assets/app.html` is the whole fictional app, offline. The script types a task one character at a time (`type` with `delay`), presses Enter, then starts and finishes the task, asserting the app's state after each step. Capture runs in real time: at 20 fps on an 8-thread laptop about 7% of frames repeat (`repeatedFrames` in the metadata); 30 fps repeated a third of them. Re-recording uses the host's fonts, and capture names are never overwritten, so pick a new `--name` and update the import in `src/index.ts`.

2. **Compose** (`src/index.ts`, deterministic): the recording plays from 3 s. The camera, cursor, ripples, captions and the outro are all timed from the recorded click times, so a new recording re-times them without edits. The cursor glides into each recorded pointer position over 0.45 s.

The close-up frames the app's main content exactly (`CONTENT`), so crop edges never cut through the sidebar's labels or a column. Between the deliberate moves the camera keeps drifting slowly: a screen recording is mostly still, and without the drift `verify` flags those stretches as freezes.
