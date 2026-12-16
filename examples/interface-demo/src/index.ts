import type { FrameContext, SetupContext } from '@frame/motion';
import { cameraTransform, clamp, ease, keyframes, lerp, progress } from '@frame/motion';
import recording from '../assets/captures/board/metadata.json' with { type: 'json' };

// A product walkthrough composed from a real recording (see src/capture.ts). The video is the
// app; everything around it (window, camera, cursor, clicks, captions) is drawn here, timed
// from the pointer events the capture saved.

const W = 1920;
const H = 1080;
const APP = { width: recording.profile.width, height: recording.profile.height };
const SCALE = 1.05;
const TITLE_BAR = 36;
const WINDOW = {
  x: (W - APP.width * SCALE) / 2,
  y: 120,
  width: APP.width * SCALE,
  height: APP.height * SCALE + TITLE_BAR,
};

/** When the recording starts playing, in composition seconds. */
const PLAY = 3;
const RECORDING_SECONDS = recording.profile.seconds;

const clicks = recording.pointerEvents.filter(e => e.kind === 'click');
const click = (i: number) => {
  const event = clicks[i];
  if (!event) throw Error('The recording should contain three clicks; see src/capture.ts');
  return event;
};
const [typeClick, startClick, doneClick] = [click(0), click(1), click(2)];
/** The outro starts a beat after the camera has pulled back from the last click. */
const OUTRO = PLAY + doneClick.time + 3;
/** Captions leave before the pull-back, where they would sit over the window. */
const CAPTIONS_END = doneClick.time + 1.4;

/** App pixel → composition pixel at camera zoom 1. */
const toStage = (x: number, y: number) => [WINDOW.x + x * SCALE, WINDOW.y + TITLE_BAR + y * SCALE] as const;

const STEPS = [
  { at: typeClick.time, number: 1, text: 'Type a task and press Enter' },
  { at: startClick.time - 0.3, number: 2, text: 'Start it: it moves to Doing' },
  { at: doneClick.time - 0.3, number: 3, text: 'Finish it: progress updates' },
];

let stage: HTMLElement;
let video: HTMLVideoElement;
let canvas: HTMLCanvasElement;
let cursor: SVGGElement;
let ripple: SVGCircleElement;
let caption: HTMLElement;
let captionNumber: HTMLElement;
let captionText: HTMLElement;
let intro: HTMLElement;
let background: HTMLElement;
let outro: HTMLElement;

export function setup({ root, asset }: SetupContext): void {
  root.innerHTML = `
    <style>
      @font-face { font-family: Text; font-weight: 400; src: url(/assets/fonts/Inter-Regular.woff2); }
      @font-face { font-family: Text; font-weight: 500; src: url(/assets/fonts/Inter-Medium.woff2); }
      @font-face { font-family: Text; font-weight: 600; src: url(/assets/fonts/Inter-SemiBold.woff2); }
      @font-face { font-family: Display; font-weight: 700; src: url(/assets/fonts/InterDisplay-Bold.woff2); }
      .bg { position: absolute; inset: 0; }
      .stage { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; transform-origin: 0 0; }
      .window { position: absolute; left: ${WINDOW.x}px; top: ${WINDOW.y}px; width: ${WINDOW.width}px; height: ${WINDOW.height}px;
                border-radius: 14px; overflow: hidden; background: #f4f5f8; box-shadow: 0 40px 120px #00000080, 0 0 0 1px #ffffff1a; }
      .bar { height: ${TITLE_BAR}px; background: #e6e8ee; display: flex; align-items: center; gap: 8px; padding: 0 14px; }
      .bar i { width: 12px; height: 12px; border-radius: 50%; background: #c9cdd6; }
      .bar span { margin-left: 16px; font: 500 14px Text; color: #6b7386; }
      canvas { display: block; width: ${APP.width * SCALE}px; height: ${APP.height * SCALE}px; }
      .caption { position: absolute; left: 50%; bottom: 56px; display: flex; align-items: center; gap: 16px; padding: 14px 26px 14px 14px;
                 border-radius: 999px; background: #10132acc; color: #fff; font: 600 30px Text; transform: translateX(-50%);
                 backdrop-filter: blur(8px); white-space: nowrap; }
      .caption b { width: 44px; height: 44px; border-radius: 50%; background: #6c8cff; display: grid; place-items: center; font: 700 24px Display; }
      .card { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; color: #fff; }
      .card h1 { margin: 0; font: 700 104px/1.05 Display; letter-spacing: -0.02em; }
      .outro { background: #0c0e1fe6; }
      .card p { margin: 22px 0 0; font: 400 32px Text; color: #c4c8ec; }
    </style>
    <div class="bg"></div>
    <div class="stage">
      <div class="window">
        <div class="bar"><i></i><i></i><i></i><span>tasklane.example/board</span></div>
        <canvas width="${APP.width}" height="${APP.height}"></canvas>
      </div>
      <svg width="${W}" height="${H}" style="position:absolute;inset:0;overflow:visible">
        <circle r="0" fill="none" stroke="#6c8cff" stroke-width="4"/>
        <g><path d="M0 0 L0 30 L8 23 L13 35 L19 32 L14 21 L24 21 Z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g>
      </svg>
    </div>
    <div class="caption"><b>1</b><span></span></div>
    <div class="card intro"><h1>Plan a launch<br>in three steps</h1><p>A walkthrough of Tasklane</p></div>
    <div class="card outro"><h1>From idea to done.</h1><p>Tasklane is fictional, recorded with <b>frame capture</b> and composed in Frame.</p></div>
    <video muted preload="auto" style="display:none" src="${asset('captures/board/capture.webm')}"></video>`;
  stage = root.querySelector('.stage')!;
  canvas = root.querySelector('canvas')!;
  video = root.querySelector('video')!;
  ripple = root.querySelector('circle')!;
  cursor = root.querySelector('svg g')!;
  caption = root.querySelector('.caption')!;
  captionNumber = caption.querySelector('b')!;
  captionText = caption.querySelector('span')!;
  intro = root.querySelector('.intro')!;
  background = root.querySelector('.bg')!;
  outro = root.querySelector('.outro')!;
}

