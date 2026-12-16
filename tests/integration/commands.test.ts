import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { env, solidScene, workspace, writeTone } from '../helpers.ts';

test('media analyze: per-frame bands follow the sound and onsets land on the hits', t => {
  const w = workspace(t);
  const p = w.production('beat', { fps: 30, durationFrames: 120 }, solidScene());
  // Four short bass hits at 0.5 s intervals over silence, written sample by sample.
  const rate = 48_000;
  const samples = new Int16Array(rate * 2.25);
  const hits = [0.25, 0.75, 1.25, 1.75];
  for (const at of hits)
    for (let i = 0; i < rate * 0.08; i++)
      samples[Math.round(at * rate) + i] = Math.round(
        Math.sin((2 * Math.PI * 80 * i) / rate) * (1 - i / (rate * 0.08)) * 26000,
      );
  const wav = Buffer.alloc(44);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples.byteLength, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.byteLength, 40);
  writeFileSync(join(p.directory, 'assets', 'beat.wav'), Buffer.concat([wav, Buffer.from(samples.buffer)]));
  writeTone(join(p.directory, 'assets', 'hiss.wav'), 1, 6000, 0.3);

  const r = w.run('media', 'analyze', 'beat', 'assets/beat.wav');
  assert.equal(r.asset, 'assets/beat.analysis.json');
  const a = JSON.parse(readFileSync(join(p.directory, r.asset), 'utf8'));
  assert.equal(a.fps, 30);
  assert.equal(a.frames, Math.ceil(2.25 * 30));
  for (const band of ['level', 'low', 'mid', 'high']) {
    assert.equal(a[band].length, a.frames, band);
    assert.ok(
      a[band].every((v: number) => v >= 0 && v <= 1),
      band,
    );
  }
  assert.equal(a.onsets.length, hits.length, `onsets ${a.onsets}`);
  for (const [i, at] of hits.entries())
    assert.ok(Math.abs(a.onsets[i] - at) <= 1 / 30 + 1e-9, `onset ${a.onsets[i]} vs ${at}`);
  assert.ok(
    a.low[Math.round(0.27 * 30)] > 0.5 && a.low[Math.round(0.6 * 30)] < 0.05,
    'bass energy only during hits',
  );

  const hiss = JSON.parse(
    readFileSync(join(p.directory, w.run('media', 'analyze', 'beat', 'assets/hiss.wav').asset), 'utf8'),
  );
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  assert.ok(
    mean(hiss.high) > 0.8 && hiss.low.every((v: number) => v === 0 || v < 1),
    'a 6 kHz tone is high-band energy',
  );

  for (const bad of ['beat.wav', 'assets/missing.wav', 'assets/../video.json'])
    assert.notEqual(w.cli('media', 'analyze', 'beat', bad).status, 0, bad);
});

test('studio serves the production, its runtime and an input version that changes on edit', async t => {
  const w = workspace(t);
  const p = w.production('demo', {}, solidScene());
  const child = spawn(process.execPath, [join(w.root, 'bin', 'frame'), 'studio', 'demo', '--json'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGTERM'));
  const [line] = (await once(child.stdout!, 'data')) as [Buffer];
  const { url } = JSON.parse(String(line));
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/u);
  const page = await (await fetch(url)).text();
  assert.match(page, /__frame\/host\.html/);
  assert.equal((await fetch(new URL('/__frame/runtime.ts', url))).status, 200);
  assert.equal((await fetch(new URL('/src/index.ts', url))).headers.get('cache-control'), 'no-store');
  const version = await (await fetch(new URL('/__frame/version', url))).text();
  await new Promise(resolve => setTimeout(resolve, 20));
  writeFileSync(join(p.directory, 'src', 'index.ts'), solidScene('#ff0000'));
  assert.notEqual(await (await fetch(new URL('/__frame/version', url))).text(), version);
  child.kill('SIGTERM');
  const [code, signal] = await once(child, 'exit');
  assert.equal(code ?? signal, 143);
});

test('doctor proves a real browser render and reports overridden missing tools', t => {
  const w = workspace(t);
  const healthy = w.run('doctor');
  assert.equal(healthy.ok, true);
  assert.equal(healthy.checks.find((c: { name: string }) => c.name === 'browser-render').status, 'ok');
  const r = spawnSync(process.execPath, [join(w.root, 'bin', 'frame'), 'doctor', '--json'], {
    encoding: 'utf8',
    env: {
      ...env,
      FRAME_FFMPEG: join(w.root, 'missing-ffmpeg'),
      FRAME_CHROMIUM: join(w.root, 'missing-chromium'),
    },
  });
  assert.equal(r.status, 1);
  const missing = JSON.parse(r.stdout);
  assert.equal(missing.ok, false);
  for (const name of ['chromium', 'ffmpeg'])
    assert.equal(missing.checks.find((c: { name: string }) => c.name === name).status, 'error', name);
});
