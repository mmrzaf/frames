// GLSL for a small Monte Carlo path tracer over an analytic studio scene, and the pass that turns
// its accumulated light into a picture. Units are metres; y is up; the sweep's floor is y = 0.

export const fullscreen = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/**
 * One sample per pixel per draw, added to the running sum in `uAccum`. Everything random comes
 * from (pixel, frame, sample), so any frame renders the same alone, in any order, on any worker.
 */
export const trace = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uAccum;
uniform vec2 uResolution;
uniform uint uFrame;
uniform uint uSample;
// The camera at shutter open and close, the point it looks at, and its lens.
uniform vec3 uEyeOpen, uEyeClose, uTarget;
uniform float uFov, uAperture, uFocus;
// The key softbox: centre and half-extent axes; it emits along cross(u, v).
uniform vec3 uKeyC, uKeyU, uKeyV;
out vec4 outColor;

const float PI = 3.14159265;
const float EPS = 1e-4;
const float FAR = 1e9;
const int BOUNCES = 6;

// The sweep: a floor that curves up into a wall through a quarter cylinder (the cove).
const float COVE_Z = -0.9;
const float COVE_R = 1.4;
const vec3 SWEEP = vec3(0.15, 0.142, 0.132);

// A glass sphere, a copper sphere and a glazed ceramic vessel with rounded edges.
const vec4 GLASS = vec4(-0.58, 0.40, 0.18, 0.40);
const vec3 GLASS_ABSORB = vec3(0.12, 0.03, 0.06);
const vec4 COPPER = vec4(0.34, 0.24, 0.62, 0.24);
const vec3 COPPER_F0 = vec3(0.955, 0.638, 0.538);
const vec3 VESSEL = vec3(0.5, 0.0, -0.34);
const float VESSEL_R = 0.30;
const float VESSEL_H = 0.92;
const float VESSEL_ROUND = 0.07;
const vec3 GLAZE = vec3(0.80, 0.74, 0.66);

// A tall, thin strip light behind and to the right, for a rim; a large dim card in front and to
// the right, for the metal and glaze to reflect. As in a studio, the lights stay out of the
// picture: the camera sees through them, while reflections and lighting see them.
const vec3 RIM_C = vec3(2.6, 1.3, -0.8);
const vec3 RIM_U = vec3(0.1, 0.0, 0.12);
const vec3 RIM_V = vec3(0.0, 1.2, 0.0);
const vec3 FILL_C = vec3(2.4, 0.9, 3.0);
const vec3 FILL_U = vec3(-0.8, 0.0, 0.7);
const vec3 FILL_V = vec3(0.0, 0.8, 0.0);
const vec3 KEY_LE = vec3(11.0, 10.2, 9.0);
const vec3 RIM_LE = vec3(16.0, 17.5, 20.0);
const vec3 FILL_LE = vec3(0.55, 0.58, 0.62);
const vec3 AMBIENT = vec3(0.004, 0.0042, 0.0048);

const int SWEEP_ID = 1, GLASS_ID = 2, COPPER_ID = 3, VESSEL_ID = 4, KEY_ID = 5, RIM_ID = 6, FILL_ID = 7;

uint state;
uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rnd() {
  state = pcg(state);
  return float(state) / 4294967296.0;
}

// Low-discrepancy pairs: the R2 sequence over this pixel's samples, so they spread evenly over the
// lens, the lights, the first bounce and the glass instead of clumping. Each use takes the samples
// in its own order (an odd multiplier permutes 0..uSamples-1 when that is a power of two) and its
// own offset, so no two uses move in step. Independent random numbers serve everything else.
uniform uint uSamples;
uint pixelKey;
vec2 even(uint use) {
  uint h = pcg(pixelKey ^ (use * 0x9e3779b9u));
  uint index = ((h | 1u) * uSample + pcg(h)) & (uSamples - 1u);
  vec2 offset = vec2(float(pcg(h + 1u)), float(pcg(h + 2u))) / 4294967296.0;
  return fract(vec2(0.7548776662, 0.5698402910) * float(index) + offset);
}
vec2 random2() {
  return vec2(rnd(), rnd());
}

struct Hit { float t; vec3 n; int id; };

void sphere(vec3 ro, vec3 rd, vec4 s, int id, inout Hit h) {
  vec3 oc = ro - s.xyz;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - s.w * s.w;
  float d = b * b - c;
  if (d < 0.0) return;
  d = sqrt(d);
  float t = -b - d;
  if (t < EPS) t = -b + d;
  if (t < EPS || t > h.t) return;
  h = Hit(t, (ro + rd * t - s.xyz) / s.w, id);
}

