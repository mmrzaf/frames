import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashFile } from '../../src/files.ts';
import { probe } from '../../src/tools.ts';
import { averageColor, ffmpeg, frameHashes, pixel, solidScene, workspace, writeTone } from '../helpers.ts';

const buildIsClean = (directory: string) =>
  !readdirSync(join(directory, 'build')).some(n => n.startsWith('.frame-tmp-') || n.startsWith('.lock'));

test('stills, preview, final and partial ranges: sizes, frame counts, local imports, images and cache', t => {
  const w = workspace(t);
  const p = w.production(
    'demo',
    {},
    `import { color } from './palette.ts';
export function render({ root, frame, asset }: { root: HTMLElement; frame: number; asset: (p: string) => string }) {
  root.style.background = color(frame);
  root.innerHTML = '<img style="width:20px;height:20px" src="' + asset('badge.svg') + '">';
}`,
  );
  writeFileSync(
    join(p.directory, 'src', 'palette.ts'),
    'export const color = (n: number) => "rgb(" + (20 + n * 17) + ", 50, 80)";',
  );
  writeFileSync(
    join(p.directory, 'assets', 'badge.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="9" fill="white"/></svg>',
  );

  const stills = w.run('still', 'demo', '--at', '5,6');
  assert.deepEqual(
    stills.stills.map((s: { frame: number }) => s.frame),
    [5, 6],
  );
  assert.ok(existsSync(stills.sheet));
  const [five, six] = stills.stills.map((s: { output: string }) => hashFile(s.output));
  assert.notEqual(five, six);
  assert.deepEqual(
    pixel(stills.stills[0].output, 10, 10),
    [255, 255, 255],
    'the SVG image was decoded before capture',
  );

  const final = w.run('render', 'demo');
  const v = probe(final.output).streams[0]!;
  assert.deepEqual(
    [v.codec_name, v.width, v.height, v.nb_frames, v.pix_fmt],
    ['h264', 320, 180, '12', 'yuv420p'],
  );
  assert.equal(probe(final.output).streams.length, 1, 'no audio.json, no audio stream');

  const preview = w.run('preview', 'demo');
  const pv = probe(preview.output).streams[0]!;
  assert.deepEqual([pv.width, pv.height, pv.nb_frames], [160, 90, '12']);

  const partial = w.run('render', 'demo', '--from', '5', '--to', '8');
  assert.equal(partial.output, join(p.directory, 'build', 'final-5-8.mp4'));
  assert.equal(probe(partial.output).streams[0]!.nb_frames, '3');
  assert.ok(
    Math.abs(averageColor(final.output, 5)[0] - averageColor(partial.output, 0)[0]) <= 3,
    'partial starts at frame 5',
  );

  assert.equal(w.run('render', 'demo').cached, true);
  writeFileSync(final.output, 'corrupt');
  const repaired = w.run('render', 'demo');
  assert.equal(repaired.cached, false, 'a damaged output is never served from cache');
  assert.equal(repaired.sha256, final.sha256, 'rendering is reproducible');

  writeFileSync(
    join(p.directory, 'assets', 'badge.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
  );
  assert.equal(w.run('render', 'demo').cached, false, 'an asset change invalidates the cache');
  assert.ok(buildIsClean(p.directory));
});

test('productions in a group share its shared/ folder: modules, files and sound', t => {
  const w = workspace(t);
  const scene = `import { brand } from '../../shared/style.ts';
export function render({ root }: { root: HTMLElement }) {
  root.innerHTML = '<div style="position:absolute;inset:0;background:' + brand + '"></div><img style="position:absolute;width:40px;height:40px" src="/shared/mark.svg">';
}`;
  const one = w.production('show/ep01', {}, scene);
  w.production('show/ep02', {}, scene);
  const shared = join(w.root, 'videos', 'show', 'shared');
  mkdirSync(shared);
  writeFileSync(join(shared, 'style.ts'), "export const brand: string = '#ff0000';\n");
  writeFileSync(
    join(shared, 'mark.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#0000ff"/></svg>',
  );
  writeTone(join(shared, 'sting.wav'), 0.5, 440);
  writeFileSync(join(one.directory, 'audio.json'), JSON.stringify([{ asset: '../shared/sting.wav' }]));

  assert.deepEqual(
    w.run('list').productions.map((p: { id: string }) => p.id),
    ['show/ep01', 'show/ep02'],
    'shared/ is not a production',
  );
  for (const id of ['show/ep01', 'show/ep02']) {
    const still = w.run('still', id, '--at', '0').stills[0].output;
    assert.deepEqual(pixel(still, 100, 100), [255, 0, 0], `${id} uses the shared style`);
    assert.deepEqual(pixel(still, 20, 20), [0, 0, 255], `${id} shows the shared image`);
  }
  const first = w.run('render', 'show/ep01');
  assert.equal(first.audioTracks, 1, 'the shared sound is mixed');
  assert.equal(w.run('render', 'show/ep01').cached, true);
  writeFileSync(join(shared, 'style.ts'), "export const brand: string = '#00ff00';\n");
  const second = w.run('render', 'show/ep01');
  assert.equal(second.cached, false, 'editing the shared kit re-renders the productions using it');
  assert.ok(averageColor(second.output)[1] > 200);
  assert.equal(w.cli('new', 'show/shared').status, 2, 'the name is reserved');

  const refused = (...args: string[]) => JSON.parse(w.cli(...args, '--json').stdout).error.code;
  writeFileSync(
    join(one.directory, 'audio.json'),
    JSON.stringify([{ asset: '../shared/../ep02/video.json' }]),
  );
  assert.equal(refused('render', 'show/ep01'), 'UNSAFE_PATH', 'audio cannot leave shared/');
  writeFileSync(join(one.directory, 'audio.json'), JSON.stringify([{ asset: '../shared/sting.wav' }]));
  rmSync(join(shared, 'sting.wav'));
  symlinkSync(join(one.directory, 'video.json'), join(shared, 'sting.wav'));
  assert.equal(refused('render', 'show/ep01'), 'UNSAFE_PATH', 'a link inside shared/ is not followed');
});

test('images are checked in the frames that show them, and only there', t => {
  const w = workspace(t);
  const p = w.production(
    'layers',
    {},
    `let layers: HTMLElement[];
export function setup({ root, asset }: { root: HTMLElement; asset: (p: string) => string }) {
  root.innerHTML = ['dot-0.svg', 'dot-1.svg', 'dot-2.svg', 'broken.png']
    .map(name => '<div style="position:absolute;inset:0;display:none"><img style="width:40px;height:40px" src="' + asset(name) + '"></div>')
    .join('');
  layers = [...root.querySelectorAll<HTMLElement>('div')];
}
export function render({ frame }: { frame: number }) {
  layers.forEach((layer, i) => (layer.style.display = i === (frame === 11 ? 3 : frame % 3) ? 'block' : 'none'));
}`,
  );
  writeFileSync(join(p.directory, 'assets', 'broken.png'), 'not an image');
  for (const [i, fill] of ['#ff0000', '#00ff00', '#0000ff'].entries())
    writeFileSync(
      join(p.directory, 'assets', `dot-${i}.svg`),
      `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${fill}"/></svg>`,
    );
  const r = w.run('still', 'layers', '--at', '0,4,8');
  assert.deepEqual(
    r.stills.map((s: { output: string }) => pixel(s.output, 20, 20)),
    [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ],
    'a hidden broken image does not fail other frames',
  );
  const broken = w.cli('still', 'layers', '--at', '11', '--json');
  assert.equal(broken.status, 1);
  assert.match(JSON.parse(broken.stdout).error.message, /broken\.png|decode|pixels/i);
});

test('frames are identical whichever worker renders them, even with clocks, randomness and animations', t => {
  const w = workspace(t);
  w.production(
    'chaos',
    { durationFrames: 36 },
    `let spinner: Animation;
class Stamp extends Date {}
export function setup({ root }: { root: HTMLElement }) {
  root.innerHTML = '<div id="bg" style="position:absolute;inset:0"></div><div id="dot"></div><div id="spin"></div><p></p>';
  const style = 'position:absolute;width:20px;height:20px;background:#fff;top:';
  root.querySelector<HTMLElement>('#dot')!.style.cssText = style + '80px';
  const spin = root.querySelector<HTMLElement>('#spin')!;
  spin.style.cssText = style + '120px';
  spinner = spin.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(280px)' }], { duration: 400, iterations: Infinity });
}
export async function render({ root, frame }: { root: HTMLElement; frame: number }) {
  const stamp = await new Promise<number>(resolve => requestAnimationFrame(resolve));
  root.querySelector<HTMLElement>('#bg')!.style.background = 'hsl(' + Math.floor(Math.random() * 360) + ' 60% 50%)';
  root.querySelector<HTMLElement>('#dot')!.style.left = ((Date.now() / 7 + stamp) % 300) + 'px';
  root.querySelector('p')!.textContent = frame + ' ' + new Stamp().toISOString() + ' ' + Date().slice(0, 15) + ' ' + spinner.currentTime;
}`,
  );
  const one = w.run('render', 'chaos', '--workers', '1');
  assert.equal(one.workers, 1);
  const single = frameHashes(one.output);
  const many = w.run('render', 'chaos', '--workers', '3', '--fresh');
  assert.equal(many.workers, 2, 'workers are capped by frames per worker');
  assert.deepEqual(frameHashes(many.output), single);
  assert.equal(new Set(single).size, 36, 'every frame differs, so the comparison is meaningful');
});

test('audio: several tracks, delays, trims, fades and partial ranges stay sample-aligned', t => {
  const w = workspace(t);
  const p = w.production('sound', { durationFrames: 12 }, solidScene());
  writeTone(join(p.directory, 'assets', 'a.wav'), 0.5, 440);
  writeTone(join(p.directory, 'assets', 'b.wav'), 0.25, 660);
  writeFileSync(
    join(p.directory, 'audio.json'),
    JSON.stringify([
      { asset: 'assets/a.wav', start: 0.25, duration: 0.5, gain: 0.8, fadeIn: 0.05, fadeOut: 0.05 },
      { asset: 'assets/b.wav', start: 0.5, gain: 0.5, trimStart: 0.05, duration: 0.15 },
    ]),
  );
  const pcm = (path: string) =>
    ffmpeg('-i', path, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1');
  const rms = (b: Buffer, from: number, to: number) => {
    let sum = 0;
    let n = 0;
    for (let i = Math.round(from * 48000); i < Math.round(to * 48000) && 4 * i < b.length; i++, n++)
      sum += b.readFloatLE(4 * i) ** 2;
    return Math.sqrt(sum / n);
  };
  const full = w.run('render', 'sound');
  assert.equal(full.audioTracks, 2);
  const a = probe(full.output).streams.find(s => s.codec_type === 'audio')!;
  assert.deepEqual([a.codec_name, a.sample_rate, a.channels], ['aac', '48000', 2]);
  const data = pcm(full.output);
  assert.ok(rms(data, 0.03, 0.17) < 0.005, 'silent before the first cue');
  assert.ok(rms(data, 0.35, 0.45) > 0.02, 'tone after its start');
  assert.ok(rms(data, 0.83, 0.95) < 0.005, 'silent after both tracks end');
  const part = w.run('render', 'sound', '--from', '3', '--to', '9');
  assert.ok(
    Math.abs(rms(data, 0.35, 0.45) - rms(pcm(part.output), 0.1, 0.2)) < 0.01,
    'partial ranges cut the same mix',
  );

  writeFileSync(join(p.directory, 'audio.json'), JSON.stringify([{ asset: 'assets/../video.json' }]));
  assert.equal(JSON.parse(w.cli('render', 'sound', '--json').stdout).error.code, 'UNSAFE_PATH');
  writeFileSync(join(p.directory, 'audio.json'), JSON.stringify([{ asset: 'assets/a.wav', trimStart: 1 }]));
  assert.equal(JSON.parse(w.cli('render', 'sound', '--json').stdout).error.code, 'INVALID_AUDIO');
});

test('Canvas and a seeked local video produce the requested source frames', t => {
  const w = workspace(t);
  const p = w.production(
    'clip',
    {},
    `export async function render({ root, frame, asset, seekVideo }: { root: HTMLElement; frame: number; asset: (s: string) => string; seekVideo: (v: HTMLVideoElement, t: number) => Promise<void> }) {
  let video = root.querySelector('video');
  if (!video) {
    video = document.createElement('video');
    video.src = asset('clip.webm');
    video.muted = true;
    video.style.display = 'none';
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    root.append(video, canvas);
  }
  await seekVideo(video, frame / 12);
  root.querySelector('canvas')!.getContext('2d')!.drawImage(video, 0, 0, 320, 180);
}`,
  );
  // Each source second has its own solid color, so the decoded frame proves which time was shown.
  ffmpeg(
    ...[
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=160x90:r=12:d=0.5',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=160x90:r=12:d=0.5',
    ],
    ...[
      '-filter_complex',
      '[0][1]concat=n=2:v=1',
      '-c:v',
      'libvpx-vp9',
      '-y',
      join(p.directory, 'assets', 'clip.webm'),
    ],
  );
  const r = w.run('render', 'clip');
  const [early, late] = [averageColor(r.output, 2), averageColor(r.output, 9)];
  assert.ok(early[0] > 150 && early[2] < 80, `frame 2 shows red, got ${early}`);
  assert.ok(late[2] > 150 && late[0] < 80, `frame 9 shows blue, got ${late}`);
});

test('a failing frame or missing asset fails the render, keeps the previous output and leaves a log', t => {
  const w = workspace(t);
  const p = w.production('broken', { durationFrames: 3 }, solidScene());
  const good = w.run('render', 'broken');
  const previous = readFileSync(good.output);
  writeFileSync(
    join(p.directory, 'src', 'index.ts'),
    `export function render() { throw Error('intentional test error') }`,
  );
  const failed = JSON.parse(w.cli('render', 'broken', '--json').stdout);
  assert.equal(failed.error.code, 'PAGE_FAILED');
  assert.match(failed.error.message, /intentional test error/);
  assert.deepEqual(readFileSync(good.output), previous);
  assert.match(readFileSync(join(p.directory, 'build', 'final.mp4.log'), 'utf8'), /intentional test error/);
  writeFileSync(
    join(p.directory, 'src', 'index.ts'),
    `export function render({ root }: { root: HTMLElement }) { root.innerHTML = '<img src="/assets/missing.png">'; }`,
  );
  const missing = JSON.parse(w.cli('render', 'broken', '--json').stdout);
  assert.match(missing.error.message, /missing\.png/);
  writeFileSync(
    join(p.directory, 'src', 'index.ts'),
    `export function render({ root }: { root: HTMLElement }) { root.innerHTML = '<img src="https://example.invalid/x.png">'; }`,
  );
  const remote = JSON.parse(w.cli('render', 'broken', '--json').stdout);
  assert.equal(remote.error.code, 'PAGE_FAILED', 'the network is unreachable from a production');
  writeFileSync(join(p.directory, 'src', 'index.ts'), 'export const nothing = 1;');
  assert.match(JSON.parse(w.cli('still', 'broken', '--json').stdout).error.message, /must export a render/);
  assert.deepEqual(readFileSync(good.output), previous);
  assert.ok(buildIsClean(p.directory));
});

test('outputs, metadata and logs replace symlinks instead of writing through them', t => {
  const w = workspace(t);
  const p = w.production('safe', { durationFrames: 2 }, solidScene());
  w.run('still', 'safe', '--at', '0');
  const brief = join(p.directory, 'brief.md');
  const original = readFileSync(brief);
  for (const name of ['final.mp4', 'final.mp4.json', 'final.mp4.log'])
    symlinkSync(brief, join(p.directory, 'build', name));
  const r = w.run('render', 'safe');
  assert.equal(probe(r.output).streams[0]!.nb_frames, '2');
  assert.deepEqual(readFileSync(brief), original);
});

test('portrait, square and @frame/motion helpers through the import map', t => {
  const w = workspace(t);
  const p = w.production(
    'helpers',
    { width: 182, height: 322, durationFrames: 5 },
    `import { tween, ease, random, spring, timeline, noise } from '@frame/motion';
import type { FrameContext } from '@frame/motion';
const shots = timeline([{ id: 'a', duration: 0.2 }, { id: 'b', duration: 0.3 }]);
export function render({ root, frame, time, seed, durationFrames }: FrameContext) {
  const x = tween(frame, 0, 4, 20, 160, ease.inOutCubic) + noise(seed, time);
  const scene = shots.at(time)[0]?.id ?? 'none';
  root.innerHTML = '<svg width="182" height="322"><rect width="182" height="322" fill="' + (scene === 'a' ? '#123456' : '#345612') + '"/>' +
    '<circle cx="' + x + '" cy="' + (50 + random(seed, frame) * 60) + '" r="' + (10 + spring(time) * 10) + '" fill="white"/></svg>' +
    '<p>' + durationFrames + '</p>';
}`,
  );
  const preview = w.run('preview', 'helpers');
  const v = probe(preview.output).streams[0]!;
  assert.deepEqual([v.width, v.height], [92, 162]);
  const [a, b] = [averageColor(preview.output, 0), averageColor(preview.output, 4)];
  assert.notDeepEqual(a, b, 'the timeline switched scenes');
  writeFileSync(join(p.directory, 'video.json'), JSON.stringify({ ...p.manifest, width: 256, height: 256 }));
  const square = w.run('render', 'helpers');
  assert.deepEqual(
    [probe(square.output).streams[0]!.width, probe(square.output).streams[0]!.height],
    [256, 256],
  );
});
