import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  audioCue,
  bezier,
  cameraMatrix,
  cameraTransform,
  clamp,
  clip,
  crossfade,
  ease,
  escapeHtml,
  fade,
  fitRect,
  focusCamera,
  graphemes,
  keyframes,
  lerp,
  noise,
  progress,
  random,
  revealText,
  rng,
  seconds,
  shake,
  spring,
  stagger,
  timeline,
  tween,
  vec,
  wrapText,
} from '../../src/motion/index.ts';

const near = (a: number, b: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
test('normalization, interpolation and clamped endpoints', () => {
  assert.equal(clamp(-1), 0);
  assert.equal(clamp(4, 1, 3), 3);
  assert.equal(lerp(10, 20, 1.5), 25);
  assert.equal(progress(9, 10, 20), 0);
  assert.equal(progress(15, 10, 20), 0.5);
  assert.equal(progress(20, 10, 20), 1);
  assert.equal(progress(1, 2, 2), 0);
  assert.equal(progress(2, 2, 2), 1);
  for (const f of [
    () => progress(1, 2, 1),
    () => clamp(NaN),
    () => clamp(1, 3, 2),
    () => lerp(1, Infinity, 0),
  ])
    assert.throws(f, RangeError);
});
test('all named easings are finite and exact at boundaries', () => {
  for (const fn of Object.values(ease)) {
    near(fn(0), 0);
    near(fn(1), 1);
    for (let i = 0; i <= 100; i++) assert.ok(Number.isFinite(fn(i / 100)));
  }
  near(ease.inOutCubic(0.5), 0.5);
  assert.ok(ease.outBack(0.7) > 1);
  near(tween(5, 0, 10, 20, 40, ease.inCubic), 22.5);
});
test('keyframes hold boundaries, use outgoing easing and reject unsorted keys', () => {
  const keys = [
    { at: 0, value: 10, ease: ease.inCubic },
    { at: 2, value: 30 },
    { at: 3, value: 20 },
  ];
  near(keyframes(-2, keys), 10);
  near(keyframes(1, keys), 12.5);
  near(keyframes(2, keys), 30);
  near(keyframes(2.5, keys), 25);
  near(keyframes(4, keys), 20);
  assert.throws(() => keyframes(1, []));
  assert.throws(() =>
    keyframes(0, [
      { at: 1, value: 1 },
      { at: 1, value: 2 },
    ]),
  );
});
test('stagger, half-open clips and fades use consistent boundaries', () => {
  assert.equal(stagger(3, 2, 0, 2, 1), 0.5);
  assert.throws(() => stagger(3, -1, 0, 2, 1));
  assert.deepEqual(clip(2, 2, 3), { active: true, localTime: 0, progress: 0 });
  assert.deepEqual(clip(5, 2, 3), { active: false, localTime: 3, progress: 1 });
  assert.equal(fade(1, 0, 4, 2, 1), 0.5);
  assert.equal(fade(3.5, 0, 4, 2, 1), 0.5);
  assert.equal(fade(4, 0, 4), 0);
  assert.throws(() => fade(1, 0, 2, 2, 2));
  for (let i = 0; i <= 20; i++) {
    const v = crossfade(i / 10, 0, 2, ease.outBack);
    near(v.incoming + v.outgoing, 1);
    assert.ok(v.incoming >= 0 && v.incoming <= 1);
  }
});
test('spring is analytical in under-, critical- and over-damped regimes', () => {
  for (const damping of [2, 20, 40]) {
    const o = { mass: 1, stiffness: 100, damping, velocity: 0.5 };
    near(spring(0, o), 0);
    near(spring(1e-6, o) / 1e-6, 0.5, 1e-4);
    near(spring(20, o), 1, 1e-7);
    const t = 0.17,
      h = 1e-4,
      x = spring(t, o),
      d = (spring(t + h, o) - spring(t - h, o)) / (2 * h),
      dd = (spring(t + h, o) - 2 * x + spring(t - h, o)) / (h * h);
    near(dd + damping * d + 100 * (x - 1), 0, 0.001);
  }
  near(spring(0.2, { mass: 1, stiffness: 100, damping: 20 }), 1 - 3 * Math.exp(-2));
  near(spring(Math.PI / 10, { stiffness: 100, damping: 0 }), 2);
  assert.throws(() => spring(1, { mass: 0 }));
  assert.throws(() => spring(1, { damping: -1 }));
});
test('vector, Bézier and aspect-fit geometry', () => {
  assert.deepEqual(vec.add([1, 2], [3, 4]), [4, 6]);
  assert.deepEqual(vec.normalize([0, 0]), [0, 0]);
  near(vec.length([3, 4]), 5);
  const rotated = vec.rotate([1, 0], Math.PI / 2);
  near(rotated[0], 0);
  near(rotated[1], 1);
  assert.deepEqual(bezier([0, 0], [0, 4], [4, 4], [4, 0], 0.5), [2, 3]);
  const a = { x: 0, y: 0, width: 160, height: 90 },
    b = { x: 10, y: 20, width: 100, height: 100 };
  assert.deepEqual(fitRect(a, b), { x: 10, y: 41.875, width: 100, height: 56.25 });
  const c = fitRect(a, b, 'cover');
  near(c.height, 100);
  near(c.x + c.width / 2, 60);
  assert.throws(() => fitRect({ ...a, width: 0 }, b));
});
test('indexed randomness is order-independent and local generator agrees', () => {
  const seq = rng(42),
    values = Array.from({ length: 100 }, () => seq());
  assert.equal(new Set(values).size, 100);
  for (let i = 99; i >= 0; i--) {
    assert.equal(values[i], random(42, i));
    assert.ok(values[i]! >= 0 && values[i]! < 1);
  }
  assert.notEqual(random(41, 1), random(42, 1));
  assert.throws(() => random(-1));
  assert.throws(() => random(1, 0.5));
});
test('camera maps its center to viewport center, rotation and offset are explicit', () => {
  const m = cameraMatrix(320, 180, { center: [10, 20], zoom: 2, rotation: Math.PI / 2, offset: [3, 4] });
  near(m[0] * 10 + m[2] * 20 + m[4], 163);
  near(m[1] * 10 + m[3] * 20 + m[5], 94);
  assert.equal(cameraTransform(320, 180, { center: [160, 90] }), 'matrix(1,0,0,1,0,0)');
  const focused = focusCamera(320, 180, { x: 0, y: 0, width: 100, height: 100 }, 10);
  assert.deepEqual(focused, { center: [50, 50], zoom: 1.6 });
  assert.throws(() => focusCamera(320, 180, { x: 0, y: 0, width: 100, height: 100 }, 90));
  assert.deepEqual(shake(0.5, 12), shake(0.5, 12));
  for (const v of shake(0.1, 12, 5)) assert.ok(Math.abs(v) <= 5);
  const left = shake(0.5 - 1e-6, 42),
    right = shake(0.5 + 1e-6, 42);
  assert.ok(vec.distance(left, right) < 1e-5);
});
test('typography preserves graphemes and supports wrapping and escaping', () => {
  const text = 'A👩‍💻e\u0301';
  assert.equal(graphemes(text).length, 3);
  assert.equal(revealText(text, 0.7), 'A👩‍💻');
  assert.equal(revealText(text, 1), text);
  assert.equal(escapeHtml('<&"\'>'), '&lt;&amp;&quot;&#39;&gt;');
  assert.deepEqual(
    wrapText('one two\n\nabcdef', 3, s => s.length),
    ['one', 'two', '', 'abc', 'def'],
  );
  assert.deepEqual(
    wrapText('👩‍💻', 1, s => s.length),
    ['👩‍💻'],
  );
  assert.throws(() => wrapText('a', 1, () => NaN));
});
test('audio cue builds an audio.json track in absolute seconds', () => {
  assert.equal(seconds(45, 30), 1.5);
  assert.deepEqual(audioCue('assets/tone.wav', 15, 30, { gain: 0.4, duration: 1, fadeIn: 0.1 }), {
    asset: 'assets/tone.wav',
    start: 0.5,
    gain: 0.4,
    duration: 1,
    fadeIn: 0.1,
  });
  for (const f of [
    () => audioCue('../secret', 0, 30),
    () => audioCue('assets/../file', 0, 30),
    () => audioCue('assets/a.wav', 0.1, 30),
    () => audioCue('assets/a.wav', 0, 0),
    () => audioCue('assets/a.wav', 0, 30, { duration: 1, fadeOut: 2 }),
  ])
    assert.throws(f, RangeError);
});

test('timeline places scenes end to end, with overlaps for transitions', () => {
  const t = timeline([
    { id: 'intro', duration: 2 },
    { id: 'body', duration: 4, overlap: 0.5 },
    { id: 'outro', duration: 1 },
  ]);
  assert.equal(t.duration, 6.5);
  assert.deepEqual(
    t.scenes.map(s => [s.id, s.start, s.end]),
    [
      ['intro', 0, 2],
      ['body', 1.5, 5.5],
      ['outro', 5.5, 6.5],
    ],
  );
  assert.deepEqual(
    t.at(0).map(s => s.id),
    ['intro'],
  );
  const during = t.at(1.75);
  assert.deepEqual(
    during.map(s => s.id),
    ['intro', 'body'],
  );
  assert.equal(during[0]!.exit, 0.5);
  assert.equal(during[1]!.enter, 0.5);
  assert.equal(during[1]!.time, 0.25);
  const body = t.at(3)[0]!;
  assert.equal(body.enter, 1);
  assert.equal(body.exit, 0);
  assert.equal(body.progress, 0.375);
  assert.deepEqual(t.at(6.5), [], 'half-open: nothing at the very end');
  assert.equal(t.get('outro').start, 5.5);
  assert.throws(() => t.get('missing' as 'intro'));
  for (const bad of [
    [],
    [{ id: 'a', duration: 0 }],
    [{ id: 'a', duration: 1, overlap: 0.5 }],
    [
      { id: 'a', duration: 1 },
      { id: 'a', duration: 1 },
    ],
    [
      { id: 'a', duration: 1 },
      { id: 'b', duration: 3, overlap: 2 },
    ],
  ])
    assert.throws(() => timeline(bad), RangeError, JSON.stringify(bad));
});

test('noise is smooth, bounded, seeded and order-independent', () => {
  const samples = Array.from({ length: 400 }, (_, i) => noise(9, i * 0.05, 1.3, 2.7));
  assert.ok(samples.every(v => v >= -1 && v <= 1));
  assert.ok(Math.max(...samples) - Math.min(...samples) > 0.5, 'varies');
  for (let i = 1; i < samples.length; i++)
    assert.ok(Math.abs(samples[i]! - samples[i - 1]!) < 0.2, 'continuous');
  assert.equal(noise(9, 3.25), noise(9, 3.25));
  assert.notEqual(noise(9, 3.25), noise(10, 3.25));
  assert.equal(noise(4, 2, 0, 0), noise(4, 2), 'integer lattice points are exact');
  assert.throws(() => noise(1, Number.NaN));
});
