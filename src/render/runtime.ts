// Browser side of Frame. The host page loads this module; it installs the determinism shims,
// imports the production's src/index.ts, runs setup once and exposes window.__frame.render(frame).
// The production owns #root and everything drawn in it.

interface HostContext {
  width: number;
  height: number;
  fps: number;
  durationFrames: number;
  seed: number;
}

const context = JSON.parse(document.getElementById('frame-context')!.textContent!) as HostContext;
const root = document.getElementById('root')!;

// Determinism. A frame must look the same whichever frames were rendered before it, in whichever
// browser. Wall-clock time and unseeded randomness are replaced by values derived from the frame;
// the renderer also stops the page's animation clock, so Web Animations hold still.
const EPOCH = Date.UTC(2000, 0, 1);
let clock = EPOCH;
let state = 0;
const NativeDate = Date;
const now = () => clock;
globalThis.Date = new Proxy(NativeDate, {
  construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [clock], newTarget),
  apply: () => new NativeDate(clock).toString(),
  get: (target, key, receiver) => (key === 'now' ? now : Reflect.get(target, key, receiver)),
});
performance.now = () => clock - EPOCH;
const nativeAnimationFrame = requestAnimationFrame.bind(window);
window.requestAnimationFrame = callback => nativeAnimationFrame(() => callback(performance.now()));
Math.random = () => {
  // mulberry32
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
function setClock(frame: number): void {
  clock = EPOCH + (frame * 1000) / context.fps;
  state = (Math.imul(context.seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(frame + 1, 0xc2b2ae35)) | 0;
}

function asset(path: string): string {
  if (
    typeof path !== 'string' ||
    path.split('/').some(p => !p || p === '.' || p === '..' || p.includes('\\'))
  )
    throw Error(`Invalid asset path: ${path}`);
  return `/assets/${path.split('/').map(encodeURIComponent).join('/')}`;
}

function mediaEvent(video: HTMLVideoElement, event: string, action?: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      video.removeEventListener(event, ok);
      video.removeEventListener('error', fail);
    };
    const ok = () => {
      done();
      resolve();
    };
    const fail = () => {
      done();
      reject(Error(`Video error ${video.error?.code ?? 'unknown'} for ${video.currentSrc}`));
    };
    if (video.error) return fail();
    video.addEventListener(event, ok, { once: true });
    video.addEventListener('error', fail, { once: true });
    try {
      action?.();
    } catch (error) {
      done();
      reject(error);
    }
  });
}

/** Show the source frame at `seconds` in a paused video. Await it in every frame that shows video. */
async function seekVideo(video: HTMLVideoElement, seconds: number): Promise<void> {
  video.pause();
  if (!Number.isFinite(seconds) || seconds < 0) throw Error(`Invalid video time ${seconds}`);
  if (video.readyState < 1) await mediaEvent(video, 'loadedmetadata');
  if (seconds >= video.duration) throw Error(`Video time ${seconds} is past the end (${video.duration} s)`);
  if (Math.abs(video.currentTime - seconds) > 1e-6)
    await mediaEvent(video, 'seeked', () => {
      video.currentTime = seconds;
    });
  else if (video.seeking) await mediaEvent(video, 'seeked');
  if (video.readyState < 2) await mediaEvent(video, 'loadeddata');
}

/** Wait until everything the frame shows is decoded and laid out. */
async function settle(): Promise<void> {
  for (const video of document.querySelectorAll('video'))
    if (!video.paused) throw Error('Videos must stay paused; position them with seekVideo(video, seconds)');
  await document.fonts.ready;
  // Only images that will be painted: a production may keep many scenes built but hidden, and
  // decoding all of them every frame would cost time and memory in every worker.
  await Promise.all(
    [...document.images]
      .filter(image => image.checkVisibility())
      .map(async image => {
        if (!image.currentSrc && !image.src) return;
        await image.decode();
        if (!image.naturalWidth) throw Error(`Image has no pixels: ${image.src}`);
      }),
  );
  // One animation frame lets requestAnimationFrame-driven drawing (some Canvas and WebGL code) run.
  await new Promise(resolve => requestAnimationFrame(resolve));
}

const base = { root, ...context, asset, seekVideo };

async function boot() {
  setClock(0);
  // A variable specifier: the module is served at runtime and has no compile-time types here.
  const entry = '/src/index.ts';
  const scene = await import(entry);
  if (typeof scene.render !== 'function') throw Error('src/index.ts must export a render(context) function');
  if (scene.setup !== undefined) {
    if (typeof scene.setup !== 'function') throw Error('setup must be a function');
    await scene.setup(base);
  }
  return async (frame: number) => {
    setClock(frame);
    await scene.render({ ...base, frame, time: frame / context.fps });
    await settle();
  };
}

const ready = boot();
// Rejections surface through __frame.boot, which the renderer awaits; avoid duplicate reports.
ready.catch(() => {});
Object.assign(window, {
  __frame: {
    boot: ready.then(() => true),
    async render(frame: number) {
      await (await ready)(frame);
      return true;
    },
  },
});
