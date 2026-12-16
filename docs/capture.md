# Capture

Capture turns a web page into a production input: a PNG, or a silent recording with the pointer positions of a scripted interaction. It runs once; the production then renders deterministically from the saved files. It uses the installed Chromium and FFmpeg, nothing else.

## A screenshot

```sh
./bin/frame new app-demo --width 1920 --height 1080 --fps 30 --seconds 10
./bin/frame capture app-demo --url http://localhost:3000 --name dashboard \
  --width 1280 --height 720 --ready '[data-testid="dashboard"]'
```

Chromium opens a fresh profile, navigates, waits for the document, fonts and paint, waits for `--ready` to be visible if given, and saves the viewport to `assets/captures/dashboard/capture.png` with a `metadata.json`. It never uses your browser's cookies or session and never starts the app: start it yourself, with demo data. For a signed-in app, arrange a demo session through test infrastructure; never put credentials in a production.

Names are lowercase letters, digits and hyphens (1–64) and are never overwritten: use a new name for each revision. `--width`/`--height` default to the production's size; `--device-scale 2` doubles the physical resolution (at most 4096 pixels a side); `--mobile` turns on mobile viewport and touch emulation (the page needs a viewport meta tag).

## A scripted recording

A capture script is trusted **Node** code (not part of the render) that drives the page:

```ts
import type { CapturePage } from '@frame/capture';

export async function capture(page: CapturePage) {
  await page.wait(400);
  await page.click('[data-testid="projects"]');
  await page.waitFor('[data-testid="project-list"]');
  await page.type('input[name="search"]', 'Demo', { delay: 60 });
  await page.press('Enter');
  await page.wait(600);
}
```

```sh
./bin/frame capture app-demo --url http://localhost:3000 --name search \
  --script src/capture.ts --width 1280 --height 720 --seconds 5 --fps 20
```

With `--seconds` (up to 120) the script runs while Frame records a silent VP9 WebM, then saves the last frame as a PNG too. Without it the script runs first and one screenshot is taken (60 s script limit). `--fps` is 1–30, default the lower of 24 and the production's rate.

Recording is real time: Frame screenshots at each frame's wall-clock time and repeats the previous image when it falls behind. Check `repeatedFrames` and `maxLagMs` in the result; lower the frame rate or size if many repeat. A script still running when the recording ends fails the capture. Recordings are not bit-reproducible, have no sound, cursor or browser chrome, and script timing is approximate.

`metadata.json` lists up to 256 `pointerEvents` (`move` and `click`, with time in seconds and logical viewport position) for drawing a cursor and click effects; `pointerEventsTruncated` says when the cap was hit. Typed text is not recorded.

| Method                      | Does                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `wait(ms)`                  | pause, 0–30,000 ms; prefer `waitFor`                                                      |
| `waitFor(css, timeout?)`    | wait until the first match is visible (default 10,000 ms, at most 30,000)                 |
| `move(x, y)`                | move the pointer, in logical pixels                                                       |
| `click(css)`                | scroll into view, hit-test, press and release the mouse                                   |
| `type(css, text, {delay}?)` | click, then insert text at the selection; `delay` (0–1000 ms) types a character at a time |
| `press(key)`                | Enter (submits forms), Tab, Escape, Backspace, Delete, or an arrow key                    |
| `scroll(deltaY, deltaX?)`   | wheel at the viewport center, in CSS pixels                                               |
| `evaluate<T>(expression)`   | run JavaScript in the page and return its awaited, serializable result                    |
| `ready()`                   | wait for load, fonts and two paints                                                       |
| `screenshot()`              | the viewport as PNG bytes                                                                 |

Use stable selectors and assert the states that matter with `evaluate`. The API addresses the main document only: no iframes, shadow DOM, popups, downloads or authentication flows. Page exceptions and HTTP errors are counted in the metadata; a failed navigation, a script error or a bad output fails the command.

## An offline page

For an original, fictional interface or a test fixture, author the page as one HTML file in `assets/` (at most 2 MiB, inline CSS and JavaScript, images as data or blob URLs) and use `--html` instead of `--url`:

```sh
./bin/frame capture app-demo --html assets/app.html --name board \
  --script src/capture.ts --ready '#board' --width 1280 --height 800 --seconds 9 --fps 20
```

Every network request is blocked. Use it for pages you made, never to load a saved copy of a site that `--url` could not reach. [interface-demo](../examples/interface-demo/) is a complete example.

## Using a capture

A still is an image: `asset('captures/dashboard/capture.png')`. For a recording, keep a paused, hidden `<video>`, `await seekVideo(video, seconds)` in each frame and draw it to a Canvas ([authoring](authoring.md#video-inside-a-frame)). Captures are ordinary assets: changing one invalidates the render cache.

## Safety

Capture only pages you are authorized to record, with demo data; recordings and page paths can still contain sensitive details. URLs must be HTTP(S) without credentials; the query and fragment are dropped from the stored URL. Keep Chromium's sandbox on (`FRAME_NO_SANDBOX=1` is for trusted containers only).

A capture is staged outside `assets/` and published by one rename, so a failure leaves nothing behind. Do not capture into a production while it renders: the render will stop with `INPUT_CHANGED`. Live URL capture is tested against a loopback server; `FRAME_REQUIRE_LIVE_CAPTURE=1 npm run test:integration` makes that test fail instead of skip when a browser policy blocks navigation.
