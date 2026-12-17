# Rendering

## Outputs

| Command                | Writes in `build/`                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `still <id> --at 0,45` | `still-0.png`, `still-45.png`, and `stills.png` (labeled sheet) when there are several |
| `preview <id>`         | `preview.mp4`: half size, x264 veryfast, CRF 23                                        |
| `render <id>`          | `final.mp4`: full size, x264 medium, CRF 18                                            |
| `--from A --to B`      | `preview-A-B.mp4` / `final-A-B.mp4`, frames `[A, B)`                                   |

Video is H.264 yuv420p, BT.709 limited range, MP4 with faststart; audio is 48 kHz stereo AAC when `audio.json` exists. Each video has `<name>.json` (input key, tool versions, SHA-256) and `<name>.log`. No transparent video.

## How a render runs

1. Take the production's lock (a `build/.lock-*` claim file), recheck `video.json`, and serve the production's `src/`, `assets/` and its group's `shared/` on a loopback port. A content security policy and request checks keep the page local.
2. Start N headless Chromium workers. Each loads the page, imports `src/index.ts` and runs `setup` once.
3. Each free worker takes the next frame, runs `render(frame)`, waits for fonts, images, requests and one animation frame, and captures a PNG.
4. A reorder buffer feeds frames in order to one FFmpeg encoder, with backpressure, so memory stays bounded.
5. Validate: probe the streams and decode the whole file. Recheck that no input changed during the render. Then rename into place. A failed render never replaces a good file.

`--workers N` sets the worker count. The default is half the CPU threads (1–6), and never more than one per 24 frames. Output is identical for any worker count (tested frame by frame).

## Cache

`render` and `preview` return the existing file when nothing it depends on changed. The key covers `video.json`, `audio.json`, every file in `src/`, `assets/` and the group's `shared/`, the engine source, the profile, tool versions, the font inventory, and `FRAME_GL`/fontconfig settings. A hit also requires the file to still match its recorded SHA-256. `--fresh` renders anyway. Stills are not cached; they are cheap.

## Performance

Measured with `npm run bench` on an 8-thread laptop CPU (i5-11300H), Chromium 156, FFmpeg 7.1, the default 4 workers, and the benchmark scene in `tests/bench/` (240 SVG shapes rebuilt every frame), median of 3:

| Case                            | Time    | Frames/s |
| ------------------------------- | ------- | -------- |
| still, 640×640                  | 0.79 s  |          |
| final, 640×640, 90 frames       | 5.84 s  | 15.4     |
| preview, 640×640, 90 frames     | 3.30 s  | 27.3     |
| final, 1080p, 150 frames        | 12.97 s | 11.6     |
| preview, 1080p, 150 frames      | 6.17 s  | 24.3     |
| final, 720p, 60 s (1800 frames) | 75.5 s  | 23.9     |

Times are whole CLI runs, including browser start-up and full validation.

Run `npm run bench` to measure your host. Where the time goes, per 1080p frame on one worker: your `render` 2–6 ms; PNG screenshot about 220 ms; x264 about 12 ms. Capture dominates one worker, which is why the cure is parallel browsers rather than faster scenes. With four workers the host's cores become the limit: the browsers and the final-quality x264 encoder (about 65 ms of CPU per 720p frame) share them, so more workers help little on a 4-core machine and more on a larger one. A JPEG capture path would be 3× faster per frame but loses fine detail (measured 33 dB PSNR on text against the PNG path), so Frame keeps lossless capture.

Practical consequences:

- For DOM, SVG and 2D Canvas scenes, cost follows pixel count more than scene complexity: a busy scene costs about the same as a simple one at the same size, and a 1080p frame about twice a 720p frame. Heavy WebGL is the exception on the default CPU renderer ([procedural](../examples/procedural/) renders 2.7× faster with `FRAME_GL=gpu`).
- Preview is about 2× faster than final at 1080p, less at small sizes.
- `still` takes under a second, so check many moments with stills before rendering video.
- Several renders at once compete for the same cores; run them one after another.

## Interruption

Ctrl-C, SIGTERM or SIGHUP stop the browsers and FFmpeg, remove scratch files and release the lock (exit 130/143/129); an unexpected crash runs the same cleanup. If the process was killed outright (SIGKILL), the next command on that production finds the dead owner's lock, stops any processes it left, and continues. Long renders print progress to stderr. Agents can start them in the background and wait for exit.

## Environment

| Variable                                          | Effect                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `FRAME_CHROMIUM`, `FRAME_FFMPEG`, `FRAME_FFPROBE` | executables to use                                                                               |
| `FRAME_GL=gpu`                                    | WebGL and compositing on the real GPU (ANGLE over Vulkan) instead of Chromium's headless default |
| `FRAME_GL=software`                               | pin SwiftShader, the CPU rasterizer, explicitly                                                  |
| `FRAME_NO_SANDBOX=1`                              | disable Chromium's sandbox; only in a trusted container that cannot run it                       |

### GPU or CPU

Headless Chromium on Linux draws WebGL with SwiftShader, on the CPU, unless told otherwise; `./bin/frame doctor` prints the renderer it got. That is reproducible on any host but slow for heavy shaders: `examples/procedural` takes 189 s on the CPU and 69 s with `FRAME_GL=gpu` on an Iris Xe laptop. Ordinary DOM and SVG gain less (1080p benchmark: 12.3 s → 10.8 s). Some work only makes sense on a GPU: `examples/photoreal` path-traces 128 samples per pixel, about 2 s a frame on the same laptop GPU and minutes on the CPU, so it refuses software WebGL in `setup` with that advice. Do the same in a production that cannot finish on the CPU. GPU output is identical across worker counts on one machine, but may differ between GPUs and drivers, so it stays opt-in. Changing `FRAME_GL` invalidates the render cache.

Productions are trusted code. The loopback server, CSP and path checks prevent accidents (a remote font, a `../` path), not attacks.
