import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glFlags } from '../../src/browser/chromium.ts';
import type { Manifest } from '../../src/config.ts';
import { audioArguments, type ResolvedTrack } from '../../src/render/audio.ts';
import { videoProfile } from '../../src/render/profile.ts';
import { pngDimensions } from '../../src/render/validate.ts';

const manifest: Manifest = {
  schemaVersion: 1,
  title: 't',
  width: 322,
  height: 182,
  fps: 12,
  durationFrames: 12,
  seed: 0,
};

test('video profiles: half-open frame ranges, even preview sizes, distinct partial names', () => {
  assert.deepEqual(videoProfile(manifest, 'preview', { from: 2, to: 8 }), {
    mode: 'preview',
    from: 2,
    to: 8,
    width: 162,
    height: 92,
    fps: 12,
    scale: 0.5,
    filename: 'preview-2-8.mp4',
  });
  const final = videoProfile(manifest, 'final');
  assert.equal(final.filename, 'final.mp4');
  assert.deepEqual([final.width, final.height, final.from, final.to], [322, 182, 0, 12]);
  for (const range of [{ from: 2, to: 2 }, { from: -1 }, { to: 13 }, { from: 0.5 }, { from: 12 }])
    assert.throws(() => videoProfile(manifest, 'final', range), { code: 'USAGE' }, JSON.stringify(range));
});

test('audio mix: per-track trim, gain, fades and sample-exact delay, then the rendered interval', () => {
  assert.deepEqual(audioArguments([], 30, 0, 30), ['-map', '0:v:0', '-an']);
  const track: ResolvedTrack = {
    asset: 'assets/a.wav',
    file: '/p/assets/a.wav',
    start: 0.5,
    trimStart: 0.25,
    duration: 2,
    gain: 0.8,
    fadeIn: 0.1,
    fadeOut: 0.2,
  };
  const args = audioArguments([track, { ...track, start: 0, fadeIn: 0, fadeOut: 0 }], 30, 15, 45);
  const graph = args[args.indexOf('-filter_complex') + 1]!;
  assert.match(
    graph,
    /\[1:a:0\]aresample=48000,.*atrim=start=0\.25:duration=2,.*volume=0\.8,afade=t=in:st=0:d=0\.1,afade=t=out:st=1\.8:d=0\.2,adelay=24000S:all=1\[a0\]/,
  );
  assert.match(graph, /\[2:a:0\].*adelay=0S:all=1\[a1\]/);
  assert.doesNotMatch(graph.split(';')[1]!, /afade/);
  assert.match(graph, /amix=inputs=2:duration=longest:normalize=0,apad,atrim=start=0\.5:end=1\.5/);
  assert.deepEqual(args.slice(0, 4), ['-protocol_whitelist', 'file,pipe', '-i', '/p/assets/a.wav']);
});

test('PNG header parsing rejects other data', () => {
  const header = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(header);
  header.writeUInt32BE(640, 16);
  header.writeUInt32BE(360, 20);
  assert.deepEqual(pngDimensions(header), { width: 640, height: 360 });
  assert.throws(() => pngDimensions(Buffer.from('not a png at all, really')), { code: 'INVALID_OUTPUT' });
});

test('FRAME_GL: unset leaves Chromium to choose; gpu and software map to ANGLE backends; others refused', () => {
  assert.deepEqual(glFlags(undefined), []);
  assert.deepEqual(glFlags(''), []);
  assert.ok(glFlags('gpu').includes('--use-angle=vulkan'));
  assert.ok(glFlags('software').includes('--use-angle=swiftshader'));
  assert.throws(() => glFlags('vulkan'), { code: 'INVALID_CONFIG' });
});
