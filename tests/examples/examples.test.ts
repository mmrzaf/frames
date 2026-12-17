import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { timeline } from '../../src/motion/index.ts';
import { ROOT } from '../../src/project.ts';
import { ffprobePath } from '../../src/tools.ts';
import { ffmpeg, type Workspace, workspace } from '../helpers.ts';

// The examples are documentation that runs. These tests keep what their READMEs promise true:
// each one loads and draws, and the generators and timelines they describe still agree with
// the files committed beside them. They copy the examples into a throwaway checkout, so the real
// examples/ (and its build/ folders) are never written.

const EXAMPLES = readdirSync(join(ROOT, 'examples'), { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort();

/** Every example production: an example folder, or each production in a group (series/ep01). */
const PRODUCTIONS = EXAMPLES.flatMap(name =>
  existsSync(join(ROOT, 'examples', name, 'video.json'))
    ? [name]
    : readdirSync(join(ROOT, 'examples', name))
        .filter(child => existsSync(join(ROOT, 'examples', name, child, 'video.json')))
        .sort()
        .map(child => `${name}/${child}`),
);

function withExamples(t: TestContext): Workspace {
  const w = workspace(t);
  for (const name of EXAMPLES)
    cpSync(join(ROOT, 'examples', name), join(w.root, 'examples', name), {
      recursive: true,
      filter: source => !source.split('/').includes('build'),
    });
  return w;
}

const manifest = (name: string) =>
  JSON.parse(readFileSync(join(ROOT, 'examples', name, 'video.json'), 'utf8'));

/** Mean and spread of a frame's luma at 32×18: a still that drew nothing has no spread. */
function lumaSpread(png: string): number {
  const pixels = ffmpeg('-i', png, '-vf', 'scale=32:18', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1');
  const mean = pixels.reduce((sum, v) => sum + v, 0) / pixels.length;
  return Math.sqrt(pixels.reduce((sum, v) => sum + (v - mean) ** 2, 0) / pixels.length);
}

test('the catalog lists every example, and every example has its README and poster', () => {
  assert.deepEqual(EXAMPLES, [
    'data-explainer',
    'first-light',
    'illustrated-story',
    'interface-demo',
    'kinetic-type',
    'long-form',
    'music-driven',
    'photoreal',
    'procedural',
    'series',
  ]);
  const catalog = readFileSync(join(ROOT, 'examples', 'README.md'), 'utf8');
  for (const name of EXAMPLES) {
    assert.ok(catalog.includes(`](${name}/)`), `examples/README.md links ${name}`);
    assert.ok(existsSync(join(ROOT, 'examples', name, 'README.md')), `${name}/README.md`);
    assert.ok(existsSync(join(ROOT, 'examples', name, 'poster.png')), `${name}/poster.png`);
  }
});

test('every example is listed as valid and draws a still in the middle of the film', t => {
  const w = withExamples(t);
  const listed = w.run<{ productions: { id: string; durationFrames: number }[] }>('list').productions;
  assert.deepEqual(
    listed.map(p => p.id).filter(id => id.startsWith('examples/')),
    PRODUCTIONS.map(name => `examples/${name}`),
    'list shows every example production and nothing else',
  );
  for (const name of PRODUCTIONS) {
    const entry = listed.find(p => p.id === `examples/${name}`);
    assert.ok(entry, `list shows examples/${name}`);
    const frame = Math.floor(entry.durationFrames / 2);
    const r = w.cli('still', `examples/${name}`, '--at', String(frame), '--json');
    const result = JSON.parse(r.stdout);
    // The path tracer needs a GPU (FRAME_GL=gpu) and refuses software WebGL with that advice.
    if (name === 'photoreal' && !result.ok) {
      assert.match(result.error.message, /needs a GPU, but WebGL runs on .*Render with FRAME_GL=gpu/su);
      continue;
    }
    assert.equal(r.status, 0, `still examples/${name}\n${r.stdout}\n${r.stderr}`);
    const png = result.stills[0]!.output;
    const { width, height } = manifest(name);
    const header = readFileSync(png);
    assert.deepEqual(
      [header.readUInt32BE(16), header.readUInt32BE(20)],
      [width, height],
      `${name} still size`,
    );
    assert.ok(lumaSpread(png) > 8, `${name} frame ${frame} shows a picture, not a flat color`);
  }
});

test('long-form: video.json lasts exactly as long as the film timeline', async () => {
  const { FILM } = await import('../../examples/long-form/src/film.ts');
  const { fps, durationFrames } = manifest('long-form');
  assert.equal(durationFrames, Math.ceil(timeline(FILM).duration * fps));
});

test('series: every episode lasts exactly as long as its running order, and shares one format', async () => {
  const { runningOrder } = await import('../../examples/series/shared/running-order.ts');
  const episodes = PRODUCTIONS.filter(name => name.startsWith('series/'));
  assert.ok(episodes.length >= 2, 'the series has its episodes');
  for (const name of episodes) {
    const { BODY } = await import(`../../examples/${name}/src/film.ts`);
    const { width, height, fps, durationFrames } = manifest(name);
    assert.deepEqual([width, height, fps], [1280, 720, 30], `${name} format`);
    assert.equal(durationFrames, Math.ceil(timeline(runningOrder(BODY)).duration * fps), `${name} duration`);
    const film = timeline(runningOrder(BODY));
    const cues = JSON.parse(readFileSync(join(ROOT, 'examples', name, 'audio.json'), 'utf8'));
    assert.deepEqual(
      cues.map((cue: { asset: string; start?: number; duration?: number }) => [
        cue.asset,
        cue.start ?? 0,
        cue.duration && (cue.start ?? 0) + cue.duration,
      ]),
      [
        ['../shared/audio/sting.flac', 0, undefined],
        ['../shared/audio/bed.flac', 1.2, film.duration],
        ['../shared/audio/sting.flac', film.get('end').start, undefined],
      ],
      `${name}: the sting under the ident and the end card, the bed to the last frame`,
    );
  }
});

test('series: the sound generator rewrites the committed sting and bed byte for byte', t => {
  const out = mkdtempSync(join(tmpdir(), 'frame-series-sound-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const r = spawnSync(process.execPath, [join(ROOT, 'examples/series/shared/audio/build.ts'), out], {
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(r.status, 0, r.stderr);
  for (const file of ['sting.flac', 'bed.flac'])
    assert.ok(
      readFileSync(join(out, file)).equals(readFileSync(join(ROOT, 'examples/series/shared/audio', file))),
      `${file} differs from the committed sound`,
    );
});

test('music-driven: the sound generator rewrites the committed music and score byte for byte', t => {
  const out = mkdtempSync(join(tmpdir(), 'frame-music-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const r = spawnSync(process.execPath, [join(ROOT, 'examples/music-driven/src/sound/build.ts'), out], {
    encoding: 'utf8',
    timeout: 120_000,
  });
  assert.equal(r.status, 0, r.stderr);
  for (const file of ['music.flac', 'impact.flac', 'score.json'])
    assert.ok(
      readFileSync(join(out, file)).equals(readFileSync(join(ROOT, 'examples/music-driven/assets', file))),
      `${file} differs from the committed asset`,
    );
});

test('music-driven: media analyze reproduces the committed analysis', t => {
  const w = withExamples(t);
  const analysis = join(w.root, 'examples/music-driven/assets/music.analysis.json');
  const committed = JSON.parse(readFileSync(analysis, 'utf8'));
  rmSync(analysis);
  w.run('media', 'analyze', 'examples/music-driven', 'assets/music.flac');
  assert.deepEqual(JSON.parse(readFileSync(analysis, 'utf8')), committed);
});

test('interface-demo: the recording and its pointer metadata agree with what the film reads', () => {
  const directory = join(ROOT, 'examples/interface-demo/assets/captures/board');
  const metadata = JSON.parse(readFileSync(join(directory, 'metadata.json'), 'utf8'));
  const { width, height, seconds } = metadata.profile;
  const events: { time: number; kind: string; x: number; y: number }[] = metadata.pointerEvents;
  assert.equal(metadata.pointerEventsTruncated, false);
  assert.deepEqual(metadata.warnings, { pageExceptions: 0, httpErrors: 0 });
  // src/index.ts aims its camera and ripples at exactly three clicks: add, start, done.
  assert.equal(events.filter(e => e.kind === 'click').length, 3);
  for (const [i, e] of events.entries()) {
    assert.ok(e.x >= 0 && e.x <= width && e.y >= 0 && e.y <= height, `event ${i} lies inside the page`);
    assert.ok(e.time >= 0 && e.time <= seconds, `event ${i} lies inside the recording`);
    if (i > 0) assert.ok(e.time >= events[i - 1]!.time, `event ${i} is in time order`);
  }
  const probe = spawnSync(
    ffprobePath(),
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      join(directory, 'capture.webm'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(probe.stdout.trim(), `${width},${height}`);
});
