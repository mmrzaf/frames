import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { workspace } from '../helpers.ts';

// The loop AGENTS.md teaches, end to end, through the CLI only.
test('new → still → preview → inspect → revise → render → inspect → verify', t => {
  const w = workspace(t);
  const id = 'promo/demo';
  const created = w.run('new', id, '--width', '180', '--height', '320', '--fps', '8', '--frames', '8');
  assert.equal(created.durationSeconds, 1);
  const entry = join(w.root, created.path, 'src', 'index.ts');

  const stills = w.run('still', id, '--at', '0,7');
  assert.equal(stills.stills.length, 2);
  assert.ok(existsSync(stills.sheet));

  const preview = w.run('preview', id);
  const before = w.run('inspect', id, '--source', 'preview', '--samples', '4');
  assert.equal(before.sha256, preview.sha256);
  assert.equal(before.samples.length, 4);
  assert.deepEqual([before.source.video.width, before.source.video.height], [90, 160]);

  const source = readFileSync(entry, 'utf8');
  const revised = source.replace("'#d0e9cb'", "'#f4ac52'");
  assert.notEqual(revised, source, 'the template still has the accent color this test edits');
  writeFileSync(entry, revised);
  const second = w.run('preview', id);
  assert.equal(second.cached, false);
  assert.notEqual(second.sha256, preview.sha256);
  const reviewed = w.run('inspect', id, '--source', 'preview', '--samples', '4');
  assert.notDeepEqual(readFileSync(reviewed.output), readFileSync(before.output));

  const final = w.run('render', id);
  assert.equal(final.output, join(w.root, created.path, 'build', 'final.mp4'));
  const review = w.run('inspect', id, '--source', 'final', '--samples', '4');
  assert.equal(review.sha256, final.sha256);
  assert.deepEqual(
    [review.source.video.width, review.source.video.height, review.source.video.frames],
    [180, 320, 8],
  );
  const verified = w.run('verify', id);
  assert.equal(verified.ok, true);
  assert.equal(verified.decodedFrames, 8);
  assert.equal(verified.sha256, final.sha256);
  assert.equal(w.run('inspect', id, '--source', 'preview', '--at', '0.5').sha256, second.sha256);

  const cleaned = w.run('clean', id);
  assert.equal(cleaned.removed, true);
  assert.equal(JSON.parse(w.cli('verify', id, '--json').stdout).error.code, 'NOT_RENDERED');
});