void rectangle(vec3 ro, vec3 rd, vec3 c, vec3 u, vec3 v, int id, inout Hit h) {
  vec3 n = normalize(cross(u, v));
  float denom = dot(rd, n);
  if (denom >= 0.0) return;
  float t = dot(c - ro, n) / denom;
  if (t < EPS || t > h.t) return;
  vec3 local = ro + rd * t - c;
  if (abs(dot(local, u)) > dot(u, u) || abs(dot(local, v)) > dot(v, v)) return;
  h = Hit(t, n, id);
}

void sweep(vec3 ro, vec3 rd, inout Hit h) {
  if (rd.y < 0.0) {
    float t = -ro.y / rd.y;
    if (t > EPS && t < h.t && ro.z + rd.z * t >= COVE_Z) h = Hit(t, vec3(0, 1, 0), SWEEP_ID);
  }
  if (rd.z < 0.0) {
    float t = (COVE_Z - COVE_R - ro.z) / rd.z;
    float y = ro.y + rd.y * t;
    if (t > EPS && t < h.t && y >= COVE_R && y < 9.0) h = Hit(t, vec3(0, 0, 1), SWEEP_ID);
  }
  // The cove: the inside of a cylinder along x, used only in its lower back quadrant.
  vec2 o = vec2(ro.y - COVE_R, ro.z - COVE_Z);
  vec2 d = rd.yz;
  float a = dot(d, d);
  float b = dot(o, d);
  float disc = b * b - a * (dot(o, o) - COVE_R * COVE_R);
  if (a < 1e-12 || disc < 0.0) return;
  disc = sqrt(disc);
  for (int i = 0; i < 2; i++) {
    float t = (-b + (i == 0 ? -disc : disc)) / a;
    vec3 p = ro + rd * t;
    if (t > EPS && t < h.t && p.y <= COVE_R && p.z <= COVE_Z) {
      h = Hit(t, vec3(0.0, COVE_R - p.y, COVE_Z - p.z) / COVE_R, SWEEP_ID);
      return;
    }
  }
}

/** Signed distance to the vessel: a cylinder with rounded edges, standing on the floor. */
float vesselDistance(vec3 p) {
  vec3 q = p - VESSEL;
  vec2 e = vec2(length(q.xz) - VESSEL_R + VESSEL_ROUND, abs(q.y - VESSEL_H * 0.5) - VESSEL_H * 0.5 + VESSEL_ROUND);
  return min(max(e.x, e.y), 0.0) + length(max(e, 0.0)) - VESSEL_ROUND;
}

void vessel(vec3 ro, vec3 rd, inout Hit h) {
  // March only inside the vessel's bounding sphere.
  vec3 centre = VESSEL + vec3(0.0, VESSEL_H * 0.5, 0.0);
  float radius = length(vec2(VESSEL_R, VESSEL_H * 0.5)) + 0.01;
  vec3 oc = ro - centre;
  float b = dot(oc, rd);
  float d = b * b - dot(oc, oc) + radius * radius;
  if (d < 0.0) return;
  float t = max(-b - sqrt(d), EPS);
  float end = min(-b + sqrt(d), h.t);
  for (int i = 0; i < 64 && t < end; i++) {
    float s = vesselDistance(ro + rd * t);
    if (s < 2e-4) {
      vec3 p = ro + rd * t;
      vec2 k = vec2(1e-4, 0.0);
      vec3 n = normalize(vec3(
        vesselDistance(p + k.xyy) - vesselDistance(p - k.xyy),
        vesselDistance(p + k.yxy) - vesselDistance(p - k.yxy),
        vesselDistance(p + k.yyx) - vesselDistance(p - k.yyx)));
      h = Hit(t, n, VESSEL_ID);
      return;
    }
    t += s;
  }
}

Hit scene(vec3 ro, vec3 rd, bool lights) {
  Hit h = Hit(FAR, vec3(0), 0);
  sweep(ro, rd, h);
  sphere(ro, rd, GLASS, GLASS_ID, h);
  sphere(ro, rd, COPPER, COPPER_ID, h);
  vessel(ro, rd, h);
  if (lights) {
    rectangle(ro, rd, uKeyC, uKeyU, uKeyV, KEY_ID, h);
    rectangle(ro, rd, RIM_C, RIM_U, RIM_V, RIM_ID, h);
    rectangle(ro, rd, FILL_C, FILL_U, FILL_V, FILL_ID, h);
  }
  return h;
}

