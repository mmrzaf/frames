# Architecture

Read this before changing Frame itself. Productions never need it.

## Shape

One Node process per command. It runs headless Chromium for pixels and FFmpeg for encoding and analysis. There is no daemon, database or network service; the only state is files in a production's `build/` and `assets/`.

| Module (`src/`)                      | Owns                                                                                                                 |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `cli.ts`                             | the command table (usage, options, handler, help), JSON envelopes, exit codes                                        |
| `errors.ts`, `files.ts`              | `FrameError(code, message, hint)`; safe paths (no `..`, no symlinks), hashing, JSON                                  |
| `config.ts`, `project.ts`            | `frame.json`, `video.json`, `audio.json` parsing; ids, `new`, discovery                                              |
| `lifecycle.ts`                       | interrupt cleanup registry and signal handlers; `build/.lock` with stale-owner reclaim                               |
| `tools.ts`                           | locating Chromium/FFmpeg/FFprobe, probing, the streaming encoder                                                     |
| `browser/`                           | CDP client and Chromium process launch                                                                               |
| `render/`                            | asset server and host page, in-page runtime, render pages, profiles, cache key, audio mix, validation, orchestration |
| `inspect/`                           | contact sheets, compare, signal scans, verification, report publishing                                               |
| `capture/`, `media/`                 | interface capture; media probe/prepare/analyze; immutable asset bundles                                              |
| `motion/`                            | the browser-safe `@frame/motion` helpers and context types                                                           |
| `studio.ts`, `doctor.ts`, `clean.ts` | the remaining commands                                                                                               |

## Contracts

- **Production → engine:** `src/index.ts` exports `render(ctx)` and optionally `setup(ctx)`; `video.json` is parsed exactly: unknown, missing or mistyped fields are refused, never coerced.
- **Engine → browser:** the host page carries the format as JSON; `/__frame/runtime.ts` installs the determinism shims, imports the entry and exposes `window.__frame.{boot, render(frame)}`. Only `src/`, `assets/`, the group's `shared/` and engine modules are served, from loopback.
- **Frame ownership:** a frame's pixels depend on its index alone. This is what makes parallel workers, `still` and ranges correct, and it is tested by comparing per-frame hashes across worker counts.
- **One writer:** `build/.lock` serializes renders, stills and clean on a production; `assets/<category>/.lock` serializes bundle publishing. Outputs are written in a scratch directory and renamed into place; renames replace symlinks rather than following them.
- **Survive interruption:** every child process and scratch directory is registered for cleanup on SIGINT/SIGTERM/SIGHUP. A SIGKILLed owner leaves a lock with its pid and scratch path; the next acquirer sees the pid is dead, kills processes whose command line names that scratch path, and removes it.
- **Statuses mean what was checked:** a published video was probed and fully decoded; a cache hit re-hashes the file; `verify` decodes every frame. Nothing reports success from a log line.

## Render pipeline

`renderVideo` resolves the profile and audio and computes the cache key (inputs, engine source, tools, fonts), then returns on a hit. Otherwise it opens a session: lock, scratch directory, asset server, N pages. In `renderInOrder` each free page takes the next frame number, and finished frames wait in a reorder buffer until they can go to the encoder in order. The buffer holds at most three frames per page, so a slow frame stalls the others instead of growing memory. The worker count never exceeds one per 24 frames, because a browser's start-up costs about as much as rendering that many frames. After encoding it validates the file, re-fingerprints the inputs (`INPUT_CHANGED` if they moved), and renames media, then metadata, then the log.

Measured costs and the rejected alternatives are in [rendering](rendering.md#performance). Two that are not:

- **Virtual time** (`Emulation.setVirtualTimePolicy`) for capture: JavaScript clocks followed it, CSS animations did not (25–35 px per step where 75 px was expected). Capture stays real-time and reports lag.
- **Segment rendering with concat**: rejected for one encoder fed in order. That keeps one GOP structure, exact frame counts and no join artifacts.

## Dependencies

Runtime: none beyond Node ≥ 22.18 (native type stripping), Chromium and FFmpeg with libx264, libvpx and the filters `doctor` lists. Development, pinned in `package-lock.json`:

- `typescript` and `@types/node`: a reproducible `npm run typecheck`. Node runs the code directly, so the compiler only checks it.
- `@biomejs/biome`: one tool for formatting and linting, instead of Prettier plus ESLint and their plugins.

## Non-goals

- A component framework, scene graph, timeline editor or DSL. Productions are ordinary web code.
- A series or project manager. A series is a group of productions with a `shared/` folder.
- Real-time playback or audio synthesis in the browser. Sound is mixed from files.
- Isolating hostile code. Productions are trusted; the sandbox, CSP and path checks prevent accidents.
- Bit-identical output across hosts. Fonts, browser builds and GPUs differ; the cache key records what can be seen.
- Distributed or GPU-encoded rendering, transparent video, and npm package resolution in productions.
