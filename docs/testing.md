# Testing

| Command                    | Tier                                                                                                                                                                                                                                                       | Needs                              | Time              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------- |
| `npm test`                 | `tests/unit/`: parsing, profiles, motion math, audio graph, ids, locks, the CDP client, CLI usage                                                                                                                                                          | Node                               | seconds           |
| `npm run test:integration` | `tests/integration/`: real Chromium and FFmpeg: render, cache, ranges, audio sync, video seek, workers, kill recovery, capture, media, inspection, studio, doctor                                                                                          | toolchain                          | about a minute    |
| `npm run test:examples`    | `tests/examples/`: every example lists and draws a still (photoreal only with `FRAME_GL=gpu`; on the CPU it must refuse); generated sound regenerates byte for byte; long-form's and the series' lengths match their timelines; the capture metadata holds | toolchain                          | about ten seconds |
| `npm run bench`            | `tests/bench/`: timing of fixed scenes, median of `--repeat N`                                                                                                                                                                                             | toolchain, an idle host            | minutes           |
| `npm run check`            | Biome, TypeScript and unit tests                                                                                                                                                                                                                           | Node, `npm ci`                     | seconds           |
| `make release-check`       | all of the above, then a fresh render and `verify` of every example, then `npm ci`, check and example tests in an unpacked source archive; run as `FRAME_GL=gpu`                                                                                           | toolchain, an idle host with a GPU | about 17 minutes  |

Run `npm run check` on every change. Run integration tests when you change `src/`, and example tests when you change an example or the motion helpers. Run the benchmark before and after a change to the render pipeline, on an otherwise idle machine. Run `make release-check` before tagging a release.

## Conventions

- Integration tests build a throwaway Frame checkout in the OS temp directory (`tests/helpers.ts` `workspace()`), so they never touch `videos/` or `examples/`. Fixtures are made in the test (solid-color scenes, WAVs written sample by sample, FFmpeg `lavfi` clips): what is asserted is visible in the test.
- Assert on decoded pixels and samples, not on logs. A color change at frame N, a sample-accurate onset, per-frame MD5s across worker counts.
- Test failure paths as well: the previous output survives, nothing partial is published, no process or lock is left behind.
- `FRAME_REQUIRE_LIVE_CAPTURE=1` turns the live-URL capture test from "may be blocked by policy" into "must succeed".
- As root (containers), tests set `FRAME_NO_SANDBOX=1` for Chromium; nowhere else.
