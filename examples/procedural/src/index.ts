import type { FrameContext, SetupContext } from '@frame/motion';
import { ease, lerp, progress } from '@frame/motion';
import { hdrTarget, lookAt, program, type Target, type Vec3 } from './gl.ts';
import { blur, copy, downsample, fullscreen, nebula, point, stars, tonemap } from './shaders.ts';

// A spiral galaxy of 300,000 stars, generated on the GPU from each star's index and the time.
// The camera rises from the plane of the disc to look down on it; type sits on top in HTML.

const STARS = 300_000;
const FOV = (38 * Math.PI) / 180;

let gl: WebGL2RenderingContext;
let canvas: HTMLCanvasElement;
let passes: Record<'nebula' | 'copy' | 'stars' | 'downsample' | 'blur' | 'tonemap', WebGLProgram>;
let hdr: Target;
/** Two quarter-size buffers that the bloom ping-pongs between. */
let bloom: [Target, Target];
/** The nebula, drawn at quarter size. */
let sky: Target;
let title: HTMLElement;
let closing: HTMLElement;

export function setup({ root, width, height }: SetupContext): void {
  root.innerHTML = `
    <style>
      @font-face { font-family: Display; font-weight: 300; src: url(/assets/fonts/InterDisplay-Light.woff2); }
      @font-face { font-family: Mono; src: url(/assets/fonts/JetBrainsMono-Regular.woff2); }
      canvas { position: absolute; inset: 0; width: ${width}px; height: ${height}px; }
      .type { position: absolute; left: 120px; bottom: 120px; color: #eef0ff; text-shadow: 0 0 40px #05071a; }
      .type h1 { margin: 0; font: 300 132px/1 Display; letter-spacing: -0.01em; }
      .type p { margin: 18px 0 0; font: 22px Mono; color: #aab3d9; letter-spacing: 0.04em; }
      .closing h1 { font-size: 64px; }
    </style>
    <canvas></canvas>
    <div class="type title"><h1>Spiral</h1><p>300,000 stars · position = f(index, time)</p></div>
    <div class="type closing"><h1>Every frame is a function of time.</h1><p>WebGL2 · hashed per star · nothing carried between frames</p></div>`;
  canvas = root.querySelector('canvas')!;
  // Draw at device pixels: full size for the final render, half for a preview.
  canvas.width = Math.round(width * devicePixelRatio);
  canvas.height = Math.round(height * devicePixelRatio);
  gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true })!;
  if (!gl) throw Error('WebGL2 is not available; run ./bin/frame doctor, or try FRAME_GL=software');
  passes = {
    nebula: program(gl, fullscreen, nebula),
    copy: program(gl, fullscreen, copy),
    stars: program(gl, stars, point),
    downsample: program(gl, fullscreen, downsample),
    blur: program(gl, fullscreen, blur),
    tonemap: program(gl, fullscreen, tonemap),
  };
  hdr = hdrTarget(gl, canvas.width, canvas.height);
  const quarter = [Math.ceil(canvas.width / 4), Math.ceil(canvas.height / 4)] as const;
  bloom = [hdrTarget(gl, ...quarter), hdrTarget(gl, ...quarter)];
  sky = hdrTarget(gl, ...quarter);
  title = root.querySelector('.title')!;
  closing = root.querySelector('.closing')!;
}

/** The camera rises from near the disc's plane, circles a third of a turn and closes in. */
function cameraAt(time: number) {
  const t = ease.inOutSine(progress(time, 0, 20));
  const yaw = lerp(-0.5, 1.6, t);
  const elevation = lerp(0.1, 1.0, ease.inOutCubic(progress(time, 1, 18)));
  const distance = lerp(3.3, 1.7, t);
  const target: Vec3 = [lerp(0.12, 0, t), 0, 0];
  const eye: Vec3 = [
    target[0] + distance * Math.cos(elevation) * Math.sin(yaw),
    distance * Math.sin(elevation),
    target[2] + distance * Math.cos(elevation) * Math.cos(yaw),
  ];
  // The galaxy leans right while type is on screen, leaving the dark side for the words.
  const shift = lerp(0.18, 0.4, t);
  return { eye, target, shift };
}

export function render({ time, frame }: FrameContext): void {
  const { eye, target, shift } = cameraAt(time);
  const aspect = canvas.width / canvas.height;
  const view = lookAt(eye, target, FOV, aspect, shift);
  const set = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);

  const pass = (p: WebGLProgram, source: Target, target: Target | null, uniforms: () => void) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.width ?? canvas.width, target?.height ?? canvas.height);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform1i(set(p, 'uSrc'), 0);
    uniforms();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // The nebula at quarter size, then scaled up into the HDR buffer.
  gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sky.framebuffer);
  gl.viewport(0, 0, sky.width, sky.height);
  gl.useProgram(passes.nebula);
  gl.uniform3fv(set(passes.nebula, 'uRight'), view.right);
  gl.uniform3fv(set(passes.nebula, 'uUp'), view.up);
  gl.uniform3fv(set(passes.nebula, 'uForward'), view.forward);
  gl.uniform1f(set(passes.nebula, 'uTan'), Math.tan(FOV / 2));
  gl.uniform1f(set(passes.nebula, 'uAspect'), aspect);
  gl.uniform1f(set(passes.nebula, 'uTime'), time);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  pass(passes.copy, sky, hdr, () => {});

  // Stars add light into the HDR buffer.
  gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.framebuffer);
  gl.viewport(0, 0, hdr.width, hdr.height);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.useProgram(passes.stars);
  gl.uniformMatrix4fv(set(passes.stars, 'uViewProj'), false, view.viewProj);
  gl.uniform3fv(set(passes.stars, 'uEye'), eye);
  gl.uniform1f(set(passes.stars, 'uTime'), time);
  gl.uniform1f(set(passes.stars, 'uPixels'), canvas.height);
  gl.drawArrays(gl.POINTS, 0, STARS);
  gl.disable(gl.BLEND);

  // Bloom: shrink to a quarter, blur twice in each direction, widening the second time.
  const [a, b] = bloom;
  pass(passes.downsample, hdr, a, () =>
    gl.uniform2f(set(passes.downsample, 'uTexel'), 1 / hdr.width, 1 / hdr.height),
  );
  for (const spread of [1, 2.5]) {
    pass(passes.blur, a, b, () => gl.uniform2f(set(passes.blur, 'uStep'), spread / a.width, 0));
    pass(passes.blur, b, a, () => gl.uniform2f(set(passes.blur, 'uStep'), 0, spread / a.height));
  }

  pass(passes.tonemap, hdr, null, () => {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, a.texture);
    gl.uniform1i(set(passes.tonemap, 'uHdr'), 0);
    gl.uniform1i(set(passes.tonemap, 'uBloom'), 1);
    gl.uniform1f(set(passes.tonemap, 'uBloomStrength'), 1.6);
    gl.uniform1f(set(passes.tonemap, 'uExposure'), lerp(0.2, 1.25, ease.outCubic(progress(time, 0, 1.6))));
    gl.uniform1f(set(passes.tonemap, 'uFrame'), frame);
  });

  const show = (el: HTMLElement, from: number, to: number) => {
    const opacity = progress(time, from, from + 1.2) * (1 - progress(time, to - 1, to));
    el.style.opacity = String(opacity);
    el.style.transform = `translateY(${lerp(16, -8, progress(time, from, to))}px)`;
  };
  show(title, 1.4, 7.5);
  show(closing, 14, 21);
}