/** Light reaching p along a shadow ray. Glass lets a tinted share through (no caustics). */
vec3 visible(vec3 p, vec3 d, float dist) {
  Hit h = scene(p, d, false);
  if (h.t >= dist) return vec3(1.0);
  if (h.id != GLASS_ID) return vec3(0.0);
  vec3 beyond = p + d * h.t;
  // Step through the sphere and look again past it.
  vec3 oc = beyond - GLASS.xyz;
  float far = -dot(oc, d) + sqrt(max(0.0, dot(oc, d) * dot(oc, d) - dot(oc, oc) + GLASS.w * GLASS.w));
  vec3 exit = beyond + d * (far + EPS);
  Hit after = scene(exit, d, false);
  if (after.t < dist - h.t - far) return vec3(0.0);
  return 0.62 * exp(-GLASS_ABSORB * far);
}

/** Next-event estimate of one rectangular light at a diffuse point, with its shadow. */
vec3 rectLight(vec3 p, vec3 n, vec3 c, vec3 u, vec3 v, vec3 radiance, vec2 x) {
  vec3 q = c + (2.0 * x.x - 1.0) * u + (2.0 * x.y - 1.0) * v;
  vec3 d = q - p;
  float d2 = dot(d, d);
  float dist = sqrt(d2);
  d /= dist;
  vec3 ln = normalize(cross(u, v));
  float cl = -dot(d, ln);
  float cs = dot(n, d);
  if (cl <= 0.0 || cs <= 0.0) return vec3(0.0);
  float area = 4.0 * length(u) * length(v);
  return radiance * visible(p + n * EPS, d, dist - 2.0 * EPS) * cs * cl * area / d2;
}

vec3 direct(vec3 p, vec3 n, bool first) {
  return rectLight(p, n, uKeyC, uKeyU, uKeyV, KEY_LE, first ? even(3u) : random2()) +
    rectLight(p, n, RIM_C, RIM_U, RIM_V, RIM_LE, first ? even(4u) : random2()) +
    rectLight(p, n, FILL_C, FILL_U, FILL_V, FILL_LE, first ? even(5u) : random2());
}

vec3 cosineSample(vec3 n, vec2 x) {
  float a = 2.0 * PI * x.x;
  float r = sqrt(x.y);
  vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0)));
  vec3 b = cross(n, t);
  return normalize(t * r * cos(a) + b * r * sin(a) + n * sqrt(1.0 - r * r));
}

/** A reflection blurred by roughness, kept above the surface. */
vec3 glossy(vec3 rd, vec3 n, float roughness) {
  vec3 r = reflect(rd, n);
  float z = 2.0 * rnd() - 1.0;
  float a = 2.0 * PI * rnd();
  vec3 jitter = vec3(sqrt(1.0 - z * z) * vec2(cos(a), sin(a)), z) * pow(rnd(), 1.0 / 3.0);
  vec3 g = normalize(r + roughness * jitter);
  return dot(g, n) > 0.0 ? g : r;
}

float schlick(float cosine, float f0) {
  return f0 + (1.0 - f0) * pow(1.0 - cosine, 5.0);
}

float dielectric(float cosi, float eta) {
  float sint2 = eta * eta * (1.0 - cosi * cosi);
  if (sint2 >= 1.0) return 1.0;
  float cost = sqrt(1.0 - sint2);
  float rs = (eta * cosi - cost) / (eta * cosi + cost);
  float rp = (cosi - eta * cost) / (cosi + eta * cost);
  return 0.5 * (rs * rs + rp * rp);
}

