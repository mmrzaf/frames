import { once } from 'node:events';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';
import { extname, join } from 'node:path';
import { messageOf } from '../errors.ts';
import { safeFile } from '../files.ts';
import { type Project, ROOT } from '../project.ts';

/**
 * The loopback server a production's browser page loads from. It exposes exactly:
 *   /__frame/host.html    the host document (src/render/runtime.ts drives it)
 *   /__frame/<file>.ts    the runtime and the @frame/motion helpers, type-stripped
 *   /src/<path>           the production's source; .ts is type-stripped
 *   /assets/<path>        the production's assets, with byte ranges for media
 *   /shared/<path>        the shared/ folder beside the production, if any; .ts is type-stripped
 * Extra routes (the studio) are passed in by the caller.
 */
const MIME: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.ts': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.glsl': 'text/plain',
  '.txt': 'text/plain',
};

/** Browser-side engine files, by served name. Nothing else under src/ is reachable. */
const ENGINE: Record<string, string> = {
  'runtime.ts': join(ROOT, 'src/render/runtime.ts'),
};
const MOTION = join(ROOT, 'src/motion');

export function hostDocument(project: Project): string {
  const { width, height, fps, durationFrames, seed } = project.manifest;
  const context = JSON.stringify({ width, height, fps, durationFrames, seed });
  // Only same-origin, data: and blob: resources; a production cannot reach the network.
  const policy =
    "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline' data:; object-src 'none'; frame-src 'none'; form-action 'none'";
  return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<style>
  * { box-sizing: border-box; }
  *, *::before, *::after { animation-play-state: paused !important; transition: none !important; }
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
  #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
</style>
<script type="importmap">{"imports":{"@frame/motion":"/__frame/motion/index.ts"}}</script>
<script type="application/json" id="frame-context">${context}</script>
</head><body><div id="root"></div>
<script type="module" src="/__frame/runtime.ts"></script>
</body></html>`;
}

export interface ServerOptions {
  /** Let the browser cache responses. Safe during a render, whose inputs are checked afterwards. */
  immutable: boolean;
  /** 0 (default) picks a free port. */
  port?: number;
  routes?: Record<string, (req: IncomingMessage, res: ServerResponse) => void>;
}

export interface AssetServer {
  origin: string;
  close(): Promise<void>;
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string, size: number): void {
  const headers: Record<string, string | number> = {
    'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Content-Length': size,
  };
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = req.headers.range;
  if (range) {
    // One range only; first-last, first- or -suffixLength (RFC 9110 §14.1.2).
    const m = /^bytes=(\d*)-(\d*)$/u.exec(range);
    const first = m?.[1] ? Number(m[1]) : undefined;
    const last = m?.[2] ? Number(m[2]) : undefined;
    const valid = [first, last].every(n => n === undefined || Number.isSafeInteger(n));
    if (first !== undefined) {
      start = first;
      end = Math.min(end, last ?? end);
    } else if (last !== undefined) start = Math.max(0, size - last);
    if (
      !m ||
      !valid ||
      (first === undefined && last === undefined) ||
      start > end ||
      (last !== undefined && first !== undefined && last < first)
    ) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    headers['Content-Length'] = end - start + 1;
  }
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return;
  }
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

export async function serve(project: Project, options: ServerOptions): Promise<AssetServer> {
  const script = (file: string) => stripTypeScriptTypes(readFileSync(file, 'utf8'), { mode: 'strip' });
  const server = createServer((req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname);
      res.setHeader('Cache-Control', options.immutable ? 'max-age=31536000, immutable' : 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405).end();
        return;
      }
      const route = options.routes?.[pathname];
      if (route) {
        route(req, res);
        return;
      }
      if (pathname === '/__frame/host.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(hostDocument(project));
        return;
      }
      let file: string | undefined;
      let typescript = false;
      if (pathname.startsWith('/__frame/motion/')) {
        file = safeFile(MOTION, pathname.slice('/__frame/motion/'.length));
        typescript = true;
      } else if (pathname.startsWith('/__frame/')) {
        file = ENGINE[pathname.slice('/__frame/'.length)];
        typescript = true;
      } else if (pathname.startsWith('/src/') || pathname.startsWith('/assets/')) {
        file = safeFile(project.directory, pathname.slice(1));
        typescript = pathname.startsWith('/src/') && file.endsWith('.ts');
      } else if (pathname.startsWith('/shared/') && project.shared) {
        file = safeFile(project.shared, pathname.slice('/shared/'.length));
        typescript = file.endsWith('.ts');
      }
      if (!file) {
        res.writeHead(pathname === '/favicon.ico' ? 204 : 404).end();
        return;
      }
      if (typescript) {
        if (!file.endsWith('.ts')) throw Error('Only TypeScript modules are served from the engine');
        res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(script(file));
        return;
      }
      sendFile(req, res, file, statSync(file).size);
    } catch (error) {
      if (res.headersSent) res.destroy();
      else res.writeHead(404, { 'Content-Type': 'text/plain' }).end(`Not available: ${messageOf(error)}`);
    }
  });
  server.listen(options.port ?? 0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Asset server has no address');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
