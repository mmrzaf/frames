import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hashFile } from '../../src/files.ts';
import { prepareMedia } from '../../src/media/index.ts';
import { loadProject } from '../../src/project.ts';
import { renderStills } from '../../src/render/index.ts';
import { serve } from '../../src/render/server.ts';
import { probe } from '../../src/tools.ts';
import { workspace, writeTone } from '../helpers.ts';

test('the production server: exact byte ranges, stripped modules, nothing but its own folders', async t => {
  const w = workspace(t);
  const p = w.production('demo');
  writeFileSync(join(p.directory, 'assets', 'data.txt'), '0123456789');
  const server = await serve(p, { immutable: true });
  t.after(() => server.close());
  const get = (path: string, init?: RequestInit) => fetch(server.origin + path, init);
  assert.equal(await (await get('/assets/data.txt')).text(), '0123456789');
  const range = await get('/assets/data.txt', { headers: { Range: 'bytes=2-5' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await range.text(), '2345');
  assert.equal(await (await get('/assets/data.txt', { headers: { Range: 'bytes=7-' } })).text(), '789');
  assert.equal(await (await get('/assets/data.txt', { headers: { Range: 'bytes=-3' } })).text(), '789');
  assert.equal((await get('/assets/data.txt', { method: 'HEAD' })).headers.get('content-length'), '10');
  for (const value of [
    'bytes=10-11',
    'bytes=2-1',
    'bytes=2-9999999999999999999',
    'bytes=0-1,4-5',
    'bytes=-',
    'items=0-1',
  ]) {
    const r = await get('/assets/data.txt', { headers: { Range: value } });
    assert.equal(r.status, 416, value);
    await r.body?.cancel();
  }
  for (const path of [
    '/assets/%2e%2e%2fvideo.json',
    '/video.json',
    '/brief.md',
    '/__frame/../video.json',
    '/__frame/motion/../../cli.ts',
    '/shared/kit.ts',
    '/shared/%2e%2e%2fdemo%2fvideo.json',
  ])
    assert.equal((await get(path)).status, 404, path);
  assert.equal((await get('/assets/data.txt', { method: 'POST' })).status, 405);
  const module = await get('/src/index.ts');
  assert.equal(module.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.doesNotMatch(await module.text(), /: FrameContext\)/, 'types are stripped');
  const host = await (await get('/__frame/host.html')).text();
  assert.match(host, /Content-Security-Policy/);
  assert.match(host, /"@frame\/motion":"\/__frame\/motion\/index.ts"/);
});

test('FFprobe refuses network protocols hidden inside a local playlist', t => {
  const w = workspace(t);
  const playlist = join(w.root, 'network.m3u8');
  // Port 9 is never contacted: the protocol whitelist rejects HTTP before any connection.
  writeFileSync(
    playlist,
    '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1.0,\nhttp://127.0.0.1:9/x.ts\n#EXT-X-ENDLIST\n',
  );
  assert.throws(() => probe(playlist));
});

test('a manifest edited after loading is refused, and the lock is released', async t => {
  const w = workspace(t);
  const p = w.production('demo');
  writeFileSync(join(p.directory, 'video.json'), JSON.stringify({ ...p.manifest, width: 400 }));
  await assert.rejects(renderStills(p, [0]), { code: 'INPUT_CHANGED' });
  await renderStills(loadProject(w.root, 'demo'), [0]);
});

test('prepared media records the hash of its untouched source', async t => {
  const w = workspace(t);
  const p = w.production('demo');
  const input = join(w.root, 'tone.wav');
  writeTone(input, 0.1);
  const sha256 = hashFile(input);
  const result = await prepareMedia(p, { input, name: 'sound', kind: 'audio' });
  assert.equal(result.sourceSha256, sha256);
  assert.equal(hashFile(input), sha256);
  const metadata = JSON.parse(readFileSync(join(p.directory, 'assets/media/sound/metadata.json'), 'utf8'));
  assert.equal(metadata.sourceSha256, sha256);
  assert.ok(!JSON.stringify(metadata).includes(w.root), 'metadata holds no absolute host paths');
});
