# Audio and media

## Sound: `audio.json`

An optional `audio.json` beside `video.json` is the whole sound design: up to 64 tracks mixed at 48 kHz stereo and encoded as AAC. Without it the video has no audio stream. Times are seconds on the source timeline; `gain` is linear amplitude.

```json
[
  { "asset": "assets/music.wav", "gain": 0.35, "fadeIn": 0.5, "fadeOut": 2 },
  { "asset": "assets/voice.wav", "start": 1.2, "trimStart": 0.1, "duration": 6.4, "gain": 0.9 }
]
```

| Field               | Default        | Meaning                                                     |
| ------------------- | -------------- | ----------------------------------------------------------- |
| `asset`             | required       | file below `assets/`, or `../shared/` ([series](series.md)) |
| `start`             | 0              | when the track starts in the video; before the end          |
| `trimStart`         | 0              | skip this much of the source; less than its length          |
| `duration`          | rest of source | how much to play                                            |
| `gain`              | 1              | 0..8                                                        |
| `fadeIn`, `fadeOut` | 0              | seconds; together they fit in the played part               |

Tracks are delayed sample-accurately, clipped to the video's end, and cut to the rendered range for partial renders. Nothing normalizes or limits the mix: set gains so the sum does not clip, and check with `inspect <id> --source final --audio`. Browser audio is muted; sound only comes from `audio.json`.

Generate `audio.json` from code when timing comes from the picture: `audioCue('assets/hit.wav', frame, fps, { gain: 0.5 })` from `@frame/motion` turns a frame into a track, and a small Node script can write the array. Keep such generators in the production (for example `src/sound/build.ts`), deterministic and rerunnable. Original or licensed sound only.

## Drive visuals from sound

```sh
./bin/frame media analyze <id> assets/music.wav
```

writes `assets/music.analysis.json`: per video frame from the start of the file, `level` and three bands, `low` (<150 Hz), `mid` and `high` (>2 kHz), each 0..1, plus `onsets` (seconds of detected hits). Bands share one scale, so a quiet band stays quiet. Import it like any data:

```ts
import analysis from '../assets/music.analysis.json' with { type: 'json' };
const at = (band: number[], frame: number) => band[Math.min(frame, band.length - 1)] ?? 0;
// in render: scale = 1 + 0.2 * at(analysis.low, frame - startFrame)
```

The analysis covers the file, not the mix: if `audio.json` starts the track at 2 s, offset frames by `2 * fps`. Rerun after changing the sound; the file records the source hash. Onsets find percussive hits, not musical beats in sustained material; when you generate the music yourself, export its exact note times instead.

## Prepare footage, images and sound

Inspect any trusted local regular media file (metadata only, not a full decode):

```sh
./bin/frame media probe /path/to/recording.mp4 --json
```

Convert a local asset into a browser-friendly, production-local input. The original is never modified. The command accepts media paths relative to the shell's current directory or absolute paths. Input probing and decoding use local-file protocols only; do not pass untrusted media or playlists. Named bundles are immutable and published only after probing and decoding the generated result.

```sh
# Silent VP9 clip, trimmed, resized with aspect fit and letterboxing, constant FPS
./bin/frame media prepare app-demo --input /path/to/recording.mp4 \
  --name demo-clip --kind video --from 2 --duration 5 \
  --width 1280 --height 720 --fps 30

# Extract audio separately, resample to 48 kHz stereo WAV
./bin/frame media prepare app-demo --input /path/to/recording.mp4 \
  --name narration --kind audio --from 2 --duration 5

# Extract a PNG frame, or convert an existing supported image
./bin/frame media prepare app-demo --input /path/to/recording.mp4 \
  --name thumbnail --kind image --from 3 --width 640 --height 360
```

- `--kind video`: first video stream, silent VP9/yuv420p WebM. `--width` and `--height` are optional, supplied together, even integers; aspect fit with black padding. Without explicit size, odd dimensions are padded. `--fps` optionally sets constant FPS (1–120). Source timing otherwise follows FFmpeg. Non-square pixel aspect, unusual source color profiles, HDR and alpha are not guaranteed to be preserved; use a separate media workflow where fidelity is critical.
- `--kind audio`: first audio stream, PCM signed 16-bit, 48 kHz stereo WAV. No video, normalization or loudness processing. Use gain/fades in `audio.json`.
- `--kind image`: first selected video/image frame, PNG. Optional size pair (2–8192), optional `--from` for timed inputs. No duration or FPS.
- Capture/media `--from`/`--duration` are **seconds**, unlike render frame ranges. Intervals outside a known container duration are rejected. Video trims are frame-granular; audio trims are sample-granular. FFmpeg-supported input formats/codecs depend on the host. A conversion can fail if a selected stream is shorter than the container or cannot be decoded.

Outputs: `assets/media/<name>/media.webm`, `media.wav` or `media.png` plus `metadata.json` (source basename and SHA-256, settings, date, resulting stream information). No overwrite, no cache: prepare once, reuse. The report lists measured duration, streams and sizes. The source hash is checked again before publication; an observed source change fails the preparation. Original media and licensing remain the operator's responsibility.

Use a prepared asset like any other: `asset('media/demo-clip/media.webm')` with `seekVideo`, or `"assets/media/narration/media.wav"` in `audio.json`.