vec3 radiance(vec3 ro, vec3 rd) {
  vec3 sum = vec3(0.0);
  vec3 weight = vec3(1.0);
  // A light found by a ray counts only on a path that has not yet bounced off a diffuse surface:
  // straight after one, the next-event estimate has already counted it, and later through glass
  // or metal it would be a caustic, which converges too slowly to show without speckle.
  bool emitted = true;
  uint interfaces = 0u;
  for (int bounce = 0; bounce < BOUNCES; bounce++) {
    Hit h = scene(ro, rd, bounce > 0);
    if (h.id == 0) {
      sum += weight * AMBIENT;
      break;
    }
    if (h.id >= KEY_ID) {
      if (emitted) sum += weight * (h.id == KEY_ID ? KEY_LE : h.id == RIM_ID ? RIM_LE : FILL_LE);
      break;
    }
    vec3 p = ro + rd * h.t;
    vec3 n = h.n;
    if (h.id == GLASS_ID) {
      bool inside = dot(rd, n) > 0.0;
      vec3 facing = inside ? -n : n;
      float eta = inside ? 1.5 : 1.0 / 1.5;
      if (inside) weight *= exp(-GLASS_ABSORB * h.t);
      float cosi = -dot(rd, facing);
      vec3 refracted = refract(rd, facing, eta);
      // Reflect or refract in proportion to the Fresnel term. Into and out of the glass the choice
      // is spread evenly over the pixel's samples: a coin per sample would speckle what is seen
      // through the glass, since a bright light can lie on one side of the choice.
      float choice = interfaces < 2u ? even(7u + interfaces).x : rnd();
      interfaces++;
      if (choice < dielectric(cosi, eta) || refracted == vec3(0.0)) {
        rd = reflect(rd, facing);
        ro = p + facing * EPS;
      } else {
        rd = refracted;
        ro = p - facing * EPS;
      }
      continue;
    }
    float cosine = max(0.0, -dot(rd, n));
    if (h.id == COPPER_ID) {
      weight *= COPPER_F0 + (1.0 - COPPER_F0) * pow(1.0 - cosine, 5.0);
      rd = glossy(rd, n, 0.09);
      ro = p + n * EPS;
      continue;
    }
    // The glaze is a clear coat over a diffuse body; the sweep is matte paper.
    bool glaze = h.id == VESSEL_ID;
    if (glaze && rnd() < schlick(cosine, 0.04)) {
      rd = glossy(rd, n, 0.04);
      ro = p + n * EPS;
      continue;
    }
    vec3 albedo = glaze ? GLAZE : SWEEP;
    sum += weight * albedo / PI * direct(p, n, emitted);
    weight *= albedo;
    rd = cosineSample(n, emitted ? even(6u) : random2());
    ro = p + n * EPS;
    emitted = false;
  }
  return sum;
}

void main() {
  uvec2 pixel = uvec2(gl_FragCoord.xy);
  state = pcg(pixel.x + pcg(pixel.y + pcg(uFrame * 4096u + uSample)));
  pixelKey = pcg(pixel.x + pcg(pixel.y + pcg(uFrame)));
  vec2 jitter = even(0u);
  vec2 aperture = even(1u);

  float shutter = even(2u).x;
  vec3 eye = mix(uEyeOpen, uEyeClose, shutter);
  vec3 forward = normalize(uTarget - eye);
  vec3 right = normalize(cross(forward, vec3(0, 1, 0)));
  vec3 up = cross(right, forward);
  vec2 uv = (gl_FragCoord.xy - 0.5 + jitter - 0.5 * uResolution) / uResolution.y;
  vec3 dir = normalize(forward + tan(uFov * 0.5) * 2.0 * (uv.x * right + uv.y * up));
  // A thin lens: rays leave a point on the aperture disc and meet on the plane of focus.
  vec3 focal = eye + dir * (uFocus / dot(dir, forward));
  float a = 2.0 * PI * aperture.x;
  vec3 lens = eye + uAperture * sqrt(aperture.y) * (cos(a) * right + sin(a) * up);
  vec3 c = radiance(lens, normalize(focal - lens));
  // A firefly from a rare path would sit on the frame as a bright dot; clamp single samples.
  c = min(c, vec3(24.0));
  outColor = texelFetch(uAccum, ivec2(pixel), 0) + vec4(c, 1.0);
}`;

/** Average, expose, tone map (ACES fit), then a little vignette, grain and dither. */
export const develop = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uAccum;
uniform float uExposure;
uniform uint uFrame;
out vec4 outColor;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 srgb(vec3 c) {
  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x) / 4294967296.0;
}

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  vec4 sum = texelFetch(uAccum, pixel, 0);
  vec3 c = sum.rgb / max(sum.a, 1.0) * uExposure;
  vec2 size = vec2(textureSize(uAccum, 0));
  vec2 q = gl_FragCoord.xy / size - 0.5;
  c *= 1.0 - 0.35 * dot(q, q) * 1.6;
  c = srgb(aces(c));
  float grain = hash(uvec3(pixel, uFrame)) + hash(uvec3(pixel + 7919, uFrame)) - 1.0;
  c += grain * 0.012 * (0.4 + 0.6 * (1.0 - c));
  outColor = vec4(c, 1.0);
}`;
