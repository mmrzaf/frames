# Inspect and verify

Inspection reads the encoded file, not the source: what you see is what was delivered. Open one contact sheet first and ask for more detail only with a reason.

```sh
./bin/frame inspect intro --source preview                     # contact sheet
./bin/frame inspect intro --source preview --at 2.5            # one full-size frame
./bin/frame inspect intro --source preview --from 2 --to 4 --fps 8   # a dense sequence
./bin/frame inspect intro --source final --audio               # levels and waveform
./bin/frame compare before.mp4 after.mp4 --samples 6           # two files side by side
./bin/frame verify intro                                       # full decode and checks
```

Times here are **seconds on the file's own timeline**; `still`, `preview` and `render` take source frames. Every command takes `--json` (one result on stdout) and `--out DIR` (an existing directory for the result). They print the paths of the PNG and the report; open the PNG with your image-reading tool.

## What is inspected

- An argument that starts with `/` or `.`, or has a file extension, is a media file. Anything else is a production ID. A partial render is a file: `inspect videos/intro/build/preview-60-120.mp4`; its timeline starts at zero.
- For an ID, `--source preview|final` picks the file. Without it `inspect` and `compare` use `final.mp4` if it exists, else `preview.mp4`; `verify` uses `final.mp4`. Nothing is re-rendered, so the file may be older than the source.
- Each run writes a new bundle (`inspect-*`, `compare-*`, `audio-*`, `verify-*`) in the production's `build/`, or in the OS temp directory for a file (`compare` goes by its left input); nothing is overwritten. `report.json` holds the exact sample times, source metadata, SHA-256 and measurements; scans keep their raw log in `scan.log`.

## Visual modes

| Command                                 | Output      | Rules                                                                            |
| --------------------------------------- | ----------- | -------------------------------------------------------------------------------- |
| `inspect INPUT`                         | `sheet.png` | up to 12 samples evenly through the video; `--samples N` (1–12)                  |
| `inspect INPUT --at S`                  | `frame.png` | one decoded frame at native size                                                 |
| `inspect INPUT --from S --to S --fps N` | `sheet.png` | half-open range, 0.1–30 samples per second, at most 24 samples                   |
| `compare A B --samples N`               | `sheet.png` | 1–6 pairs, A left and B right, at the same times over the part both videos cover |

A requested time shows the first decoded frame at or after it. In the last frame's display interval the last frame is used and labeled `(tail)`. Labels are the decoded timestamps, not times computed from the frame rate, and the report keeps both requested and actual times. Sheet cells are at most 320×280, four columns, keeping the display aspect ratio. Use `--at` for fine type and detail.

A sequence shows continuity, cursor travel and cuts; it cannot prove smooth playback or catch every flicker. `compare` is visual, not a PSNR or equality test.

## Audio

`--audio` measures the first audio stream: sample peak and RMS (dBFS), integrated loudness (LUFS), loudness range (LU) and true peak (dBTP), and draws a 1000×240 waveform from 8 kHz audio (an overview, not a measurement). A file without sound reports `present: false`. Nothing is normalized. A waveform is not listening; say so.

## Verify

`verify` probes the file and decodes every stream, checking decode errors and the decoded frame count. For a production it also checks the expected frame count, size, frame rate, H.264 yuv420p, duration, and AAC 48 kHz stereo exactly when `audio.json` has tracks (with `--source preview`, the preview's size). Exit 0: the checks passed, warnings may remain. Exit 1: a check or the scan failed; the bundle still holds the report and log.

While decoding it reports these **warnings**, which are facts to judge, not defects:

| Code                         | Rule                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `black`                      | 98% of pixels below 0.10 luma for about 0.25 s or more                                    |
| `freeze`                     | frame difference below −60 dB for about 0.5 s or more; `end: null` at the end of the file |
| `silence`                    | below −50 dB for about 0.5 s or more                                                      |
| `near_full_scale`            | sample peak at or above −0.1 dBFS; possible clipping                                      |
| `true_peak_at_or_above_zero` | true peak at or above 0 dBTP; possible inter-sample overshoot                             |

The CLI shows counts and up to three intervals per code; the report has them all. Intended holds, fades and silences are common. Verify covers the first video and audio stream for warnings; it does not judge timing as perceived, delivery specs for other formats, or quality.

## Limits

FFmpeg and FFprobe run with local-file protocols only, on trusted local media. Probes stop after 30 s, scans after 300 s, and diagnostic logs over 16 MiB are refused: for very long files, inspect a range or a prepared clip. `doctor` checks the FFmpeg filters these commands need.