/** Where the cursor is at recording time `t`: it glides into each recorded position. */
function pointerAt(t: number): readonly [number, number] {
  let from = { x: APP.width * 0.75, y: APP.height * 0.8 };
  for (const event of recording.pointerEvents) {
    const glide = 0.45;
    if (t < event.time) {
      const p = ease.inOutCubic(progress(t, event.time - glide, event.time));
      return [lerp(from.x, event.x, p), lerp(from.y, event.y, p)];
    }
    from = event;
  }
  return [from.x, from.y];
}

/** The app's main content, in app pixels: close-ups keep all of it and none of the sidebar. */
const CONTENT = { left: 252, right: 1248 };

/**
 * Camera focus (app pixels) and zoom over recording time, keyed to the clicks. The close-up is
 * centered on the main content with its top at the top of the app, and pushes in slowly while
 * the user works, never past the zoom where a column would be cut.
 */
function camera(t: number) {
  const overview = { x: APP.width / 2, y: APP.height / 2, zoom: 1 };
  const closeUp = (zoom: number) => ({
    x: (CONTENT.left + CONTENT.right) / 2,
    y: H / zoom / SCALE / 2,
    zoom,
  });
  // Each key's ease shapes the move that leaves it. Linear segments are slow drifts that keep
  // the frame alive while the app itself is still; eased segments are the deliberate moves.
  const { linear, inOutCubic } = ease;
  const keys = [
    { at: -PLAY + 1.8, ...overview, zoom: 0.95, ease: linear },
    { at: typeClick.time - 0.7, ...overview, ease: inOutCubic },
    { at: typeClick.time + 0.3, ...closeUp(1.74), ease: linear },
    { at: doneClick.time + 1.2, ...closeUp(1.81), ease: inOutCubic },
    { at: doneClick.time + 2.2, ...overview, ease: linear },
    { at: doneClick.time + 4.2, ...overview, zoom: 0.96, ease: linear },
  ];
  const track = (k: 'x' | 'y' | 'zoom') =>
    keyframes(
      t,
      keys.map(key => ({ at: key.at, value: key[k], ease: key.ease })),
    );
  return { x: track('x'), y: track('y'), zoom: track('zoom') };
}

export async function render({ time, fps, durationFrames, seekVideo }: FrameContext): Promise<void> {
  const end = (durationFrames - 1) / fps;
  const t = clamp(time - PLAY, 0, RECORDING_SECONDS - 0.05);

  // Intro card fades out as the app rises in; the outro covers the end.
  const appIn = ease.outCubic(progress(time, 1.8, 2.8));
  intro.style.opacity = String(1 - progress(time, 1.6, 2.2));
  intro.style.transform = `scale(${lerp(1, 1.06, progress(time, 0, 2.2))})`;
  // The light drifts slowly across the backdrop for the whole piece.
  background.style.background = `radial-gradient(120% 90% at ${lerp(20, 60, time / 15)}% ${lerp(5, 25, time / 15)}%, #3a3f8f, #151833 60%, #0c0e1f)`;
  outro.style.opacity = String(progress(time, OUTRO, OUTRO + 0.6));
  // The outro keeps settling until the very last frame, so the ending never holds still.
  outro.style.transform = `scale(${lerp(1.04, 1, ease.inOutSine(progress(time, OUTRO, end)))})`;

  await seekVideo(video, t);
  canvas.getContext('2d')!.drawImage(video, 0, 0, APP.width, APP.height);

  const view = camera(time - PLAY);
  const [cx, cy] = toStage(view.x, view.y);
  const base = cameraTransform(W, H, { center: [cx, cy], zoom: view.zoom });
  stage.style.transform = `translateY(${(1 - appIn) * 120}px) ${base}`;
  stage.style.opacity = String(appIn);

  const [px, py] = toStage(...pointerAt(t));
  cursor.setAttribute('transform', `translate(${px} ${py}) scale(${1 / Math.sqrt(view.zoom)})`);
  cursor.style.opacity = String(progress(time, PLAY, PLAY + 0.3) * (1 - progress(time, OUTRO - 0.3, OUTRO)));

  // A ripple for the most recent click, over half a second.
  const last = [...clicks].reverse().find(c => c.time <= t);
  const age = last ? t - last.time : Number.POSITIVE_INFINITY;
  if (last && age < 0.5) {
    const [rx, ry] = toStage(last.x, last.y);
    ripple.setAttribute('cx', String(rx));
    ripple.setAttribute('cy', String(ry));
    ripple.setAttribute('r', String(8 + 40 * ease.outCubic(age / 0.5)));
    ripple.style.opacity = String(1 - age / 0.5);
  } else ripple.style.opacity = '0';

  const step = [...STEPS].reverse().find(s => s.at <= t);
  caption.style.opacity = step
    ? String(progress(t, step.at, step.at + 0.3) * (1 - progress(t, CAPTIONS_END, CAPTIONS_END + 0.3)))
    : '0';
  if (step) {
    captionNumber.textContent = String(step.number);
    captionText.textContent = step.text;
  }
}
