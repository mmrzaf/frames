// Writes the music, an impact sound and the score for this production:
//   node examples/music-driven/src/sound/build.ts [output directory, default assets/]
// Everything is synthesized here from fixed seeds, so running it again writes the same sound.
// The score lists every note at its exact time; the visuals read it instead of guessing beats.
// Audio is stored as FLAC (lossless, half the size of WAV), encoded bit-exactly by FFmpeg.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BAR, BARS, BEAT, BPM, CHORDS, type Note, SECTIONS } from './song.ts';

const RATE = 48_000;
const LENGTH = BARS * BAR + 2;
const assets = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../../assets'));

/** A seeded generator, so the noise in drums is the same on every run. */
function noiseSource(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const left = new Float32Array(Math.ceil(LENGTH * RATE));
const right = new Float32Array(left.length);

/** Add a mono voice at `time`, panned -1..1. `voice(t)` returns the sample at t seconds in. */
function add(
  time: number,
  seconds: number,
  gain: number,
  pan: number,
  voice: (t: number, i: number) => number,
) {
  const start = Math.round(time * RATE);
  const count = Math.min(Math.round(seconds * RATE), left.length - start);
  const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
  const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < count; i++) {
    const v = voice(i / RATE, i);
    left[start + i]! += v * l;
    right[start + i]! += v * r;
  }
}

/** One-pole low-pass, for warming saws and darkening noise. */
const lowpass = (cutoff: number) => {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / RATE);
  let y = 0;
  return (x: number) => {
    y += a * (x - y);
    return y;
  };
};

const saw = (phase: number) => 2 * (phase - Math.floor(phase + 0.5));

const voices: Record<Note['kind'], (note: Note) => void> = {
  kick: note =>
    add(note.time, 0.45, 0.9 * note.velocity, 0, t => {
      // Pitch falls from 155 Hz to 45 Hz; the phase is its integral.
      const phase = 45 * t + (110 / 28) * (1 - Math.exp(-t * 28));
      return Math.sin(2 * Math.PI * phase) * Math.exp(-t * 7);
    }),
  snare: note => {
    const noise = noiseSource(Math.round(note.time * 1000));
    const tone = lowpass(5000);
    add(note.time, 0.3, 0.45 * note.velocity, 0.1, t => {
      const body = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 30);
      return 0.5 * body + tone(noise()) * Math.exp(-t * 16);
    });
  },
  hat: note => {
    const noise = noiseSource(Math.round(note.time * 1000) + 7);
    const dark = lowpass(7000);
    add(note.time, 0.08, 0.16 * note.velocity, note.time % 1 < 0.5 ? -0.35 : 0.35, t => {
      const x = noise();
      return (x - dark(x)) * Math.exp(-t * 60);
    });
  },
  bass: note => {
    const f = hz(note.pitch!);
    const warm = lowpass(420);
    add(note.time, note.duration, 0.42 * note.velocity, 0, t => {
      const env = Math.min(1, t * 200) * Math.exp(-t * 3.2) * Math.min(1, (note.duration - t) * 60);
      return warm(saw(f * t) + 0.6 * Math.sin(2 * Math.PI * (f / 2) * t)) * env;
    });
  },
  pluck: note => {
    const f = hz(note.pitch!);
    add(note.time, 1.2, 0.16 * note.velocity, Math.sin(note.pitch! * 1.7) * 0.6, t => {
      const env = Math.min(1, t * 400) * Math.exp(-t * 5.5);
      return (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 9)) * env;
    });
  },
  chord: note => {
    for (const [n, pitch] of CHORDS[note.chord!]!.entries()) {
      const f = hz(pitch);
      const warm = lowpass(900 + 300 * n);
      add(note.time, note.duration + 1.5, 0.075 * note.velocity, -0.5 + n * 0.33, t => {
        const env = Math.min(1, t / 0.6) * Math.min(1, Math.max(0, (note.duration + 1.5 - t) / 1.5));
        return warm(saw(f * t) + saw(f * 1.004 * t + 0.3)) * env;
      });
    }
  },
  riser: note => {
    const noise = noiseSource(99);
    let cutoff = lowpass(300);
    add(note.time, note.duration, 0.28 * note.velocity, 0, (t, i) => {
      if (i % 480 === 0) cutoff = lowpass(300 + 9000 * (t / note.duration) ** 2);
      return cutoff(noise()) * (t / note.duration) ** 2;
    });
  },
};

