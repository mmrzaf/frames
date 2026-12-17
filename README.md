# Frame

Local, code-driven video production for coding agents. A production is a small TypeScript program that draws any frame on request in a real browser; Frame renders it in parallel, encodes H.264/AAC, and gives the agent tools to look at the result: stills, contact sheets, audio scans and verification.

Agents start at [AGENTS.md](AGENTS.md) (Claude Code loads it through `CLAUDE.md`). People can start with `./bin/frame help workflow` or the [examples](examples/README.md).

## Setup

Linux is the tested platform. You need:

- Node.js 22.18 or newer (native TypeScript), npm;
- Chromium or Chrome;
- FFmpeg and FFprobe with libx264, libvpx (VP9), AAC and the filters `doctor` lists;
- fontconfig.

On Debian and Ubuntu: `sudo apt install chromium ffmpeg fontconfig`.

```sh
npm ci                 # development tools only; Frame has no runtime dependencies
./bin/frame doctor     # checks every tool and renders a real test frame
```

`make help` lists the maintenance targets. Set `FRAME_CHROMIUM`, `FRAME_FFMPEG` or `FRAME_FFPROBE` to use specific executables. Run Frame as an ordinary user with Chromium's sandbox on. Set `FRAME_NO_SANDBOX=1` only in a trusted container where the sandbox cannot start.

## Ten-second tour

```sh
./bin/frame new hello --width 1280 --height 720 --seconds 4
./bin/frame still hello --at 0,60,119        # look before rendering
./bin/frame render hello                     # videos/hello/build/final.mp4
./bin/frame verify hello
./bin/frame render examples/first-light      # render an example
```

`new` writes a working `videos/hello/src/index.ts` for you to replace. Every production has the same shape: build once in `setup`, then set everything visible from `time` in `render`, because frames are drawn in parallel and in any order. For example, a title that fades up:

```ts
import { type FrameContext, type SetupContext, ease, tween } from '@frame/motion';

let title: HTMLElement;

export function setup({ root }: SetupContext) {
  root.innerHTML =
    '<h1 style="margin:280px 0;text-align:center;font:700 96px sans-serif;color:#fff">Hello</h1>';
  title = root.querySelector('h1')!;
}

export function render({ time }: FrameContext) {
  title.style.opacity = String(tween(time, 0, 1, 0, 1, ease.outCubic));
  title.style.transform = `translateY(${tween(time, 0, 1.5, 40, 0, ease.outCubic)}px)`;
}
```

## Commands

| Command                         | Does                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `doctor`                        | check Node, Chromium, FFmpeg, fonts, disk; render a test frame                             |
| `new <id>`                      | create `videos/<id>/` from the template (`--width --height --fps --frames` or `--seconds`) |
| `list`                          | list productions and report broken ones                                                    |
| `still <id> --at 0,45,90`       | native PNGs of source frames, plus a labeled sheet                                         |
| `preview <id>`                  | half-size draft MP4 (`--from --to` frame range)                                            |
| `render <id>`                   | full-quality MP4 (`--from --to`, `--workers N`, `--fresh`)                                 |
| `studio <id>`                   | serve a live scrubbing view for a person in a browser                                      |
| `capture <id> --name N --url U` | screenshot or scripted recording of a page into `assets/captures/`                         |
| `media probe\|prepare\|analyze` | inspect, convert footage/sound/images, derive per-frame audio energy                       |
| `inspect <id\|file>`            | contact sheet, single frames, sequences, `--audio` waveform and levels                     |
| `compare <a> <b>`               | side-by-side sheet of two videos                                                           |
| `verify <id\|file>`             | full decode, format checks and signal warnings                                             |
| `clean <id>`                    | delete `build/`                                                                            |

Every command has `--help` and `--json`. Exit codes: 0 ok, 1 failed, 2 bad command line. Frame ranges are zero-based source frames, `[from, to)`; inspection and audio use seconds.

## Documentation

[Guide](docs/guide.md) · [Authoring](docs/authoring.md) · [Motion](docs/motion.md) · [Long-form](docs/long-form.md) · [Audio and media](docs/audio-media.md) · [Capture](docs/capture.md) · [Inspection](docs/inspection.md) · [Rendering](docs/rendering.md) · [Troubleshooting](docs/troubleshooting.md) · [Architecture](docs/architecture.md) · [Testing](docs/testing.md) · [Changelog](CHANGELOG.md)

MIT licensed; see [LICENSE](LICENSE). Example fonts carry their own licenses beside them.
