import assert from 'node:assert/strict';
import {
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
import { test } from 'node:test';
import { cleanProject } from '../../src/clean.ts';
import { safeFile } from '../../src/files.ts';
import { acquireLock } from '../../src/lifecycle.ts';
import { createProject, discover, loadProject, validateId } from '../../src/project.ts';
import { workspace } from '../helpers.ts';

test('production IDs are portable lowercase paths with optional groups', () => {
  assert.deepEqual(validateId('promo/intro-2'), ['promo', 'intro-2']);
  for (const id of [
    '',
    'A',
    'a_b',
    'a--b',
    '-a',
    'a-',
    'a/',
    '/a',
    'a//b',
    '../a',
    'a/./b',
    'a.b',
    'ä',
    `${'a'.repeat(65)}`,
  ])
    assert.throws(() => validateId(id), { code: 'INVALID_ID' }, id);
});

test('new writes a complete production from the template and discovery finds it', t => {
  const w = workspace(t);
  const p = createProject(w.root, 'promo/intro', { durationFrames: 90, title: 'Intro' });
  assert.equal(p.manifest.title, 'Intro');
  assert.equal(p.manifest.durationFrames, 90);
  assert.equal(p.manifest.fps, 30, 'unspecified values come from frame.json');
  for (const name of ['video.json', 'brief.md', 'src/index.ts', 'assets'])
    assert.ok(existsSync(join(p.directory, name)), name);
  assert.equal(
    readFileSync(join(p.directory, 'src/index.ts'), 'utf8'),
    readFileSync(join(w.root, 'template/index.ts'), 'utf8'),
  );
  assert.deepEqual(loadProject(w.root, 'promo/intro'), p);
  assert.deepEqual(
    discover(w.root).projects.map(x => x.id),
    ['promo/intro'],
  );
});

test('examples/ IDs resolve to the examples directory and are discovered with their prefix', t => {
  const w = workspace(t);
  const example = createProject(w.root, 'examples/demo');
  assert.equal(example.directory, join(w.root, 'examples', 'demo'));
  createProject(w.root, 'mine');
  assert.deepEqual(
    discover(w.root).projects.map(p => p.id),
    ['mine', 'examples/demo'],
  );
});

test('nothing is overwritten or nested, and failed creation leaves nothing behind', t => {
  const w = workspace(t);
  const p = createProject(w.root, 'group/first');
  const original = readFileSync(join(p.directory, 'video.json'), 'utf8');
  assert.throws(() => createProject(w.root, 'group/first'), { code: 'EXISTS' });
  assert.throws(() => createProject(w.root, 'group/first/child'), { code: 'NESTED_PRODUCTION' });
  assert.equal(readFileSync(join(p.directory, 'video.json'), 'utf8'), original);
  assert.throws(() => createProject(w.root, 'other', { width: 3 }), { code: 'INVALID_CONFIG' });
  assert.equal(existsSync(join(w.root, 'videos', 'other')), false);
});

test('discovery reports broken productions next to valid ones', t => {
  const w = workspace(t);
  createProject(w.root, 'good');
  mkdirSync(join(w.root, 'videos', 'bad'));
  writeFileSync(join(w.root, 'videos', 'bad', 'video.json'), '{');
  const found = discover(w.root);
  assert.deepEqual(
    found.projects.map(p => p.id),
    ['good'],
  );
  assert.equal(found.invalid[0]?.id, 'bad');
  assert.throws(() => loadProject(w.root, 'missing'), { code: 'NOT_FOUND' });
});

test('symbolic links are never followed for groups, manifests, entries or assets', t => {
  const w = workspace(t);
  const outside = mkdtempSync(join(tmpdir(), 'frame-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, join(w.root, 'videos', 'linked'));
  assert.throws(() => createProject(w.root, 'linked/escape'), { code: 'UNSAFE_PATH' });
  assert.deepEqual(readdirSync(outside), []);
  assert.equal(discover(w.root).invalid[0]?.error, 'symbolic links are not followed');

  const p = createProject(w.root, 'real');
  rmSync(join(p.directory, 'src/index.ts'));
  writeFileSync(join(outside, 'index.ts'), 'export function render() {}');
  symlinkSync(join(outside, 'index.ts'), join(p.directory, 'src/index.ts'));
  assert.throws(() => loadProject(w.root, 'real'), { code: 'UNSAFE_PATH' });

  symlinkSync(outside, join(p.directory, 'assets', 'escape'));
  assert.throws(() => safeFile(p.directory, 'assets/escape/index.ts'), { code: 'UNSAFE_PATH' });
  for (const bad of ['../video.json', 'assets/../video.json', 'assets//x', 'assets/a\\b'])
    assert.throws(() => safeFile(p.directory, bad), { code: 'UNSAFE_PATH' }, bad);
});

test('locks refuse a live owner and reclaim a dead one', t => {
  const w = workspace(t);
  const dir = mkdtempSync(join(w.root, 'lock-'));
  const lock = acquireLock(dir, 'first');
  // Our own pid counts as alive for another acquirer only when written by a different process.
  writeFileSync(
    join(dir, '.lock'),
    JSON.stringify({ pid: process.ppid, operation: 'render', startedAt: 'now', work: null }),
  );
  assert.throws(() => acquireLock(dir, 'second'), { code: 'LOCKED' });
  const work = mkdtempSync(join(dir, 'work-'));
  writeFileSync(
    join(dir, '.lock'),
    JSON.stringify({ pid: 2 ** 22 + 1, operation: 'render', startedAt: 'then', work }),
  );
  const reclaimed = acquireLock(dir, 'third');
  assert.equal(existsSync(work), false, 'a dead run’s work directory is reaped');
  reclaimed.release();
  lock.release();
  assert.equal(existsSync(join(dir, '.lock')), false);
});

test('clean removes build/ only and respects a running render', t => {
  const w = workspace(t);
  const p = createProject(w.root, 'demo');
  mkdirSync(join(p.directory, 'build'));
  writeFileSync(join(p.directory, 'build', 'final.mp4'), 'x');
  writeFileSync(
    join(p.directory, 'build', '.lock'),
    JSON.stringify({ pid: process.ppid, operation: 'render', startedAt: 'now', work: null }),
  );
  assert.throws(() => cleanProject(p), { code: 'LOCKED' });
  rmSync(join(p.directory, 'build', '.lock'));
  assert.deepEqual(cleanProject(p), { ok: true, id: 'demo', removed: true });
  assert.equal(existsSync(join(p.directory, 'build')), false);
  assert.ok(existsSync(join(p.directory, 'src', 'index.ts')));
  assert.deepEqual(cleanProject(p), { ok: true, id: 'demo', removed: false });
});
