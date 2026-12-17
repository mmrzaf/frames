import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { stat } from './files.ts';
import { loadProject, type Project } from './project.ts';
import { hostDocument, serve } from './render/server.ts';

/** A cheap change token: names, sizes and modification times of every production input. */
function inputVersion(project: Project): string {
  const hash = createHash('sha256');
  const walk = (path: string) => {
    const s = stat(path);
    if (!s) return;
    hash.update(`${path}:${s.size}:${s.mtimeMs}\n`);
    if (s.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name));
  };
  for (const name of ['video.json', 'src', 'assets']) walk(join(project.directory, name));
  if (project.shared) walk(project.shared);
  return hash.digest('hex').slice(0, 16);
}

function studioPage(project: Project): string {
  const { width, height, fps, durationFrames, title } = project.manifest;
  const data = JSON.stringify({ width, height, fps, durationFrames, title, id: project.id }).replaceAll(
    '<',
    '\\u003c',
  );
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${project.id} · Frame studio</title>
<style>
  html, body { margin: 0; height: 100%; background: #111316; color: #d8dce3; font: 13px system-ui, sans-serif; }
  body { display: grid; grid-template-rows: 1fr auto; }
  #stage { position: relative; overflow: hidden; }
  iframe { position: absolute; border: 0; transform-origin: 0 0; background: #000; }
  #bar { display: flex; gap: 12px; align-items: center; padding: 10px 14px; background: #1a1d22; }
  #bar input[type=range] { flex: 1; }
  button { background: #2a2f37; color: inherit; border: 0; border-radius: 4px; padding: 5px 10px; cursor: pointer; }
  #error { position: absolute; inset: auto 12px 12px 12px; padding: 10px; background: #5a1d1d; color: #fff; white-space: pre-wrap; display: none; font: 12px monospace; }
  .muted { color: #8a919c; }
</style></head><body>
<div id="stage"><iframe id="view" src="/__frame/host.html"></iframe><div id="error"></div></div>
<div id="bar">
  <button id="play">Play</button>
  <input id="seek" type="range" min="0" step="1">
  <span id="clock"></span>
  <span class="muted">space play · ←/→ frame · shift ±1 s · reloads on save</span>
</div>
<script type="module">
const meta = ${data};
const [view, seek, clock, play, error, stage] = ['view', 'seek', 'clock', 'play', 'error', 'stage'].map(id => document.getElementById(id));
seek.max = meta.durationFrames - 1;
view.width = meta.width; view.height = meta.height;
let frame = Number(location.hash.slice(1)) || 0, playing = false, busy = false, wanted = null;
function fit() {
  const s = Math.min(stage.clientWidth / meta.width, stage.clientHeight / meta.height);
  view.style.transform = 'scale(' + s + ')';
  view.style.left = (stage.clientWidth - meta.width * s) / 2 + 'px';
  view.style.top = (stage.clientHeight - meta.height * s) / 2 + 'px';
}
addEventListener('resize', fit); fit();
async function show(n) {
  frame = Math.max(0, Math.min(meta.durationFrames - 1, n));
  seek.value = frame; history.replaceState(null, '', '#' + frame);
  clock.textContent = 'frame ' + frame + ' · ' + (frame / meta.fps).toFixed(2) + ' s / ' + (meta.durationFrames / meta.fps).toFixed(2) + ' s';
  if (busy) { wanted = frame; return; }
  busy = true;
  try {
    await view.contentWindow.__frame.render(frame);
    error.style.display = 'none';
  } catch (e) {
    error.textContent = String(e && e.stack || e); error.style.display = 'block'; playing = false; play.textContent = 'Play';
  }
  busy = false;
  if (wanted !== null) { const next = wanted; wanted = null; show(next); }
}
view.addEventListener('load', async () => {
  try { await view.contentWindow.__frame.boot; show(frame); }
  catch (e) { error.textContent = String(e && e.stack || e); error.style.display = 'block'; }
});
seek.addEventListener('input', () => show(Number(seek.value)));
function toggle() {
  playing = !playing; play.textContent = playing ? 'Pause' : 'Play';
  if (!playing) return;
  const start = performance.now(), from = frame;
  const tick = () => {
    if (!playing) return;
    const n = (from + Math.floor((performance.now() - start) / 1000 * meta.fps)) % meta.durationFrames;
    if (!busy) show(n);
    requestAnimationFrame(tick);
  };
  tick();
}
play.addEventListener('click', toggle);
addEventListener('keydown', e => {
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  if (e.key === 'ArrowRight') show(frame + (e.shiftKey ? meta.fps : 1));
  if (e.key === 'ArrowLeft') show(frame - (e.shiftKey ? meta.fps : 1));
  if (e.key === 'Home') show(0);
  if (e.key === 'End') show(meta.durationFrames - 1);
});
let version = null;
setInterval(async () => {
  try {
    const next = await (await fetch('/__frame/version')).text();
    if (version !== null && next !== version) view.contentWindow.location.reload();
    version = next;
  } catch {
    // The studio command has stopped; keep showing the last frame.
  }
}, 1000);
</script></body></html>`;
}

/**
 * Serve a production for interactive viewing in an ordinary browser. Scrubbing and playback run
 * the same runtime as renders; playback skips frames when rendering is slower than real time.
 */
export async function studio(
  root: string,
  id: string,
  port: number,
): Promise<{ url: string; close(): Promise<void> }> {
  let project = loadProject(root, id);
  const server = await serve(project, {
    immutable: false,
    port,
    routes: {
      '/': (_req, res) => {
        project = loadProject(root, id);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(studioPage(project));
      },
      // Re-read the manifest so an edited size or frame rate applies on reload.
      '/__frame/host.html': (_req, res) => {
        project = loadProject(root, id);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(hostDocument(project));
      },
      '/__frame/version': (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end(inputVersion(project));
      },
    },
  });
  return { url: `${server.origin}/`, close: server.close };
}
