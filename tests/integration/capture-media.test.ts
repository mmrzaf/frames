import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { captureProfile } from '../../src/capture/index.ts';
import type { PointerEventSample } from '../../src/capture/page.ts';
import { hashFile } from '../../src/files.ts';
import { readMedia } from '../../src/media/index.ts';
import { createProject, ROOT } from '../../src/project.ts';

const env = { ...process.env, ...(process.getuid?.() === 0 ? { FRAME_NO_SANDBOX: '1' } : {}) };
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'frame-capture-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }));
  for (const name of ['frame.json', 'package.json', 'package-lock.json', 'template', 'bin', 'src'])
    cpSync(join(ROOT, name), join(root, name), { recursive: true });
  mkdirSync(join(root, 'videos'));
  const project = createProject(root, 'test', { width: 320, height: 180, fps: 12, durationFrames: 12 });
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', join(root, 'bin/frame'), ...args, '--json'],
      { encoding: 'utf8', timeout: 90000, env },
    );
  const run = (...args: string[]) => {
    const r = cli(...args);
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}\n${r.error}`);
    return JSON.parse(r.stdout);
  };
  const reject = (...args: string[]) => {
    const r = cli(...args);
    assert.notEqual(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.ok(r.stdout, `${r.error}\n${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  const asset = (name: string) => join(project.directory, 'assets', name);
  const source = (name: string, code: string) => writeFileSync(join(project.directory, 'src', name), code);
  const html = (body: string) => writeFileSync(asset('demo.html'), body);
  return { root, project, cli, run, reject, asset, source, html };
}
function ff(args: string[]) {
  const r = spawnSync(process.env.FRAME_FFMPEG || 'ffmpeg', ['-v', 'error', ...args], {
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(r.status, 0, String(r.stderr));
  return r.stdout;
}
function pixel(file: string, frame = 0): [number, number, number] {
  const b = ff([
    '-threads',
    '2',
    '-i',
    file,
    '-vf',
    `select=eq(n\\,${frame}),crop=2:2:0:0,scale=1:1`,
    '-frames:v',
    '1',
    '-pix_fmt',
    'rgb24',
    '-threads',
    '1',
    '-f',
    'rawvideo',
    'pipe:1',
  ]);
  return [b[0]!, b[1]!, b[2]!];
}
const demo = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;background:#17324b;color:white;font:18px sans-serif}button{margin:20px;padding:8px}input{width:120px}body.changed{background:#b13720}</style><button id="toggle">Change</button><form id="form"><input id="text" placeholder="Name"></form><p id="status">Ready</p><p id="submitted"></p><script>document.getElementById('toggle').onclick=()=>{document.body.classList.toggle('changed');document.getElementById('status').textContent='Changed';};document.getElementById('text').addEventListener('keydown',e=>{if(e.key==='Enter')document.getElementById('status').textContent=e.target.value});let inputs=0;document.getElementById('text').addEventListener('input',()=>{document.body.dataset.inputs=++inputs});document.getElementById('form').addEventListener('submit',e=>{e.preventDefault();document.getElementById('submitted').textContent='yes'})</script>`;
test('capture profiles validate sources, viewport and recording bounds', t => {
  const { project } = fixture(t);
  assert.deepEqual(
    captureProfile(project, { name: 'a', url: 'http://localhost:3000', seconds: 1.5, fps: 8 }),
    {
      width: 320,
      height: 180,
      deviceScale: 1,
      mobile: false,
      fps: 8,
      frames: 12,
      seconds: 1.5,
      pixelWidth: 320,
      pixelHeight: 180,
    },
  );
  for (const o of [
    {},
    { url: 'http://a', html: 'assets/a.html' },
    { url: 'file:///tmp/x' },
    { url: 'http://u:p@localhost' },
    { url: 'http:localhost' },
    { url: 'http://localhost', deviceScale: 3 },
    { url: 'http://localhost', width: 4096, deviceScale: 2 },
    { url: 'http://localhost', seconds: 0 },
    { url: 'http://localhost', seconds: 1, width: 319 },
    { url: 'http://localhost', fps: 12 },
  ])
    assert.throws(() => captureProfile(project, { name: 'a', ...o }));
});
test('offline screenshot: real browser interactions, typing, Enter, mobile pixels, provenance and no overwrite', t => {
  const { html, source, run, reject, asset } = fixture(t);
  html(demo);
  source(
    'capture.ts',
    `export async function capture(page:any){await page.waitFor('#toggle');await page.click('#toggle');await page.type('#text','Ex');await page.type('#text','ample',{delay:5});if(await page.evaluate('document.body.dataset.inputs')!=='6')throw Error('Expected one input event for Ex and one per character of ample');await page.press('Enter');if(await page.evaluate('document.querySelector("#status").textContent')!=='Example')throw Error('Interaction did not happen');if(await page.evaluate('document.querySelector("#submitted").textContent')!=='yes')throw Error('Enter did not submit the form');}`,
  );
  const result = run(
    'capture',
    'test',
    '--name',
    'state',
    '--html',
    'assets/demo.html',
    '--script',
    'src/capture.ts',
    '--ready',
    '#toggle',
    '--device-scale',
    '2',
    '--mobile',
  );
  const meta = readMedia(result.output);
  assert.equal(meta.streams[0]!.width, 640);
  assert.equal(meta.streams[0]!.height, 360);
  const rgb = pixel(result.output);
  assert.ok(rgb[0] > rgb[2] + 70);
  const saved = JSON.parse(readFileSync(asset('captures/state/metadata.json'), 'utf8')) as {
    output: string;
    source: string;
    profile: { mobile: boolean };
    pointerEvents: PointerEventSample[];
  };
  assert.equal(saved.output, 'assets/captures/state/capture.png');
  assert.equal(saved.source, 'assets/demo.html');
  assert.equal(saved.profile.mobile, true);
  assert.equal(saved.pointerEvents.filter(e => e.kind === 'click').length, 3);
  assert.ok(saved.pointerEvents.every(e => e.x >= 0 && e.x < 320 && e.y >= 0 && e.y < 180));
  const before = readFileSync(result.output);
  assert.equal(
    reject('capture', 'test', '--name', 'state', '--html', 'assets/demo.html').error.code,
    'EXISTS',
  );
  assert.deepEqual(readFileSync(result.output), before);
});
test('silent recording changes state and is consumed as a deterministic render asset', t => {
  const { html, source, run } = fixture(t);
  html(demo);
  source(
    'capture.ts',
    `export async function capture(page:any){await page.wait(350);await page.click('#toggle');await page.wait(150);}`,
  );
  const r = run(
    'capture',
    'test',
    '--name',
    'clip',
    '--html',
    'assets/demo.html',
    '--script',
    'src/capture.ts',
    '--seconds',
    '1.75',
    '--fps',
    '8',
  );
  assert.equal(r.profile.frames, 14);
  const meta = readMedia(r.output);
  assert.equal(meta.duration, 1.75);
  assert.equal(meta.streams.length, 1);
  assert.equal(meta.streams[0]!.codec, 'vp9');
  assert.equal(meta.streams[0]!.fps, 8);
  assert.ok(r.repeatedFrames < 14);
  assert.ok(
    (r.pointerEvents as PointerEventSample[]).some(
      e => e.kind === 'click' && e.time >= 0.35 && e.time < 1.75,
    ),
  );
  const first = pixel(r.output, 0),
    last = pixel(r.output, 13);
  assert.ok(first[2] > first[0] + 30, `first ${first}`);
  assert.ok(last[0] > last[2] + 70, `last ${last}`);
  source(
    'index.ts',
    `let v:HTMLVideoElement,c:HTMLCanvasElement;export function setup({root,asset}:any){v=document.createElement('video');v.src=asset('captures/clip/capture.webm');v.style.display='none';v.muted=true;v.preload='auto';c=document.createElement('canvas');c.width=320;c.height=180;root.append(v,c)}export async function render({time,seekVideo}:any){await seekVideo(v,time);c.getContext('2d')!.drawImage(v,0,0,320,180)}`,
  );
  const [a, b] = run('still', 'test', '--at', '0,11').stills.map((s: { output: string }) => s.output);
  const ar = pixel(a),
    br = pixel(b);
  assert.ok(ar[2] > ar[0] + 30, `rendered first ${ar}`);
  assert.ok(br[0] > br[2] + 70, `rendered last ${br}`);
  const stillHash = hashFile(b);
  run('still', 'test', '--at', '11');
  assert.equal(hashFile(b), stillHash, 'a seeked capture renders reproducibly');
});
test('URL capture uses actual navigation and fails closed under managed browser policy', async t => {
  const { root, asset } = fixture(t);
  let hits = 0;
  const server = createServer((_req, res) => {
    hits++;
    res
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end('<!doctype html><style>body{margin:0;background:rgb(20,40,180)}</style><main>Local demo</main>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(
    () =>
      new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = `http://127.0.0.1:${addr.port}/?token=redacted`;
  const args = [
    '--disable-warning=ExperimentalWarning',
    join(root, 'bin/frame'),
    'capture',
    'test',
    '--name',
    'http',
    '--url',
    url,
    '--json',
  ];
  const exec = promisify(execFile);
  let result: {
    ok: boolean;
    source: string;
    finalUrl: string;
    output: string;
    error: { code: string; message: string };
  };
  try {
    const r = await exec(process.execPath, args, { env, timeout: 60000 });
    result = JSON.parse(r.stdout);
  } catch (e) {
    result = JSON.parse((e as { stdout: string }).stdout);
    assert.equal(result.error.code, 'CAPTURE_NAVIGATION');
    assert.match(result.error.message, /ERR_BLOCKED_BY_ADMINISTRATOR/);
    assert.notEqual(
      process.env.FRAME_REQUIRE_LIVE_CAPTURE,
      '1',
      'Successful URL capture required, but the browser policy blocks navigation',
    );
    assert.equal(existsSync(asset('captures/http')), false);
    assert.equal(hits, 0);
    t.diagnostic(
      'Managed Chromium policy blocked actual URL navigation (expected fail-closed branch; successful live URL capture NOT verified here).',
    );
    return;
  }
  assert.ok(hits > 0);
  assert.ok(result.ok);
  assert.equal(result.source, `http://127.0.0.1:${addr.port}/`);
  assert.ok(!result.finalUrl.includes('token'));
  const rgb = pixel(result.output);
  assert.ok(rgb[2] > rgb[0] + 100);
  t.diagnostic('Successful loopback HTTP navigation and screenshot verified.');
});
test('capture rejects unsafe paths, blocked offline resources and script errors without publishing', t => {
  const { asset, html, source, reject, project } = fixture(t);
  html(demo);
  assert.equal(reject('capture', 'test', '--name', 'bad', '--url', 'file:///etc/passwd').error.code, 'USAGE');
  assert.equal(
    reject('capture', 'test', '--name', '../bad', '--html', 'assets/demo.html').error.code,
    'USAGE',
  );
  assert.equal(
    reject('capture', 'test', '--name', 'bad', '--html', 'assets/../video.json').error.code,
    'USAGE',
  );
  symlinkSync(asset('demo.html'), asset('link.html'));
  assert.equal(
    reject('capture', 'test', '--name', 'bad', '--html', 'assets/link.html').error.code,
    'UNSAFE_PATH',
  );
  source('fail.ts', `export function capture(){throw Error('intentional script failure')}`);
  assert.match(
    reject('capture', 'test', '--name', 'bad', '--html', 'assets/demo.html', '--script', 'src/fail.ts').error
      .message,
    /intentional script failure/,
  );
  assert.equal(existsSync(asset('captures/bad')), false);
  html('<!doctype html><img src="http://127.0.0.1:1/forbidden.png">');
  assert.equal(
    reject('capture', 'test', '--name', 'bad', '--html', 'assets/demo.html').error.code,
    'CAPTURE_OFFLINE',
  );
  assert.equal(existsSync(asset('captures/bad')), false);
  assert.ok(!readdirSync(project.directory).some(n => n.startsWith('.frame-tmp-')));
});
test('media probe, video trim/resize/FPS, PNG extraction and 48 kHz stereo WAV', t => {
  const { asset, run } = fixture(t);
  const original = asset('original.mp4');
  ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=12:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=44100:duration=2',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    '-y',
    original,
  ]);
  const before = readFileSync(original);
  const input = run('media', 'probe', original);
  assert.equal(input.streams.length, 2);
  assert.equal(input.duration, 2);
  const v = run(
    'media',
    'prepare',
    'test',
    '--input',
    original,
    '--name',
    'video',
    '--kind',
    'video',
    '--from',
    '0.5',
    '--duration',
    '1',
    '--width',
    '160',
    '--height',
    '160',
    '--fps',
    '8',
  );
  assert.equal(v.media.streams.length, 1);
  assert.equal(v.media.streams[0].codec, 'vp9');
  assert.equal(v.media.streams[0].width, 160);
  assert.equal(v.media.streams[0].height, 160);
  assert.equal(v.media.streams[0]!.fps, 8);
  assert.ok(Math.abs(v.media.duration - 1) < 0.02);
  assert.ok(pixel(v.output)[0] < 8);
  const a = run(
    'media',
    'prepare',
    'test',
    '--input',
    original,
    '--name',
    'audio',
    '--kind',
    'audio',
    '--from',
    '0.5',
    '--duration',
    '0.75',
  );
  assert.equal(a.media.streams[0].codec, 'pcm_s16le');
  assert.equal(a.media.streams[0].sampleRate, 48000);
  assert.equal(a.media.streams[0].channels, 2);
  assert.ok(Math.abs(a.media.duration - 0.75) < 0.002);
  const samples = ff(['-i', a.output, '-ac', '1', '-f', 's16le', 'pipe:1']);
  assert.equal(samples.length, 36000 * 2);
  assert.ok(samples.some(n => n > 20));
  const p = run(
    'media',
    'prepare',
    'test',
    '--input',
    original,
    '--name',
    'still',
    '--kind',
    'image',
    '--from',
    '1',
    '--width',
    '160',
    '--height',
    '90',
  );
  assert.equal(p.media.streams[0].codec, 'png');
  assert.equal(p.media.streams[0].width, 160);
  assert.equal(p.media.streams[0].height, 90);
  assert.deepEqual(readFileSync(original), before);
});
test('media prepare validates intervals, symlinks, missing streams and named outputs', t => {
  const { asset, run, reject, project } = fixture(t);
  const wav = asset('tone.wav');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=1', '-y', wav]);
  const base = ['media', 'prepare', 'test', '--input', wav, '--name', 'sound', '--kind', 'audio'];
  assert.equal(reject(...base, '--duration', '2').error.code, 'USAGE');
  assert.equal(reject(...base, '--width', '200').error.code, 'USAGE');
  assert.equal(
    reject('media', 'prepare', 'test', '--input', wav, '--name', 'bad', '--kind', 'video').error.code,
    'MEDIA_FAILED',
  );
  const r = run(...base),
    before = readFileSync(r.output);
  assert.equal(reject(...base).error.code, 'EXISTS');
  assert.deepEqual(readFileSync(r.output), before);
  symlinkSync(wav, asset('alias.wav'));
  assert.equal(reject('media', 'probe', asset('alias.wav')).error.code, 'UNSAFE_PATH');
  writeFileSync(asset('broken.mp4'), 'not media');
  assert.equal(reject('media', 'probe', asset('broken.mp4')).error.code, 'PROBE_FAILED');
  assert.equal(
    reject('media', 'prepare', 'test', '--input', wav, '--name', '../bad', '--kind', 'audio').error.code,
    'USAGE',
  );
  assert.ok(!readdirSync(project.directory).some(n => n.startsWith('.frame-tmp-')));
});
