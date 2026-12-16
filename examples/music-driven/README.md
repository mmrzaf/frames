# Sixteen bars

A 34-second square piece driven by its own music: sixteen bars at 120 BPM, synthesized by a script in the production, with a disc that breathes on the kick, rings thrown by the snare, plucks that orbit at their exact times, and Game of Life footage from the drop.

![Title, groove, build, drop and ending](poster.png)

**Shows:** generating sound and a score in code; `audio.json` with two tracks; `media analyze` for energy and the exact score for hits; `media prepare` for footage and an image; `seekVideo` into a canvas; a layout that counts bars and beats.

**Format:** 1080×1080, 30 fps, 34 s, AAC stereo.

```sh
./bin/frame render examples/music-driven
```

## How it was made

Everything in `assets/` came from these commands; the results are committed, so rendering needs none of them.

```sh
node examples/music-driven/src/sound/build.ts                 # music.flac, impact.flac, score.json
./bin/frame media analyze examples/music-driven assets/music.flac

ffmpeg -f lavfi -i "life=s=135x135:r=30:ratio=0.3:seed=11:life_color=#ff4f8b:death_color=#120d24" \
  -t 18 -vf scale=540:540:flags=neighbor -c:v libx264 -crf 12 -pix_fmt yuv420p /tmp/life.mp4
./bin/frame media prepare examples/music-driven --input /tmp/life.mp4 --name life --kind video --fps 30

ffmpeg -f lavfi -i "gradients=s=1080x1080:c0=0x120d24:c1=0xff4f8b:c2=0xffb547:c3=0x5ee6eb:c4=0x120d24:n=5:type=spiral:seed=3:speed=0" \
  -frames:v 1 /tmp/spiral.png
./bin/frame media prepare examples/music-driven --input /tmp/spiral.png --name spiral --kind image
```

`build.ts` is deterministic: the drums' noise is seeded and FFmpeg writes the FLAC bit-exactly, so a rerun writes the same files (the example tests check this). Prepared bundles are never overwritten; to change one, pick a new `--name`.

## Two sources of timing

| Source                       | Gives                                         | Used for                                                                   |
| ---------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| `assets/score.json`          | every note's exact time, pitch and velocity   | kick pump, snare rings, pluck dots, the riser, bar and beat counters       |
| `assets/music.analysis.json` | `level`, `low`, `mid`, `high` per frame, 0..1 | the rim's weight, the footage's brightness, the energy strip at the bottom |

Use the score when you wrote the music: it is exact and knows what each sound is. Use the analysis for any sound, including recordings you did not make; its `onsets` here land on the kicks, but the pad's swell also produces two early false ones, which is why hits come from the score.

## Structure

| File                 | Holds                                                           |
| -------------------- | --------------------------------------------------------------- |
| `src/index.ts`       | the visuals                                                     |
| `src/sound/song.ts`  | tempo, chords and sections, shared by sound and picture         |
| `src/sound/build.ts` | the synthesizer and score writer (Node, not loaded by the page) |
| `audio.json`         | the music, and the impact at 32 s                               |
