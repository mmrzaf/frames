# Kinetic type

Six typographic cards on a 120 BPM grid, in portrait for social feeds.

![Six moments from the piece](poster.png)

**Shows:** `timeline()` with overlaps driving card-to-card wipes (`clip-path` from `scene.enter`), timing expressed in beats, masked rise-ins, alternating slide-ins, a counting number with tabular figures, letter-spacing and `scaleX` stretches, and a slow push-in that keeps reading holds alive.

**Format:** 1080×1350, 30 fps, 11.5 s, no sound.

```sh
./bin/frame still examples/kinetic-type --at 50,160,240,344
./bin/frame render examples/kinetic-type
```

## How it works

`film` lists the six cards by length in beats. Change `BPM` and everything re-times: card lengths, word staggers and wipes. `setup()` builds all cards once. `render()` asks `film.at(time)` which cards are visible and hides the rest. It wipes in a card that is still in its overlap, then calls that card's own animation with its local time. Each card's animation is a few lines in `animate`, so adding a card is one timeline entry, one block of markup and one function.

`durationFrames` (345) is `film.duration × fps`; keep them in step when you change the timeline.
