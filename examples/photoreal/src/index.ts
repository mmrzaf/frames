import type { FrameContext, SetupContext } from '@frame/motion';
import { clamp, ease, lerp, progress } from '@frame/motion';
import { floatTarget, program, type Target, type Vec3 } from './gl.ts';
import { develop, fullscreen, trace } from './shaders.ts';

// A studio still life, path traced: every frame sums SAMPLES light paths per pixel, each with its
// own point on the lens, moment in the shutter and point on every light. The camera arcs, the key
// softbox slides overhead, and focus racks from the glass to the vessel; type closes it in HTML.

/**
 * Paths per pixel per frame, a power of two (the tracer permutes the sample order). Noise falls
 * with its square root: 4× the samples, half the grain, 4× the time.
 */
export const SAMPLES = 128;
/** The shutter is open for half of each frame (180°), so moving things blur as on film. */
const SHUTTER = 0.5;
const FOV = (30 * Math.PI) / 180;
const TARGET: Vec3 = [-0.05, 0.36, 0.1];
const GLASS: Vec3 = [-0.58, 0.4, 0.18];
const VESSEL: Vec3 = [0.5, 0.46, -0.34];

let gl: WebGL2RenderingContext;
let tracer: WebGLProgram;
let developer: WebGLProgram;
let targets: [Target, Target];
let title: HTMLElement;

export function setup({ root, width, height }: SetupContext): void {
  root.innerHTML = `
    <style>
      @font-face { font-family: Display; font-weight: 300; src: url(/assets/fonts/InterDisplay-Light.woff2); }
      @font-face { font-family: Mono; src: url(/assets/fonts/JetBrainsMono-Regular.woff2); }
      canvas { position: absolute; inset: 0; width: ${width}px; height: ${height}px; }
      .title { position: absolute; left: 132px; bottom: 120px; color: #f3efe9; }
      .title h1 { margin: 0; font: 300 96px/1 Display; letter-spacing: -0.01em; }
      .title p { margin: 20px 0 0; font: 21px Mono; letter-spacing: 0.06em; color: #b9b1a6; }
    </style>
    <canvas></canvas>
    <div class="title"><h1>Still life</h1><p>glass · copper · glaze — path traced, ${SAMPLES} samples per pixel</p></div>`;
  title = root.querySelector('.title')!;
  const canvas = root.querySelector('canvas')!;
  // Trace at device pixels: full size for the final render, half for a preview.
  canvas.width = Math.round(width * devicePixelRatio);
  canvas.height = Math.round(height * devicePixelRatio);
  gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })!;
  if (!gl) throw Error('WebGL2 is not available; run ./bin/frame doctor');
  // On the CPU a frame takes minutes, so the film would take hours: say so now, not then.
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  if (/SwiftShader|llvmpipe/iu.test(renderer))
    throw Error(
      `This film path-traces ${SAMPLES} samples per pixel and needs a GPU, but WebGL runs on ${renderer}. Render with FRAME_GL=gpu; ./bin/frame doctor shows the renderer.`,
    );
  if (!Number.isInteger(Math.log2(SAMPLES))) throw Error(`SAMPLES must be a power of two, not ${SAMPLES}`);
  tracer = program(gl, fullscreen, trace);
  developer = program(gl, fullscreen, develop);
  targets = [floatTarget(gl, canvas.width, canvas.height), floatTarget(gl, canvas.width, canvas.height)];
}

/** The camera arcs from left to right around the objects, rising a little and easing in. */
function eyeAt(time: number): Vec3 {
  const t = ease.inOutSine(clamp(time / 8));
  const angle = lerp(-0.4, 0.2, t);
  const radius = lerp(2.75, 3.05, t);
  return [Math.sin(angle) * radius, lerp(0.5, 0.78, t), 0.15 + Math.cos(angle) * radius];
}

/** The key: a softbox overhead and in front, sliding from the left to above the vessel. */
function keyAt(time: number): { centre: Vec3; u: Vec3; v: Vec3 } {
  const angle = lerp(-1.0, 0.15, ease.inOutSine(clamp(time / 8)));
  const centre: Vec3 = [Math.sin(angle) * 1.5, 1.85, 0.1 + Math.cos(angle) * 1.3];
  const n = normalize(sub(TARGET, centre));
  const u = scale(normalize(cross([0, 1, 0], n)), 0.6);
  const v = scale(normalize(cross(n, u)), 0.45);
  return { centre, u, v };
}

/** Focus holds on the glass, racks to the vessel between 2.5 and 5 s, and holds there. */
function focusAt(time: number, eye: Vec3): number {
  const glass = Math.hypot(...sub(GLASS, eye)) - 0.3;
  const vessel = Math.hypot(...sub(VESSEL, eye)) - 0.2;
  return lerp(glass, vessel, ease.inOutCubic(progress(time, 2.5, 5)));
}

export function render({ time, frame, fps }: FrameContext): void {
  const { width, height } = gl.canvas as HTMLCanvasElement;
  gl.viewport(0, 0, width, height);
  for (const target of targets) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  const eye = eyeAt(time);
  const key = keyAt(time);
  gl.useProgram(tracer);
  const u = (name: string) => gl.getUniformLocation(tracer, name);
  gl.uniform2f(u('uResolution'), width, height);
  gl.uniform1ui(u('uFrame'), frame);
  gl.uniform1ui(u('uSamples'), SAMPLES);
  gl.uniform3fv(u('uEyeOpen'), eyeAt(time - SHUTTER / fps / 2));
  gl.uniform3fv(u('uEyeClose'), eyeAt(time + SHUTTER / fps / 2));
  gl.uniform3fv(u('uTarget'), TARGET);
  gl.uniform1f(u('uFov'), FOV);
  gl.uniform1f(u('uAperture'), 0.028);
  gl.uniform1f(u('uFocus'), focusAt(time, eye));
  gl.uniform3fv(u('uKeyC'), key.centre);
  gl.uniform3fv(u('uKeyU'), key.u);
  gl.uniform3fv(u('uKeyV'), key.v);
  gl.uniform1i(u('uAccum'), 0);
  gl.activeTexture(gl.TEXTURE0);
  // One draw per sample, each adding to the sum the previous one wrote: short draws keep the GPU
  // responsive, and a float target keeps the sum exact.
  for (let s = 0; s < SAMPLES; s++) {
    const [from, to] = s % 2 ? [targets[1], targets[0]] : [targets[0], targets[1]];
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.uniform1ui(u('uSample'), s);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.useProgram(developer);
  gl.bindTexture(gl.TEXTURE_2D, targets[SAMPLES % 2]!.texture);
  gl.uniform1i(gl.getUniformLocation(developer, 'uAccum'), 0);
  gl.uniform1f(gl.getUniformLocation(developer, 'uExposure'), 1.1);
  gl.uniform1ui(gl.getUniformLocation(developer, 'uFrame'), frame);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (gl.isContextLost()) throw Error('The WebGL context was lost while tracing this frame');

  const shown = ease.outCubic(progress(time, 5.6, 6.8));
  title.style.opacity = String(shown);
  title.style.transform = `translateY(${(1 - shown) * 16}px)`;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(...a));