// The score: which voices play in which section, bar by bar.
const notes: Note[] = [];
const push = (note: Note) => notes.push({ ...note, time: Number(note.time.toFixed(6)) });
for (let bar = 0; bar < BARS; bar++) {
  const at = bar * BAR;
  const section = SECTIONS.find(s => bar >= s.from && bar < s.to)!.name;
  const chord = bar % CHORDS.length;
  push({ kind: 'chord', time: at, duration: BAR, velocity: section === 'drop' ? 1 : 0.8, chord });
  const drums = section !== 'intro';
  for (let beat = 0; beat < 4; beat++) {
    const t = at + beat * BEAT;
    if (drums && !(section === 'build' && bar === 7 && beat > 1))
      push({ kind: 'kick', time: t, duration: 0.45, velocity: 1 });
    if (drums && section !== 'groove' && beat % 2 === 1)
      push({ kind: 'snare', time: t, duration: 0.3, velocity: 0.9 });
    if (section === 'drop' || section === 'build')
      for (let sub = 0; sub < (bar >= 12 ? 4 : 2); sub++)
        push({
          kind: 'hat',
          time: t + (sub * BEAT) / (bar >= 12 ? 4 : 2),
          duration: 0.08,
          velocity: sub % 2 ? 0.6 : 1,
        });
  }
  if (section !== 'intro') {
    const root = CHORDS[chord]![0]! - 24;
    for (const [i, step] of [0, 1.5, 2, 3, 3.5].entries())
      push({
        kind: 'bass',
        time: at + step * BEAT,
        duration: 0.4,
        velocity: i === 0 ? 1 : 0.75,
        pitch: root + (i === 3 ? 12 : 0),
      });
  }
  if (section === 'drop') {
    const tones = CHORDS[chord]!.map(p => p + 12);
    for (let i = 0; i < 8; i++) {
      const pitch = tones[(i * 3 + bar) % tones.length]! + (i % 4 === 3 ? 12 : 0);
      push({ kind: 'pluck', time: at + i * (BEAT / 2), duration: 0.25, velocity: i % 2 ? 0.7 : 1, pitch });
    }
  }
}
push({ kind: 'riser', time: 7 * BAR, duration: BAR, velocity: 1 });
notes.sort((a, b) => a.time - b.time || a.kind.localeCompare(b.kind));
for (const note of notes) voices[note.kind](note);

/** Soft-clip to 16-bit stereo PCM in a WAV container. */
function wav(l: Float32Array, r: Float32Array, scale: number): Buffer {
  const data = Buffer.alloc(l.length * 4);
  for (let i = 0; i < l.length; i++) {
    data.writeInt16LE(Math.round(Math.tanh(l[i]! * scale) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.tanh(r[i]! * scale) * 32767), i * 4 + 2);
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
  return Buffer.concat([header, data]);
}

function flac(name: string, pcm: Buffer) {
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
  const result = spawnSync(ffmpeg, [...args, '-flags:a', '+bitexact', '-c:a', 'flac', join(assets, name)], {
    input: pcm,
  });
  if (result.status !== 0) throw Error(`${ffmpeg} failed: ${result.stderr}`);
}

let peak = 0;
for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]!), Math.abs(right[i]!));
flac('music.flac', wav(left, right, 0.9 / peak));

// The final hit, a separate sound placed by audio.json: a low boom with a noisy tail.
left.fill(0);
right.fill(0);
const impact = noiseSource(2024);
const tail = lowpass(1800);
add(0, 2.5, 0.8, 0, t => Math.sin(2 * Math.PI * (38 + 60 * Math.exp(-t * 12)) * t) * Math.exp(-t * 2.2));
add(0, 2.5, 0.35, 0, t => tail(impact()) * Math.exp(-t * 3));
const end = Math.round(2.5 * RATE);
flac('impact.flac', wav(left.subarray(0, end), right.subarray(0, end), 0.85));

writeFileSync(
  join(assets, 'score.json'),
  `${JSON.stringify({ bpm: BPM, bars: BARS, beat: BEAT, bar: BAR, sections: SECTIONS, notes }, null, 1)}\n`,
);
console.log(`${assets}: music.flac ${LENGTH} s, impact.flac 2.5 s, score.json ${notes.length} notes`);
