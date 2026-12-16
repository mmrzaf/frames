// GLSL for the three passes. Every star's place is a pure function of its index and the time, so
// any frame can be drawn alone and every worker draws the same pixels.

const hash = /* glsl */ `
  uint pcg(uint v) {
    uint state = v * 747796405u + 2891336453u;
    uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
  }
  float rnd(uint i, uint k) { return float(pcg(i * 8u + k)) / 4294967295.0; }
  float gauss(float a, float b) { return sqrt(-2.0 * log(max(a, 1e-7))) * cos(6.2831853 * b); }
  float h2(vec2 p) { return float(pcg(uint(int(p.x) + 4096) * 7919u + uint(int(p.y) + 4096))) / 4294967295.0; }
  float noise2(vec2 x) {
    vec2 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
  }
`;

/** Fullscreen triangle; no vertex buffer needed. */
export const fullscreen = /* glsl */ `#version 300 es
  out vec2 vUv;
  void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

/**
 * Dust and glow behind the galaxy, sampled along each view ray so it turns with the camera. It has
 * no fine detail, so it is drawn at quarter size and scaled up: a sixteenth of the cost.
 */
export const nebula = /* glsl */ `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 color;
  uniform vec3 uRight, uUp, uForward;
  uniform float uTan, uAspect, uTime;

  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float sum = 0.0, amp = 0.5;
    for (int i = 0; i < 5; i++) { sum += amp * noise(p); p = p * 2.03 + 11.7; amp *= 0.5; }
    return sum;
  }
  void main() {
    vec2 uv = vUv * 2.0 - 1.0;
    vec3 dir = normalize(uForward + uv.x * uTan * uAspect * uRight + uv.y * uTan * uUp);
    float cloud = fbm(dir * 2.4 + vec3(0.0, 0.0, uTime * 0.008));
    float wisps = fbm(dir * 5.0 + 3.1);
    vec3 c = vec3(0.004, 0.005, 0.014);
    c += vec3(0.030, 0.020, 0.075) * smoothstep(0.38, 0.85, cloud);
    c += vec3(0.070, 0.022, 0.045) * smoothstep(0.52, 0.92, wisps) * smoothstep(0.4, 0.8, cloud);
    color = vec4(c, 1.0);
  }`;

/** Stars: a two-armed logarithmic spiral, a bulge and a far sky shell, drawn as soft points. */
export const stars = /* glsl */ `#version 300 es
  precision highp float;
  uniform mat4 uViewProj;
  uniform vec3 uEye;
  uniform float uTime, uPixels;
  out vec3 vColor;
  ${hash}
  void main() {
    uint i = uint(gl_VertexID);
    float a = rnd(i, 0u), b = rnd(i, 1u), c = rnd(i, 2u), d = rnd(i, 3u);
    float e = rnd(i, 4u), f = rnd(i, 5u), g = rnd(i, 6u);
    vec3 p;
    vec3 tint;
    float bright;
    if (a < 0.04) {
      // Distant stars on a shell around everything: they give the camera's motion parallax.
      vec3 dir = normalize(vec3(gauss(b, c), gauss(d, e), gauss(f, g)));
      p = dir * 28.0;
      tint = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.86, 0.7), d);
      bright = 0.5 + 3.0 * pow(e, 8.0);
    } else if (a < 0.20) {
      // The bulge: an old, warm, slightly flattened ball, turning slowly.
      float r = 0.2 * abs(gauss(b, c));
      vec3 dir = normalize(vec3(gauss(d, e), 0.6 * gauss(f, g), gauss(e, b)));
      float turn = uTime * 0.25 / (r + 0.3);
      p = vec3(cos(turn) * dir.x - sin(turn) * dir.z, dir.y, sin(turn) * dir.x + cos(turn) * dir.z) * r;
      tint = mix(vec3(1.0, 0.72, 0.45), vec3(1.0, 0.88, 0.7), d);
      bright = 0.55 + 1.6 * pow(f, 4.0);
    } else {
      // The disc: exponential in radius, crowded along two arms at a fixed pitch.
      float r = 0.05 + 0.3 * -log(1.0 - b * 0.975);
      float arm = floor(c * 2.0);
      float theta = log(r / 0.07) / tan(0.3) + arm * 3.14159265;
      // Near the core the arms dissolve into the disc, as in real spirals.
      bool inArm = d < mix(0.25, 0.8, smoothstep(0.08, 0.5, r));
      float spread = 0.3 + 0.3 * r;
      float off = inArm ? gauss(e, f) * spread : (e * 2.0 - 1.0) * 3.14159265;
      // The pattern turns rigidly; each star drifts against it with its own orbital speed.
      float orbit = 0.32 / (r + 0.22);
      theta += off + uTime * 0.07 + (orbit - 0.9) * uTime * 0.035;
      float height = gauss(g, b) * (0.012 + 0.035 * exp(-r * 4.0));
      p = vec3(cos(theta) * r, height, sin(theta) * r);
      float armness = inArm ? exp(-1.4 * off * off / (spread * spread)) : 0.0;
      tint = mix(vec3(1.0, 0.8, 0.62), vec3(0.6, 0.76, 1.0), armness);
      if (inArm && f > 0.988) tint = vec3(1.0, 0.42, 0.62);
      // Star-forming knots along the arms, fixed to the pattern so they travel with it.
      float knots = noise2(vec2(r * 14.0, (theta - uTime * 0.07) * 4.0));
      bright = (0.18 + 0.8 * armness * (0.35 + 1.3 * knots * knots)) * (0.45 + 2.6 * pow(g, 6.0));
    }
    gl_Position = uViewProj * vec4(p, 1.0);
    float dist = max(length(p - uEye), 0.05);
    float scale = uPixels / 1080.0;
    gl_PointSize = clamp(2.4 * scale * (0.6 + 0.5 * bright) * (1.6 / dist), 1.0, 8.0);
    vColor = tint * bright * 0.2;
  }`;

export const point = /* glsl */ `#version 300 es
  precision highp float;
  in vec3 vColor;
  out vec4 color;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d2 = dot(q, q);
    if (d2 > 1.0) discard;
    color = vec4(vColor * exp(-d2 * 4.0), 1.0);
  }`;

/** Copy a texture, scaled by the hardware's bilinear filter. */
export const copy = /* glsl */ `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D uSrc;
  void main() { color = texture(uSrc, vUv); }`;

/** Quarter-size copy of the light above a threshold, so stars bloom and the nebula does not. */
export const downsample = /* glsl */ `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  void main() {
    vec3 c = texture(uSrc, vUv + vec2(-uTexel.x, -uTexel.y)).rgb + texture(uSrc, vUv + vec2(uTexel.x, -uTexel.y)).rgb
           + texture(uSrc, vUv + vec2(-uTexel.x, uTexel.y)).rgb + texture(uSrc, vUv + vec2(uTexel.x, uTexel.y)).rgb;
    color = vec4(max(c * 0.25 - 0.12, 0.0), 1.0);
  }`;

/** One direction of a 9-tap Gaussian, in five bilinear samples. */
export const blur = /* glsl */ `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D uSrc;
  uniform vec2 uStep;
  void main() {
    vec3 c = texture(uSrc, vUv).rgb * 0.2270270;
    c += (texture(uSrc, vUv + uStep * 1.3846153).rgb + texture(uSrc, vUv - uStep * 1.3846153).rgb) * 0.3162162;
    c += (texture(uSrc, vUv + uStep * 3.2307692).rgb + texture(uSrc, vUv - uStep * 3.2307692).rgb) * 0.0702703;
    color = vec4(c, 1.0);
  }`;

/** HDR plus bloom to display: exposure, a filmic curve, vignette and a fixed-per-frame grain. */
export const tonemap = /* glsl */ `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 color;
  uniform sampler2D uHdr, uBloom;
  uniform float uExposure, uFrame, uBloomStrength;
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  float grain(vec2 p) { return fract(sin(dot(p + uFrame * 0.731, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 c = aces((texture(uHdr, vUv).rgb + texture(uBloom, vUv).rgb * uBloomStrength) * uExposure);
    vec2 v = vUv - 0.5;
    c *= 1.0 - 0.55 * dot(v, v);
    c = pow(c, vec3(1.0 / 2.2));
    c += (grain(gl_FragCoord.xy) - 0.5) / 255.0 * 1.5;
    color = vec4(c, 1.0);
  }`;
