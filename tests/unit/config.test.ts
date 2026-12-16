import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAudio, parseManifest, parseWorkspace } from '../../src/config.ts';

const format = { width: 1920, height: 1080, fps: 30, durationFrames: 150, seed: 7 };
const manifest = { schemaVersion: 1, title: 'Example', ...format };

test('workspace defaults are parsed exactly, without coercion', () => {
  assert.deepEqual(parseWorkspace({ schemaVersion: 1, defaults: format }), {
    schemaVersion: 1,
    defaults: format,
  });
  for (const bad of [
    null,
    [],
    { schemaVersion: 2, defaults: format },
    { schemaVersion: 1, defaults: { ...format, width: '1920' } },
    { schemaVersion: 1, defaults: { ...format, extra: true } },
    { schemaVersion: 1, defaults: { ...format, fps: 0 } },
    { schemaVersion: 1 },
  ])
    assert.throws(() => parseWorkspace(bad), { code: 'INVALID_CONFIG' });
});

test('manifest bounds: even sizes, integer frames and fps, exact keys, single-line title', () => {
  assert.deepEqual(parseManifest(manifest), manifest);
  assert.equal(parseManifest({ ...manifest, width: 1080, height: 1920 }).height, 1920);
  for (const change of [
    { width: 1919 },
    { height: 0 },
    { width: 8194 },
    { fps: 121 },
    { fps: 29.97 },
    { durationFrames: 0 },
    { durationFrames: 1.5 },
    { seed: -1 },
    { seed: 2 ** 32 },
    { title: '' },
    { title: 'two\nlines' },
    { title: 'x'.repeat(201) },
    { extra: true },
    { schemaVersion: 2 },
  ])
    assert.throws(
      () => parseManifest({ ...manifest, ...change }),
      { code: 'INVALID_CONFIG' },
      JSON.stringify(change),
    );
  const { title: _, ...untitled } = manifest;
  assert.throws(() => parseManifest(untitled), /missing field "title"/);
});

test('audio tracks default sensibly and refuse anything ambiguous', () => {
  assert.deepEqual(parseAudio([{ asset: 'assets/a.wav' }], 5), [
    { asset: 'assets/a.wav', start: 0, trimStart: 0, duration: undefined, gain: 1, fadeIn: 0, fadeOut: 0 },
  ]);
  const full = {
    asset: 'assets/a.wav',
    start: 1,
    trimStart: 0.5,
    duration: 2,
    gain: 0.5,
    fadeIn: 0.25,
    fadeOut: 0.5,
  };
  assert.deepEqual(parseAudio([full], 5), [full]);
  for (const bad of [
    {},
    [{}],
    [{ asset: 'a.wav' }],
    [{ asset: 'assets/a.wav', start: 5 }],
    [{ asset: 'assets/a.wav', gain: 9 }],
    [{ asset: 'assets/a.wav', gain: '1' }],
    [{ asset: 'assets/a.wav', duration: 1, fadeIn: 0.6, fadeOut: 0.6 }],
    [{ asset: 'assets/a.wav', volume: 1 }],
    [{ asset: 'assets/a.wav', start: Number.NaN }],
    Array.from({ length: 65 }, () => ({ asset: 'assets/a.wav' })),
  ])
    assert.throws(() => parseAudio(bad, 5), { code: 'INVALID_CONFIG' }, JSON.stringify(bad).slice(0, 80));
});
