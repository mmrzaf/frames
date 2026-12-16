import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { supportedNode } from '../../src/doctor.ts';
import { workspace } from '../helpers.ts';

const COMMANDS = [
  'doctor',
  'new',
  'list',
  'still',
  'preview',
  'render',
  'studio',
  'capture',
  'media',
  'inspect',
  'compare',
  'verify',
  'clean',
];

test('help: overview, every command, the workflow guide and version', t => {
  const w = workspace(t);
  const overview = w.cli('--help').stdout;
  for (const name of COMMANDS) {
    assert.match(overview, new RegExp(`^  ${name} `, 'mu'), name);
    const help = w.cli('help', name);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^Usage: frame /u);
    assert.equal(w.cli(name, '--help').stdout, help.stdout);
  }
  assert.equal(w.cli('help', 'workflow').stdout, readFileSync(join(w.root, 'docs', 'guide.md'), 'utf8'));
  assert.equal(
    w.cli('--version').stdout.trim(),
    JSON.parse(readFileSync(join(w.root, 'package.json'), 'utf8')).version,
  );
  assert.equal(w.cli('help', '../README.md').status, 2);
});

test('command-line mistakes exit 2 with a JSON error and a hint', t => {
  const w = workspace(t);
  w.production('demo');
  for (const args of [
    ['nope'],
    ['render'],
    ['render', 'demo', 'extra'],
    ['render', 'demo', '--bogus'],
    ['render', 'demo', '--from', 'x'],
    ['render', 'demo', '--from', '5', '--to', '2'],
    ['still', 'demo', '--at', '1.5'],
    ['still', 'demo', '--at', '99'],
    ['new', 'Bad_Id'],
    ['new', 'x', '--frames', '10', '--seconds', '1'],
    ['new', 'x', '--seconds', '0.01'],
    ['inspect', 'demo', '--source', 'draft'],
  ]) {
    const r = w.cli(...args, '--json');
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    const body = JSON.parse(r.stdout);
    assert.equal(body.ok, false);
    assert.ok(body.error.code && body.error.message);
  }
  const missing = JSON.parse(w.cli('render', 'missing', '--json').stdout);
  assert.equal(missing.error.code, 'NOT_FOUND');
  assert.match(missing.error.hint, /frame list/);
});

test('new, list and structured output work from any directory', t => {
  const w = workspace(t);
  const created = w.run(
    'new',
    'promo/clip',
    '--width',
    '640',
    '--height',
    '360',
    '--fps',
    '24',
    '--seconds',
    '2.5',
  );
  assert.deepEqual(created, {
    id: 'promo/clip',
    path: 'videos/promo/clip',
    title: 'clip',
    width: 640,
    height: 360,
    fps: 24,
    durationFrames: 60,
    durationSeconds: 2.5,
  });
  assert.deepEqual(w.run('list').productions, [created]);
  const text = w.cli('list').stdout;
  assert.match(text, /promo\/clip\s+640x360\s+24 fps\s+2\.5 s/);
});

test('list exits 1 when a production is broken', t => {
  const w = workspace(t);
  const p = w.production('demo');
  writeFileSync(join(p.directory, 'video.json'), '{"schemaVersion": 1}');
  const r = w.cli('list', '--json');
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).invalid[0].id, 'demo');
});

test('supported Node versions', () => {
  for (const v of ['v22.18.0', 'v22.99.1', 'v24.0.0', 'v25.1.0']) assert.equal(supportedNode(v), true, v);
  for (const v of ['v22.17.9', 'v23.0.0', 'v20.19.0', 'nonsense']) assert.equal(supportedNode(v), false, v);
});
