import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { env, ffmpeg, solidScene, workspace } from '../helpers.ts';

/** Processes whose command line mentions the path: the render's browsers and encoder. */
const processesUsing = (path: string) =>
  spawnSync('pgrep', ['-f', path], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).length;

/** Start a long render and wait until its browsers are producing frames. */
async function startRender(root: string, id: string): Promise<ChildProcess> {
  const child = spawn(
    process.execPath,
    [join(root, 'bin', 'frame'), 'render', id, '--workers', '2', '--fresh'],
    {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
  let progress = '';
  child.stderr!.on('data', chunk => {
    progress += chunk;
  });
  for (let i = 0; i < 300 && !/final [1-9]\d*\//u.test(progress); i++) await sleep(100);
  assert.match(progress, /final [1-9]\d*\//u, 'the render made progress before being stopped');
  return child;
}

test('SIGTERM mid-render stops every browser and the encoder, and leaves no lock or scratch', async t => {
  const w = workspace(t);
  const p = w.production('long', { durationFrames: 1200 }, solidScene('#203040', '#405060', 600));
  const build = join(p.directory, 'build');
  const child = await startRender(w.root, 'long');
  assert.ok(processesUsing(build) > 0);
  child.kill('SIGTERM');
  const [code, signal] = await once(child, 'exit');
  assert.equal(code ?? signal, 143);
  assert.equal(processesUsing(build), 0, 'no orphaned Chromium or FFmpeg');
  assert.deepEqual(
    readdirSync(build).filter(n => n.startsWith('.lock') || n.startsWith('.frame-tmp-')),
    [],
  );
  assert.equal(existsSync(join(build, 'final.mp4')), false, 'nothing partial is published');
});

test('after SIGKILL, the next run reclaims the stale lock and reaps the orphans', async t => {
  const w = workspace(t);
  const p = w.production('long', { durationFrames: 1200 }, solidScene());
  const build = join(p.directory, 'build');
  const child = await startRender(w.root, 'long');
  child.kill('SIGKILL');
  await once(child, 'exit');
  assert.ok(
    readdirSync(build).some(n => n.startsWith('.lock-')),
    'a killed process cannot clean up',
  );
  assert.ok(processesUsing(build) > 0, 'and its browsers outlive it');
  const r = w.run('render', 'long', '--from', '0', '--to', '12');
  assert.equal(r.ok, true);
  assert.equal(processesUsing(build), 0);
  assert.deepEqual(
    readdirSync(build).filter(n => n.startsWith('.lock') || n.startsWith('.frame-tmp-')),
    [],
  );
});

/** A process that takes the lock at `start` (epoch ms), holds it briefly and reports. */
const contender = (lifecycle: string, dir: string, start: number) => `
import { acquireLock } from ${JSON.stringify(lifecycle)};
while (Date.now() < ${start}) {}
try {
  const lock = acquireLock(${JSON.stringify(dir)}, 'race');
  const from = performance.timeOrigin + performance.now();
  for (const until = Date.now() + 150; Date.now() < until; ) {}
  console.log(JSON.stringify({ from, to: performance.timeOrigin + performance.now() }));
  lock.release();
} catch (error) {
  console.log(JSON.stringify({ refused: error.code }));
}`;

test('processes racing for a lock, one of them over a stale claim: exactly one holds it', async t => {
  const w = workspace(t);
  const lifecycle = join(w.root, 'src', 'lifecycle.ts');
  for (const stale of [false, true]) {
    for (let round = 0; round < 4; round++) {
      const dir = mkdtempSync(join(w.root, 'race-'));
      if (stale)
        writeFileSync(
          join(dir, '.lock-a1b2c3d4e5f6'),
          JSON.stringify({ pid: 2 ** 22 + 1, start: null, operation: 'x', startedAt: 'x', work: null }),
        );
      const start = Date.now() + 800;
      const results = await Promise.all(
        Array.from({ length: 6 }, async () => {
          const child = spawn(
            process.execPath,
            ['--input-type=module', '-e', contender(lifecycle, dir, start)],
            {
              stdio: ['ignore', 'pipe', 'inherit'],
            },
          );
          let out = '';
          child.stdout.on('data', chunk => {
            out += chunk;
          });
          await once(child, 'close');
          return JSON.parse(out) as { from?: number; to?: number; refused?: string };
        }),
      );
      const held = results.filter(r => r.from !== undefined);
      assert.ok(held.length >= 1, `round ${round}: someone holds the lock`);
      for (const a of held)
        for (const b of held)
          if (a !== b) assert.ok(a.to! <= b.from! || b.to! <= a.from!, 'no two holders overlap');
      assert.ok(results.every(r => r.from !== undefined || r.refused === 'LOCKED'));
      assert.deepEqual(readdirSync(dir), [], 'every claim and staging file is gone');
    }
  }
});

test('SIGTERM during a long FFmpeg scan stops it at once and leaves no report scratch', async t => {
  const w = workspace(t);
  const video = join(w.root, 'long.mp4');
  ffmpeg(
    ...['-f', 'lavfi', '-i', 'testsrc2=s=960x540:r=30:d=90', '-c:v', 'libx264', '-preset', 'ultrafast'],
    video,
  );
  const out = mkdtempSync(join(w.root, 'out-'));
  const child = spawn(process.execPath, [join(w.root, 'bin', 'frame'), 'verify', video, '--out', out], {
    env,
    stdio: 'ignore',
  });
  // Stop it once its FFmpeg scan is running, the step that used to block signal handling.
  const scanning = () =>
    spawnSync('pgrep', ['-f', '--', `-i ${video}`], { encoding: 'utf8' }).stdout.trim() !== '';
  for (let i = 0; i < 400 && !scanning(); i++) await sleep(25);
  assert.ok(scanning(), 'the scan started');
  const stopped = performance.now();
  child.kill('SIGTERM');
  const [code, signal] = await once(child, 'exit');
  assert.equal(code ?? signal, 143);
  assert.ok(performance.now() - stopped < 1000, 'handled at once, not after the scan');
  assert.equal(scanning(), false, 'the FFmpeg scan is stopped too');
  assert.deepEqual(readdirSync(out), []);
});
