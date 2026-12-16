// Small WebGL2 and matrix helpers: just what this piece needs.

export type Vec3 = readonly [number, number, number];

export function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(`Shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(`Program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

export interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

/** A floating-point render target, so thousands of overlapping stars add up without clipping. */
export function hdrTarget(gl: WebGL2RenderingContext, width: number, height: number): Target {
  if (!gl.getExtension('EXT_color_buffer_float'))
    throw Error('This piece needs EXT_color_buffer_float; try FRAME_GL=software');
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const framebuffer = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw Error('The floating-point render target is incomplete on this GPU');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texture, framebuffer, width, height };
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Camera basis and the column-major view-projection matrix for a perspective camera. `shift`
 * moves the image sideways in the frame (a lens shift), in fractions of half the width.
 */
export function lookAt(
  eye: Vec3,
  target: Vec3,
  fovY: number,
  aspect: number,
  shift = 0,
  near = 0.01,
  far = 100,
) {
  const forward = normalize(sub(target, eye));
  const right = normalize(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const f = 1 / Math.tan(fovY / 2);
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // View: rows are right, up, -forward; projection: standard OpenGL perspective.
  const view = [right, up, [-forward[0], -forward[1], -forward[2]] as Vec3];
  const t = [-dot(right, eye), -dot(up, eye), dot(forward, eye)];
  const pa = f / aspect;
  const pb = f;
  const pc = (far + near) / (near - far);
  const pd = (2 * far * near) / (near - far);
  const m = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const v = (row: number) => (col < 3 ? view[row]![col]! : t[row]!);
    m[col * 4 + 0] = pa * v(0) - shift * v(2);
    m[col * 4 + 1] = pb * v(1);
    m[col * 4 + 2] = pc * v(2) + (col === 3 ? pd : 0);
    m[col * 4 + 3] = -v(2);
  }
  return { viewProj: m, right, up, forward };
}
