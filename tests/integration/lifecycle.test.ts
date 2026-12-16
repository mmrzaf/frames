import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { env, solidScene, workspace } from '../helpers.ts';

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
    readdirSync(build).filter(n => n === '.lock' || n.startsWith('.frame-tmp-')),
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
  assert.ok(existsSync(join(build, '.lock')), 'a killed process cannot clean up');
  assert.ok(processesUsing(build) > 0, 'and its browsers outlive it');
  const r = w.run('render', 'long', '--from', '0', '--to', '12');
  assert.equal(r.ok, true);
  assert.equal(processesUsing(build), 0);
  assert.deepEqual(
    readdirSync(build).filter(n => n === '.lock' || n.startsWith('.frame-tmp-')),
    [],
  );
});
