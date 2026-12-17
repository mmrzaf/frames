import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';
import { hashFile } from '../../src/files.ts';
import { pngSize } from '../../src/inspect/report.ts';
import { inspectAudio, parseSignals, verify } from '../../src/inspect/signals.ts';
import { readMedia, resolveSource } from '../../src/inspect/source.ts';
import { compareVisual, inspectVisual, sampleTimes } from '../../src/inspect/visual.ts';
import { createProject, ROOT } from '../../src/project.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'frame-inspection-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, 'reports');
  mkdirSync(out);
  const file = (name: string) => join(root, name);
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', join(ROOT, 'bin/frame'), ...args, '--json'],
      { encoding: 'utf8', timeout: 60000, cwd: root },
    );
  const command = (...args: string[]) => {
    const r = cli(...args);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}\n${r.error}`);
    return JSON.parse(r.stdout);
  };
  const reject = (...args: string[]) => {
    const r = cli(...args);
    assert.notEqual(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.ok(r.stdout, `${r.error}\n${r.stderr}`);
    return { status: r.status, result: JSON.parse(r.stdout) };
  };
  return { root, out, file, cli, command, reject };
}
function ff(args: string[]) {
  const r = spawnSync(
    process.env.FRAME_FFMPEG || 'ffmpeg',
    ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args],
    { timeout: 30000, maxBuffer: 8 * 1024 * 1024 },
  );
  assert.equal(r.status, 0, `${r.stderr}\n${r.error}`);
  return r.stdout;
}
function colorVideo(path: string, duration = 3, width = 160, height = 90) {
  ff([
    '-f',
    'lavfi',
    '-i',
    `color=red:s=${width}x${height}:r=10:d=${duration}`,
    '-vf',
    "drawbox=x=0:y=0:w=iw:h=ih:color=blue:t=fill:enable='gte(t,1.5)'",
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    path,
  ]);
}
function pixel(file: string, x = 0, y = 0): [number, number, number] {
  const b = ff([
    '-threads',
    '2',
    '-i',
    file,
    '-vf',
    `format=rgb24,crop=1:1:${x}:${y}`,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgb24',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ]);
  return [b[0]!, b[1]!, b[2]!];
}
const close = (a: number, b: number, tolerance = 1e-5) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} differs from ${b}`);
test('inspection plans bound overview, sequences and input ranges', t => {
  const { file } = fixture(t),
    path = file('colors.mp4');
  colorVideo(path);
  const media = readMedia(path);
  assert.equal(sampleTimes(media, {}).times.length, 12);
  assert.deepEqual(sampleTimes(media, { from: 0.9, to: 1.2, fps: 10 }), {
    kind: 'sequence',
    times: [0.9, 1, 1.1],
  });
  assert.deepEqual(sampleTimes(media, { at: 0.2 }), { kind: 'frame', times: [0.2] });
  assert.equal(sampleTimes(media, { from: 0, to: 2.4, fps: 10 }).times.length, 24);
  for (const opts of [
    { at: -1 },
    { at: 3 },
    { at: 0, samples: 2 },
    { samples: 13 },
    { samples: 1.5 },
    { from: 0, to: 3, fps: 10 },
    { from: 0, to: 1 },
    { fps: 8 },
    { from: 2, to: 1, fps: 2 },
    { from: 0, to: 4, fps: 2 },
    { from: 0, to: 1, fps: 31 },
    { from: 0, to: 1, fps: 4, samples: 2 },
  ])
    assert.throws(() => sampleTimes(media, opts));
});
test('overview: labeled compact image, actual decoded timestamps, source unchanged, unique report bundles', t => {
  const { file, out, command } = fixture(t),
    path = file('clip with spaces.mp4');
  colorVideo(path);
  const hash = hashFile(path);
  const r = command('inspect', path, '--samples', '4', '--out', out);
  assert.equal(r.kind, 'overview');
  assert.equal(r.samples.length, 4);
  assert.deepEqual(pngSize(r.output), { width: 1344, height: 208 });
  close(r.samples[0]!.actual, 0);
  close(r.samples.at(-1).actual, 2.9);
  const red = pixel(r.output, 168, 90),
    blue = pixel(r.output, 3 * 336 + 168, 90);
  assert.ok(red[0] > 200 && red[2] < 30);
  assert.ok(blue[2] > 200 && blue[0] < 30);
  const saved = JSON.parse(readFileSync(r.report, 'utf8'));
  assert.equal(saved.output, r.output);
  assert.deepEqual(saved.samples, r.samples);
  assert.equal(saved.media.streams[0].codec, 'h264');
  assert.equal(r.sha256, hash);
  const r2 = command('inspect', path, '--samples', '4', '--out', out);
  assert.notEqual(r.output, r2.output);
  assert.equal(hashFile(r.output), hashFile(r2.output));
  assert.equal(hashFile(path), hash);
  assert.ok(readdirSync(out).every(n => n.startsWith('inspect-')));
  assert.deepEqual(readdirSync(join(r.report, '..')).sort(), ['report.json', 'sheet.png']);
});
test('native still and tail fallback preserve decoded pixels and actual PTS', async t => {
  const { file, out } = fixture(t),
    path = file('colors.mp4');
  colorVideo(path);
  const first = await inspectVisual({ path }, { at: 1.4, out }),
    second = await inspectVisual({ path }, { at: 1.5, out }),
    tail = await inspectVisual({ path }, { at: 2.99, out });
  assert.deepEqual(pngSize(first.output), { width: 160, height: 90 });
  close(first.samples[0]!.actual, 1.4);
  close(second.samples[0]!.actual, 1.5);
  assert.ok(pixel(first.output)[0] > 200);
  assert.ok(pixel(second.output)[2] > 200);
  assert.equal(tail.samples[0]!.fallback, true);
  close(tail.samples[0]!.actual, 2.9);
  assert.ok(pixel(tail.output)[2] > 200);
});
test('dense sequence uses half-open seconds and captures color change at requested PTS', async t => {
  const { file, out } = fixture(t),
    path = file('colors.mp4');
  colorVideo(path);
  const r = await inspectVisual({ path }, { from: 1.3, to: 1.7, fps: 10, out });
  assert.equal(r.kind, 'sequence');
  assert.equal(r.samples.length, 4);
  for (const [i, s] of r.samples.entries()) close(s.actual, 1.3 + i / 10);
  assert.ok(pixel(r.output, 168, 90)[0] > 200);
  assert.ok(pixel(r.output, 2 * 336 + 168, 90)[2] > 200);
});
test('comparison pairs matching timeline times and exposes unequal duration and format', async t => {
  const { file, out } = fixture(t),
    a = file('a.mp4'),
    b = file('b.mp4');
  colorVideo(a, 3);
  colorVideo(b, 2, 90, 160);
  const r = await compareVisual({ path: a }, { path: b }, { samples: 3, out });
  assert.equal(r.durationDeltaSeconds, -1);
  assert.deepEqual(r.common, { from: 0, to: 2 });
  assert.equal(r.pairs.length, 3);
  assert.deepEqual(pngSize(r.output), { width: 672, height: 924 });
  for (const p of r.pairs) close(p.a, p.b);
  assert.equal(r.b.video?.width, 90);
  assert.ok(pixel(r.output, 168, 140)[0] > 200);
  assert.ok(pixel(r.output, 336 + 168, 140)[0] > 200);
});
test('audio scan measures near-full-scale samples, silence interval, loudness and waveform', async t => {
  const { file, out, command } = fixture(t),
    path = file('audio.wav');
  ff([
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=if(lt(t\\,0.75)\\,0\\,0.999*sin(2*PI*440*t)):s=48000:d=2',
    '-c:a',
    'pcm_s16le',
    path,
  ]);
  const r = command('inspect', path, '--audio', '--out', out);
  assert.equal(r.present, true);
  assert.deepEqual(pngSize(r.output), { width: 1000, height: 240 });
  assert.ok(r.audio.samplePeakDbfs >= -0.1);
  assert.ok(Number.isFinite(r.audio.rmsDbfs));
  assert.ok(Number.isFinite(r.audio.integratedLufs));
  assert.ok(Number.isFinite(r.audio.truePeakDbtp));
  assert.ok(r.warnings.some((w: { code: string }) => w.code === 'near_full_scale'));
  const silence = r.warnings.find((w: { code: string }) => w.code === 'silence');
  assert.ok(silence);
  close(silence.examples[0]!.start, 0);
  close(silence.examples[0]!.end, 0.75, 0.01);
  const checked = await verify({ path }, out);
  assert.equal(checked.ok, true);
  assert.equal(checked.decodedFrames, null);
  assert.ok(existsSync(checked.log));
});
test('black/freeze warnings are nonfatal; open-ended freezes remain explicit; missing audio is reported', async t => {
  const { file, out } = fixture(t),
    path = file('black.mp4');
  ff([
    '-f',
    'lavfi',
    '-i',
    'color=black:s=160x90:r=10:d=2',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    path,
  ]);
  const result = await verify({ path }, out);
  assert.equal(result.ok, true);
  assert.equal(result.decodedFrames, 20);
  assert.ok(result.warnings.some(w => w.code === 'black' && w.examples[0]!.duration! > 1));
  const freeze = result.warnings.find(w => w.code === 'freeze');
  assert.ok(freeze);
  assert.equal(freeze.examples[0]!.start, 0);
  assert.equal(freeze.examples[0]!.end, null);
  const audio = await inspectAudio({ path }, out);
  assert.equal(audio.present, false);
  assert.equal(audio.output, null);
  assert.equal(audio.audio, null);
  assert.ok(existsSync(audio.report));
  const parsed = parseSignals(
    'silence_start: 1\nsilence_end: 2 | silence_duration: 1\nfreeze_start: 0.5\nfreeze_end: 1.5\nfreeze_start: 2\nblack_start:0 black_end:1 black_duration:1',
    true,
    true,
  );
  assert.deepEqual(parsed.intervals.freeze, [
    { start: 0.5, end: 1.5, duration: 1 },
    { start: 2, end: null, duration: null },
  ]);
  assert.deepEqual(parsed.intervals.silence, [{ start: 1, end: 2, duration: 1 }]);
});
test('production verification checks current full/preview profile, no fallback on missing final, and detects mismatch', async t => {
  const { root, file, out } = fixture(t);
  for (const n of ['frame.json', 'template']) cpSync(join(ROOT, n), file(n), { recursive: true });
  mkdirSync(file('videos'));
  const p = createProject(root, 'demo', {
      width: 160,
      height: 90,
      fps: 10,
      durationFrames: 30,
    }),
    build = join(p.directory, 'build');
  mkdirSync(build);
  const preview = join(build, 'preview.mp4');
  colorVideo(preview, 3, 80, 46);
  assert.equal(resolveSource(root, 'demo').selection, 'preview');
  assert.throws(() => resolveSource(root, 'demo', undefined, true));
  assert.equal((await verify(resolveSource(root, 'demo', 'preview', true), out)).ok, true);
  const final = join(build, 'final.mp4');
  colorVideo(final);
  const source = resolveSource(root, 'demo', undefined, true);
  const valid = await verify(source, out);
  assert.equal(valid.ok, true);
  assert.equal(valid.expected?.frames, 30);
  assert.equal(valid.decodedFrames, 30);
  assert.equal(valid.sha256, hashFile(final));
  const manifest = join(p.directory, 'video.json'),
    m = JSON.parse(readFileSync(manifest, 'utf8'));
  writeFileSync(manifest, JSON.stringify({ ...m, durationFrames: 31 }));
  const invalid = await verify(resolveSource(root, 'demo', undefined, true), out);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.some(e => e.includes('Expected 31')));
  assert.ok(existsSync(invalid.report));
});
test('damaged or invalid input fails safely; CLI errors and output-parent protections', t => {
  const { file, out, reject } = fixture(t),
    path = file('valid.mp4');
  colorVideo(path);
  const originalHash = hashFile(path),
    raw = readFileSync(path),
    broken = file('truncated.mp4');
  writeFileSync(broken, raw.subarray(0, Math.floor(raw.length * 0.8)));
  const failure = reject('verify', broken, '--out', out);
  assert.equal(failure.status, 1);
  assert.equal(failure.result.ok, false);
  if (failure.result.report) {
    assert.ok(existsSync(failure.result.log));
    assert.ok(failure.result.errors.length > 0);
  }
  const bad = file('bad.mp4');
  writeFileSync(bad, 'not a video');
  assert.equal(reject('verify', bad, '--out', out).status, 1);
  const symlink = file('link.mp4');
  symlinkSync(path, symlink);
  assert.equal(reject('inspect', symlink, '--out', out).status, 1);
  const linkedOut = file('linked-out');
  symlinkSync(out, linkedOut, 'dir');
  assert.equal(reject('inspect', path, '--out', linkedOut).status, 1);
  for (const flags of [
    ['--at', '3'],
    ['--from', '0', '--to', '2'],
    ['--audio', '--at', '0'],
    ['--samples', '13'],
    ['--samples', '2', '--samples', '3'],
    ['--source', 'preview'],
    ['--at', '-1'],
    ['--at', 'NaN'],
  ])
    assert.equal(reject('inspect', path, '--out', out, ...flags).status, 2, flags.join(' '));
  assert.equal(reject('compare', path, '--out', out).status, 2);
  assert.equal(reject('compare', path, path, '--samples', '7', '--out', out).status, 2);
  assert.ok(readdirSync(out).every(n => !n.startsWith('.frame-tmp-')));
  assert.equal(hashFile(path), originalHash);
});
test('VFR and nonzero container start report decoded timestamps, not fabricated CFR indices', async t => {
  const { file, out } = fixture(t),
    path = file('vfr.mp4');
  ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=160x90:r=10:d=3',
    '-vf',
    "select='eq(n,0)+eq(n,5)+eq(n,15)+eq(n,29)'",
    '-fps_mode',
    'vfr',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    path,
  ]);
  const r = await inspectVisual({ path }, { at: 0.8, out });
  close(r.samples[0]!.actual, 1.5);
  assert.equal((await verify({ path }, out)).decodedFrames, 4);
  const offset = file('offset.mp4');
  ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=160x90:r=10:d=2',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-output_ts_offset',
    '5',
    offset,
  ]);
  assert.ok(readMedia(offset).start >= 4.99);
  const shifted = await inspectVisual({ path: offset }, { at: 0.7, out });
  close(shifted.samples[0]!.actual, 0.7);
});
test('portrait and non-square-pixel contact sheets keep display proportions', async t => {
  const { file, out } = fixture(t),
    portrait = file('portrait.mp4');
  colorVideo(portrait, 2, 90, 160);
  const p = await inspectVisual({ path: portrait }, { samples: 3, out });
  assert.deepEqual(pngSize(p.output), { width: 3 * 172, height: 308 });
  const wide = file('anamorphic.mp4');
  ff([
    '-f',
    'lavfi',
    '-i',
    'color=red:s=160x90:r=10:d=1',
    '-vf',
    'setsar=2/1',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    wide,
  ]);
  const w = await inspectVisual({ path: wide }, { samples: 1, out });
  assert.deepEqual(pngSize(w.output), { width: 336, height: 118 });
});
test('verification decodes extra streams and handles completely silent audio', async t => {
  const { file, out } = fixture(t),
    multi = file('multi.mkv');
  ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=160x90:r=10:d=2',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=stereo:d=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000:duration=2',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:a',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-c:a',
    'pcm_s16le',
    multi,
  ]);
  const r = await verify({ path: multi }, out);
  assert.equal(r.ok, true);
  assert.equal(r.source.streams, 3);
  assert.equal(r.decodedFrames, 20);
  assert.equal(r.audio?.samplePeakDbfs, null);
  assert.ok(r.warnings.some(w => w.code === 'silence'));
  const silent = await inspectAudio({ path: multi }, out);
  assert.equal(silent.present, true);
  assert.equal(silent.audio?.samplePeakDbfs, null);
  assert.ok(silent.warnings.some(w => w.code === 'silence'));
});
