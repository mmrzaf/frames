# Troubleshooting

Every failure prints one line, plus a `hint:` line with the next step. With `--json` the error is `{"ok": false, "error": {"code", "message", "hint"}}`. Exit code 2 means the command line was wrong; 1 means the work failed. Render failures name a log in `build/`.

| Code                              | Usual cause                                                                | Fix                                                                                  |
| --------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `USAGE`                           | wrong option, value or count                                               | `./bin/frame help <command>`                                                         |
| `NOT_FOUND`                       | production id typo, or it lives in `examples/`                             | `./bin/frame list`; example ids start with `examples/`                               |
| `INVALID_CONFIG`                  | `video.json` / `audio.json` / `frame.json` invalid                         | the message names the field                                                          |
| `PAGE_FAILED`                     | an exception in your code, a failed request, a missing asset, a remote URL | the message carries the browser error; open a still of that frame to reproduce       |
| `INPUT_CHANGED`                   | files edited during the render                                             | render again when edits are done                                                     |
| `LOCKED`                          | another command is working on this production                              | wait for it; a dead owner's lock is reclaimed automatically                          |
| `INVALID_OUTPUT`                  | screenshot or encoded file not as expected                                 | read the log; often a page that resized itself (`root` must not change the viewport) |
| `ENCODE_FAILED`, `ENCODE_TIMEOUT` | FFmpeg error or stall                                                      | the log has FFmpeg's message; `./bin/frame doctor`                                   |
| `BROWSER_FAILED`                  | Chromium did not start or crashed                                          | `./bin/frame doctor`; low memory with many workers: `--workers 2`                    |
| `NOT_RENDERED`                    | inspecting or verifying before rendering                                   | render or preview first; name `--source`                                             |
| `UNSAFE_PATH`                     | `..`, a symlink, or a path outside the production                          | use plain paths below `assets/` or `src/`                                            |
| `EXISTS`                          | `new`, `capture` or `media prepare` would overwrite                        | pick another name; nothing is ever overwritten                                       |
| `TOOL_MISSING`                    | Chromium/FFmpeg not found                                                  | install, or set `FRAME_CHROMIUM` / `FRAME_FFMPEG` / `FRAME_FFPROBE`                  |

Other codes (`CAPTURE_*`, `MEDIA_FAILED`, `INVALID_AUDIO`, `PROBE_FAILED`, …) name the step that failed; their hint says what to do.

## Symptoms

- **A frame looks different in the render than in a still or in `studio`.** The frame depends on earlier frames: state kept in a module variable, a counter, a stepped simulation. Derive it from `time` ([authoring](authoring.md#determinism)).
- **Text renders in a fallback font.** The font is not bundled or not used on the page before Canvas draws with it. Bundle it in `assets/fonts/` with `@font-face`.
- **"Still loading after 60000 ms".** A request never finished: a stream, a long-poll, an `<img>` with a bad URL. The message lists them.
- **Video frames lag or repeat.** Await `seekVideo` in every frame, keep the video paused, and draw it to Canvas.
- **WebGL is black.** Use `preserveDrawingBuffer: true`; check `./bin/frame doctor` for a WebGL renderer, and try `FRAME_GL=software`.
- **WebGL renders are slow.** SwiftShader draws on the CPU: try `FRAME_GL=gpu`, and draw soft content (fog, glow, nebulae) at reduced size.
- **The cache served an old file.** It cannot unless the inputs match. If the environment changed in a way Frame cannot see (a new GPU driver), use `--fresh`.
- **Renders are slow.** See [rendering](rendering.md#performance): check with stills, preview at half size, render ranges, and do not run renders side by side.
