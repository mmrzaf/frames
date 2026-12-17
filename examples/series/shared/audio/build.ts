// Writes the series sound: the sting under every ident and end card, and the bed under every episode.
//   node examples/series/shared/audio/build.ts [output directory, default this folder]
// Both are synthesized from fixed partials and a seeded generator, so every run writes the same
// samples, stored as FLAC (lossless), encoded bit-exactly by FFmpeg.
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 48_000;
const output = resolve(process.argv[2] ?? dirname(fileURLToPath(import.meta.url)));
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A stereo buffer and a way to add a mono voice to it at a time, gain and pan (-1..1). */
function track(seconds: number) {
  const left = new Float64Array(Math.round(seconds * RATE));
  const right = new Float64Array(left.length);
  const add = (time: number, length: number, gain: number, pan: number, voice: (t: number) => number) => {
    const start = Math.round(time * RATE);
    const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < Math.min(Math.round(length * RATE), left.length - start); i++) {
      const v = voice(i / RATE);
      left[start + i]! += v * l;
      right[start + i]! += v * r;
    }
  };
  return { left, right, add };
}

/** The sting: a struck bell on A5 over a soft low A, its octave answering on the right. */
function sting() {
  const { left, right, add } = track(2.4);
  const bell = [
    [1, 1, 1.4],
    [2.76, 0.42, 0.7],
    [5.4, 0.18, 0.35],
    [8.93, 0.08, 0.2],
  ] as const;
  const strike = (t: number) => Math.min(1, t / 0.004);
  add(0, 2.4, 0.3, -0.25, t => {
    let v = 0;
    for (const [ratio, gain, decay] of bell)
      v += gain * Math.exp(-t / decay) * Math.sin(2 * Math.PI * hz(81) * ratio * t);
    return strike(t) * v;
  });
  add(0.09, 2.3, 0.16, 0.5, t => Math.exp(-t / 0.9) * Math.sin(2 * Math.PI * hz(93) * t));
  add(0, 2.4, 0.11, 0, t => {
    const swell = Math.sin(Math.PI * Math.min(1, t / 2.4)) ** 2;
    return swell * (Math.sin(2 * Math.PI * hz(45) * t) + 0.35 * Math.sin(2 * Math.PI * hz(52) * t));
  });
  return { left, right };
}

/** A seeded generator, so the bed's plucks fall the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The bed: 32 s of slow pads in D (Dmaj9, Bm9, Gmaj7, A sus) at 4 s a chord, with sparse plucks
 * from the pentatonic scale above. Episodes trim it to their length and fade it out in audio.json.
 */
function bed() {
  const LENGTH = 32;
  const { left, right, add } = track(LENGTH);
  const chords = [
    [50, 57, 61, 64, 66],
    [47, 54, 57, 61, 62],
    [43, 50, 54, 59, 62],
    [45, 52, 57, 59, 64],
  ];
  for (let bar = 0; bar < LENGTH / 4; bar++)
    for (const [i, note] of chords[bar % 4]!.entries()) {
      const f = hz(note);
      // Each pad note swells in and out over five seconds, so chords cross-fade into each other.
      add(bar * 4, 5, 0.07 / (1 + i * 0.25), (i % 2 ? 0.35 : -0.35) * (i / 4), t => {
        const envelope = Math.sin(Math.PI * Math.min(1, t / 5)) ** 1.5;
        const detune = 1 + 0.0025 * Math.sin(2 * Math.PI * 0.2 * t + i);
        return envelope * (Math.sin(2 * Math.PI * f * t * detune) + 0.25 * Math.sin(4 * Math.PI * f * t));
      });
    }
  const random = rng(7);
  const scale = [62, 64, 66, 69, 71, 74, 76, 78, 81];
  for (let time = 1; time < LENGTH - 2; time += 0.5) {
    if (random() > 0.32) continue;
    const f = hz(scale[Math.floor(random() * scale.length)]!);
    add(
      time,
      1.6,
      0.05,
      random() * 1.6 - 0.8,
      t => Math.min(1, t / 0.006) * Math.exp(-t / 0.45) * Math.sin(2 * Math.PI * f * t),
    );
  }
  return { left, right };
}

/** Normalize to `peak`, write 16-bit stereo WAV to FFmpeg and store it as FLAC. */
function flac(name: string, { left, right }: { left: Float64Array; right: Float64Array }, peak: number) {
  let max = 0;
  for (let i = 0; i < left.length; i++) max = Math.max(max, Math.abs(left[i]!), Math.abs(right[i]!));
  const data = Buffer.alloc(left.length * 4);
  for (let i = 0; i < left.length; i++) {
    data.writeInt16LE(Math.round((left[i]! / max) * peak * 32767), i * 4);
    data.writeInt16LE(Math.round((right[i]! / max) * peak * 32767), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  const ffmpeg = process.env.FRAME_FFMPEG ?? 'ffmpeg';
  const args = [
    '-v',
    'error',
    '-y',
    '-f',
    'wav',
    '-i',
    'pipe:0',
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
  ];
  const result = spawnSync(ffmpeg, [...args, '-flags:a', '+bitexact', '-c:a', 'flac', join(output, name)], {
    input: Buffer.concat([header, data]),
  });
  if (result.status !== 0) throw Error(`${ffmpeg} failed: ${result.stderr}`);
}

flac('sting.flac', sting(), 0.6);
flac('bed.flac', bed(), 0.5);
