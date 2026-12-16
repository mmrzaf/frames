import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { launchChromium } from '../browser/chromium.ts';
import { FrameError, usage } from '../errors.ts';
import { safeFile } from '../files.ts';
import { publishAsset } from '../media/asset.ts';
import { readMedia } from '../media/probe.ts';
import type { Project } from '../project.ts';
import { decodeAll, type Encoder, findChromium, spawnEncoder } from '../tools.ts';
import { CapturePage } from './page.ts';

export type { CapturePage } from './page.ts';
export interface CaptureOptions {
  name: string;
  url?: string;
  html?: string;
  script?: string;
  ready?: string;
  width?: number;
  height?: number;
  deviceScale?: number;
  mobile?: boolean;
  fps?: number;
  seconds?: number;
}
export function captureProfile(project: Project, opts: CaptureOptions) {
  if (Boolean(opts.url) === Boolean(opts.html)) usage('Specify exactly one of --url or --html');
  if (opts.url) {
    let u: URL;
    try {
      u = new URL(opts.url);
    } catch {
      return usage('--url expects an absolute HTTP(S) URL');
    }
    if (
      !/^https?:\/\//iu.test(opts.url) ||
      !['http:', 'https:'].includes(u.protocol) ||
      u.username ||
      u.password
    )
      usage('--url must be HTTP(S), without embedded credentials');
  }
  const width = opts.width ?? project.manifest.width,
    height = opts.height ?? project.manifest.height,
    deviceScale = opts.deviceScale ?? 1,
    fps = opts.fps ?? Math.min(24, project.manifest.fps);
  for (const [name, value, min, max] of [
    ['width', width, 2, 4096],
    ['height', height, 2, 4096],
    ['device-scale', deviceScale, 1, 2],
    ['fps', fps, 1, 30],
  ] as const)
    if (!Number.isInteger(value) || value < min || value > max)
      usage(`--${name} must be an integer in [${min},${max}]`);
  if (width * deviceScale > 4096 || height * deviceScale > 4096)
    usage('Physical capture dimensions may not exceed 4096');
  if (opts.fps !== undefined && opts.seconds === undefined) usage('--fps requires --seconds');
  const seconds = opts.seconds ?? 0,
    frames = Math.round(seconds * fps);
  if (
    opts.seconds !== undefined &&
    (!Number.isFinite(seconds) ||
      seconds <= 0 ||
      seconds > 120 ||
      frames < 1 ||
      (width * deviceScale) % 2 ||
      (height * deviceScale) % 2)
  )
    usage('Recording requires 0 < seconds <= 120, at least one frame, and even physical dimensions');
  return {
    width,
    height,
    deviceScale,
    mobile: opts.mobile ?? false,
    fps,
    frames,
    seconds: frames / fps,
    pixelWidth: width * deviceScale,
    pixelHeight: height * deviceScale,
  };
}
function redact(url: string) {
  const u = new URL(url);
  return u.origin + u.pathname;
}
function pngSize(buffer: Buffer, w: number, h: number) {
  if (
    buffer.length < 24 ||
    buffer.readUInt32BE(0) !== 0x89504e47 ||
    buffer.readUInt32BE(16) !== w ||
    buffer.readUInt32BE(20) !== h
  )
    throw new FrameError('INVALID_OUTPUT', 'Capture screenshot size mismatch');
}
async function bounded<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new FrameError('CAPTURE_TIMEOUT', 'Capture script timed out')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export async function capture(project: Project, opts: CaptureOptions) {
  const profile = captureProfile(project, opts);
  let html: string | undefined,
    script: ((page: CapturePage) => unknown) | undefined,
    scriptFile: string | undefined;
  if (opts.html) {
    if (!opts.html.startsWith('assets/') || !opts.html.endsWith('.html'))
      usage('--html expects a production-local assets/*.html file');
    const file = safeFile(project.directory, opts.html);
    if (statSync(file).size > 2 * 1024 * 1024) usage('Self-contained HTML must be <= 2 MiB');
    html = readFileSync(file, 'utf8');
  }
  if (opts.script) {
    if (!opts.script.startsWith('src/') || !opts.script.endsWith('.ts'))
      usage('--script expects a production-local src/*.ts file');
    scriptFile = safeFile(project.directory, opts.script);
  }
  return publishAsset(project, 'captures', opts.name, async (staged, target, work) => {
    if (scriptFile) {
      const mod = await import(pathToFileURL(scriptFile).href);
      if (typeof mod.capture !== 'function')
        throw new FrameError('CAPTURE_SCRIPT', 'Script must export capture(page)');
      script = mod.capture;
    }
    const log = join(work, 'browser.log');
    const browser = await launchChromium(work, log);
    const cdp = browser.page;
    let enc: Encoder | undefined;
    let errorCount = 0,
      httpErrors = 0,
      offlineBlocked = 0,
      mainFailure = false,
      mainFrame = '';
    try {
      cdp.on((method, p) => {
        if (method === 'Runtime.exceptionThrown') errorCount++;
        if (html !== undefined && method === 'Network.loadingFailed' && !p.canceled) offlineBlocked++;
        if (method === 'Network.responseReceived' && p.response.status >= 400) {
          httpErrors++;
          if (p.type === 'Document' && p.frameId === mainFrame) mainFailure = true;
        }
        if (method === 'Fetch.requestPaused') {
          const allowed = /^(data:|blob:)/u.test(String(p.request.url));
          if (!allowed) offlineBlocked++;
          void cdp
            .call(
              allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
              allowed
                ? { requestId: p.requestId }
                : { requestId: p.requestId, errorReason: 'BlockedByClient' },
            )
            .catch(() => {
              offlineBlocked++;
            });
        }
      });
      await cdp.call('Page.enable');
      await cdp.call('Runtime.enable');
      await cdp.call('Network.enable');
      await cdp.call('Emulation.setDeviceMetricsOverride', {
        width: profile.width,
        height: profile.height,
        deviceScaleFactor: profile.deviceScale,
        mobile: profile.mobile,
      });
      if (profile.mobile)
        await cdp.call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      mainFrame = (await cdp.call('Page.getFrameTree')).frameTree.frame.id;
      const page = new CapturePage(cdp, profile.width, profile.height);
      if (html !== undefined) {
        // Every request is intercepted, so the offline document cannot load anything from the network.
        await cdp.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
        await cdp.call('Page.setDocumentContent', {
          frameId: mainFrame,
          html: `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">${html.replace(/^\s*<!doctype html[^>]*>/iu, '')}`,
        });
      } else {
        const nav = await cdp.call('Page.navigate', { url: opts.url });
        if (nav.errorText || nav.isDownload)
          throw new FrameError(
            'CAPTURE_NAVIGATION',
            `Navigation failed: ${nav.errorText ?? 'download instead of page'}`,
          );
        // Wait for the new top-level loader, not the initial about:blank document.
        if (nav.loaderId) {
          const until = performance.now() + 15000;
          while (true) {
            const f = (await cdp.call('Page.getFrameTree')).frameTree.frame;
            if (f.loaderId === nav.loaderId && f.url !== 'about:blank') break;
            if (performance.now() > until)
              throw new FrameError('CAPTURE_NAVIGATION', 'Navigation did not commit');
            await sleep(50);
          }
        }
      }
      await page.ready();
      async function checkPage() {
        const url = await page.evaluate<string>('location.href');
        const f = (await cdp.call('Page.getFrameTree')).frameTree.frame;
        if (
          f.unreachableUrl ||
          mainFailure ||
          url.startsWith('chrome-error:') ||
          (html === undefined && !/^https?:\/\//u.test(url))
        )
          throw new FrameError('CAPTURE_NAVIGATION', 'Browser returned a failed or unsupported document');
        if (html !== undefined && (url !== 'about:blank' || offlineBlocked))
          throw new FrameError('CAPTURE_OFFLINE', 'Offline HTML requested a network resource or navigation');
      }
      await checkPage();
      if (opts.ready) await page.waitFor(opts.ready);
      let repeated = 0,
        maxLagMs = 0;
      const shot = async () => {
        const png = await page.screenshot();
        pngSize(png, profile.pixelWidth, profile.pixelHeight);
        return png;
      };
      const recording = profile.frames > 0;
      if (recording) {
        const dest = join(staged, 'capture.webm');
        enc = spawnEncoder(
          [
            '-framerate',
            String(profile.fps),
            '-f',
            'image2pipe',
            '-c:v',
            'png',
            '-threads',
            '2',
            '-protocol_whitelist',
            'pipe',
            '-i',
            'pipe:0',
            '-an',
            '-c:v',
            'libvpx-vp9',
            '-pix_fmt',
            'yuv420p',
            '-b:v',
            '0',
            '-crf',
            '25',
            '-deadline',
            'realtime',
            '-cpu-used',
            '6',
            '-threads',
            '2',
            '-map_metadata',
            '-1',
            dest,
          ],
          log,
        );
        let previous = await shot(),
          scriptError: unknown,
          failed = false,
          done = !script,
          completedAt = 0;
        const start = performance.now();
        page.beginActions(start);
        const actions = Promise.resolve()
          .then(() => script?.(page))
          .then(
            () => {
              done = true;
              completedAt = performance.now();
            },
            e => {
              scriptError = e;
              failed = true;
              done = true;
              completedAt = performance.now();
            },
          );
        for (let i = 0; i < profile.frames; i++) {
          if (failed) throw scriptError;
          const targetTime = start + (i * 1000) / profile.fps;
          if (performance.now() < targetTime) await sleep(targetTime - performance.now());
          const lag = Math.max(0, performance.now() - targetTime);
          maxLagMs = Math.max(maxLagMs, lag);
          if (i > 0) {
            if (lag >= 1000 / profile.fps) repeated++;
            else previous = await shot();
          }
          await enc.write(previous);
        }
        const remain = start + profile.seconds * 1000 - performance.now();
        if (remain > 0) await sleep(remain);
        if (!done || completedAt > start + profile.seconds * 1000 + 25)
          throw new FrameError(
            'CAPTURE_TIMEOUT',
            'Capture script exceeded recording duration; increase --seconds',
          );
        await actions;
        if (failed) throw scriptError;
        await enc.finish();
        enc = undefined;
        const meta = readMedia(dest),
          v = meta.streams[0];
        if (
          meta.streams.length !== 1 ||
          v?.codec !== 'vp9' ||
          v.width !== profile.pixelWidth ||
          v.height !== profile.pixelHeight ||
          v.fps !== profile.fps ||
          meta.duration === null ||
          Math.abs(meta.duration - profile.seconds) > 0.01
        )
          throw new FrameError('INVALID_OUTPUT', 'Unexpected recorded media profile');
        decodeAll(dest);
      } else if (script) {
        page.beginActions();
        await bounded(
          Promise.resolve().then(() => script!(page)),
          60000,
        );
      }
      await page.ready();
      await checkPage();
      const png = join(staged, 'capture.png');
      writeFileSync(png, await shot());
      decodeAll(png);
      const finalUrl = await page.evaluate<string>('location.href');
      return {
        ok: true,
        output: join(target, recording ? 'capture.webm' : 'capture.png'),
        screenshot: join(target, 'capture.png'),
        asset: `captures/${opts.name}/${recording ? 'capture.webm' : 'capture.png'}`,
        source: opts.html ?? redact(opts.url!),
        finalUrl: html === undefined ? redact(finalUrl) : null,
        script: opts.script ?? null,
        profile,
        ...page.actionReport(),
        repeatedFrames: repeated,
        maxLagMs: Math.round(maxLagMs),
        warnings: { pageExceptions: errorCount, httpErrors },
        browser: findChromium().version,
        createdAt: new Date().toISOString(),
      };
    } finally {
      try {
        if (enc) await enc.abort();
      } finally {
        await browser.close();
      }
    }
  });
}
