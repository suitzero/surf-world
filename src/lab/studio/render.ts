/**
 * Wave Studio — WebGL2 renderer (no dependencies).
 *
 * Passes: sky -> seabed (opaque, contours + break-zone map) -> water
 * (dynamic mesh, alpha so the bottom reads through shallow water, opaque on
 * wave faces) -> optional cut-plane cap (stencil even-odd fill of the slice
 * polygon, so the barrel's air stays empty) -> spray points.
 *
 * Lighting: sun behind the waves (from offshore), so the lip and the upper
 * face glow turquoise when you look into the wave — the cue that makes a
 * plunging lip read as thin moving water.
 */
import { LX, LZ } from './bathy.ts';
import type { Bathymetry } from './bathy.ts';
import { NU, STRIDE } from './surface.ts';
import { NS, sliceZ } from './waves.ts';

type Mat4 = Float32Array;

function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

function lookAt(eye: number[], at: number[], up: number[]): Mat4 {
  const zx = eye[0] - at[0];
  const zy = eye[1] - at[1];
  const zz = eye[2] - at[2];
  let l = Math.hypot(zx, zy, zz) || 1;
  const z = [zx / l, zy / l, zz / l];
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
  l = Math.hypot(x[0], x[1], x[2]) || 1;
  x = [x[0] / l, x[1] / l, x[2] / l];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const m = new Float32Array(16);
  m[0] = x[0]; m[4] = x[1]; m[8] = x[2];
  m[1] = y[0]; m[5] = y[1]; m[9] = y[2];
  m[2] = z[0]; m[6] = z[1]; m[10] = z[2];
  m[12] = -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]);
  m[13] = -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]);
  m[14] = -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]);
  m[15] = 1;
  return m;
}

function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

// ---------------------------------------------------------------- shaders

const COMMON = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uCam;
uniform float uTime;
uniform float uCut;
vec3 skyCol(vec3 d) {
  float h = clamp(d.y, -0.2, 1.0);
  vec3 zen = vec3(0.08, 0.26, 0.62);
  vec3 hor = vec3(0.55, 0.73, 0.90);
  vec3 c = mix(hor, zen, pow(max(h, 0.0), 0.55));
  if (h < 0.0) c = mix(hor, vec3(0.18, 0.35, 0.45), min(1.0, -h * 5.0));
  float s = max(dot(d, uSun), 0.0);
  c += vec3(1.0, 0.85, 0.6) * (pow(s, 8.0) * 0.35 + pow(s, 900.0) * 18.0);
  return c;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
vec3 tonemap(vec3 c) {
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

const SKY_VS = /* glsl */ `#version 300 es
in vec2 aPos; out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.9999, 1.0); }`;

const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
uniform mat4 uInvVP;
in vec2 vNdc; out vec4 o;
void main() {
  vec4 p = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w - uCam);
  o = vec4(tonemap(skyCol(d)), 1.0);
}`;

const BED_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec3 aNrm; in float aRock;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out float vRock;
void main() { vP = aPos; vN = aNrm; vRock = aRock; gl_Position = uVP * vec4(aPos, 1.0); }`;

const BED_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
uniform sampler2D uBreak;
uniform float uContours;
uniform float uBreakOn;
uniform float uDepthColor;
uniform vec2 uDomain;
in vec3 vP; in vec3 vN; in float vRock; out vec4 o;
void main() {
  if (vP.z > uCut) discard;
  vec3 N = normalize(vN);
  float depth = -vP.y;
  float n = fbm(vP.xz * 0.6);
  vec3 sand = mix(vec3(0.80, 0.70, 0.50), vec3(0.88, 0.80, 0.62), n);
  vec3 rock = mix(vec3(0.30, 0.30, 0.26), vec3(0.45, 0.42, 0.33), fbm(vP.xz * 1.3));
  rock = mix(rock, vec3(0.25, 0.36, 0.25), smoothstep(0.55, 0.8, fbm(vP.xz * 0.4 + 3.0)) * 0.6);
  vec3 alb = mix(sand, rock, clamp(vRock, 0.0, 1.0));
  // aRock > 1.5 marks built parts: 2 = timber, 3 = armour stone.
  bool built = vRock > 1.5;
  if (built) {
    float grain = noise(vec2((vP.x + vP.y) * 6.0, vP.z * 2.0));
    vec3 timber = mix(vec3(0.36, 0.26, 0.17), vec3(0.52, 0.40, 0.27), grain);
    vec3 stone = mix(vec3(0.36, 0.35, 0.33), vec3(0.58, 0.56, 0.52), fbm(vP.xz * 1.7 + vP.y));
    alb = vRock > 2.5 ? stone : timber;
    // Weed and wet band around the waterline.
    alb = mix(alb, vec3(0.13, 0.17, 0.10), 0.75 * (1.0 - smoothstep(0.2, 1.4, vP.y)));
  }
  float dif = max(dot(N, uSun), 0.0) * 0.8 + 0.3;
  vec3 c = alb * dif;
  if (depth > 0.0) {
    // Caustics (two scrolling cell patterns), fading with depth.
    vec2 q = vP.xz * 0.45;
    float ca = pow(abs(sin(fbm(q + uTime * 0.35) * 6.3) * sin(fbm(q * 1.3 - uTime * 0.27) * 6.3)), 3.0);
    c += vec3(0.9, 1.0, 0.95) * ca * 0.3 * exp(-depth * 0.3);
    c *= mix(vec3(0.85, 0.95, 0.95), vec3(0.25, 0.5, 0.6), clamp(depth * 0.15, 0.0, 1.0));
  } else {
    c *= 1.08; // dry sand
  }
  if (uDepthColor > 0.5 && depth > 0.0 && !built) {
    // Depth colour map: red (awash) -> yellow -> green -> blue (deep).
    vec3 pal;
    if (depth < 1.0) pal = mix(vec3(0.95, 0.25, 0.18), vec3(1.0, 0.55, 0.15), depth);
    else if (depth < 2.5) pal = mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.9, 0.3), (depth - 1.0) / 1.5);
    else if (depth < 5.0) pal = mix(vec3(1.0, 0.9, 0.3), vec3(0.35, 0.82, 0.45), (depth - 2.5) / 2.5);
    else if (depth < 9.0) pal = mix(vec3(0.35, 0.82, 0.45), vec3(0.2, 0.6, 0.9), (depth - 5.0) / 4.0);
    else pal = mix(vec3(0.2, 0.6, 0.9), vec3(0.12, 0.25, 0.65), clamp((depth - 9.0) / 5.0, 0.0, 1.0));
    c = pal * (0.55 + 0.55 * max(dot(N, uSun), 0.0));
  }
  // Depth contours every 1 m (5 m bold), only under water.
  if (uContours > 0.5 && depth > 0.05 && !built) {
    float w = fwidth(depth);
    float f = abs(fract(depth + 0.5) - 0.5) / max(w, 1e-4);
    float line = 1.0 - smoothstep(0.5, 1.5, f);
    float f5 = abs(fract(depth / 5.0 + 0.5) - 0.5) * 5.0 / max(w, 1e-4);
    float line5 = 1.0 - smoothstep(0.8, 2.2, f5);
    c = mix(c, vec3(0.05, 0.25, 0.35), max(line * 0.35, line5 * 0.7));
  }
  // Break-zone map: where crests have started to break.
  vec2 uv = vec2(vP.x / uDomain.x, vP.z / uDomain.y);
  if (uBreakOn > 0.5 && !built && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    vec4 b = texture(uBreak, uv);
    float a = clamp(b.r * 1.4, 0.0, 0.85);
    vec3 bc = mix(vec3(1.0, 0.85, 0.2), vec3(1.0, 0.2, 0.35), b.g);
    c = mix(c, bc, a);
  }
  float fog = 1.0 - exp(-length(vP - uCam) * 0.0009);
  c = mix(c, skyCol(normalize(vP - uCam)), fog * 0.6);
  o = vec4(tonemap(c), 1.0);
}`;

const WATER_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aAttr;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out vec3 vA;
void main() { vP = aPos; vN = aNrm; vA = aAttr; gl_Position = uVP * vec4(aPos, 1.0); }`;

const WATER_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
uniform sampler2D uBreak;
uniform float uBreakOn;
uniform float uXray;
uniform vec2 uDomain;
uniform vec2 uWind;   // where the wind blows to (unit)
uniform vec2 uChop;   // ripple steepness, whitecaps 0..1
in vec3 vP; in vec3 vN; in vec3 vA; out vec4 o;
void main() {
  if (vP.z > uCut) discard;
  float foam = clamp(vA.x, 0.0, 1.0);
  float lip = clamp(vA.y, 0.0, 1.0);
  float occ = clamp(-vA.y, 0.0, 1.0);
  float col = max(vA.z, 0.0);
  vec3 N = normalize(vN);
  bool inside = !gl_FrontFacing;
  if (inside) N = -N;
  vec3 V = normalize(uCam - vP);
  // Fine ripples (normal perturbation), damped where foam covers the water.
  vec2 q = vP.xz;
  float t = uTime;
  vec2 g = vec2(
    cos(q.x * 1.7 + t * 2.1) * 0.6 + cos(q.x * 0.9 + q.y * 1.3 - t * 1.6) * 0.5 + cos(q.x * 3.1 - q.y * 2.3 + t * 3.0) * 0.25,
    cos(q.y * 1.9 - t * 1.8) * 0.5 + cos(q.x * 0.9 + q.y * 1.3 - t * 1.6) * 0.6 + cos(q.x * 2.7 + q.y * 3.3 + t * 2.6) * 0.25);
  N = normalize(N + vec3(-g.x, 0.0, -g.y) * uChop.x * (1.0 - foam));
  if (uChop.x > 0.061) {
    // Wind ripples: crests across the wind, broken up so that they do not line up.
    float al = dot(q, uWind); float ac = dot(q, vec2(-uWind.y, uWind.x));
    float w1 = cos(al * 3.1 - t * 4.2 + 2.0 * noise(vec2(ac * 0.5, al * 0.2)) * 3.0);
    float w2 = cos(al * 5.7 - t * 5.9 + 3.0 * noise(vec2(ac * 0.9, al * 0.4)) * 3.0);
    N = normalize(N - vec3(uWind.x, 0.0, uWind.y) * (w1 + 0.7 * w2) * (uChop.x - 0.06) * (1.0 - foam));
  }
  if (uChop.y > 0.0) {
    // Whitecaps drift with the wind.
    vec2 d1 = q - uWind * t * 1.4;
    float cap = noise(d1 * vec2(0.33, 0.33)) * 0.6 + noise(d1 * 1.1 + 5.0) * 0.4;
    foam = max(foam, uChop.y * smoothstep(0.70, 0.82, cap) * 0.75);
  }
  // Streaks running up steep faces (water drawn up the wave).
  float steep = 1.0 - abs(N.y);
  if (steep > 0.05) {
    float sn = noise(vec2(vP.y * 1.2 - t * 0.8, vP.z * 2.2)) - 0.5;
    float sn2 = noise(vec2(vP.y * 3.0 - t * 1.7, vP.z * 6.0)) - 0.5;
    N = normalize(N + vec3(0.0, 0.0, (sn + sn2 * 0.5) * 0.35 * steep * (1.0 - foam)));
  }
  float nv = max(dot(N, V), 0.0);
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  vec3 R = reflect(-V, N);
  if (R.y < 0.0) R.y = -R.y * 0.3;
  vec3 refl = skyCol(R) * 0.85;
  // Water body: deep blue in deep water, turquoise in the shallows.
  vec3 deep = vec3(0.01, 0.09, 0.18);
  vec3 shallow = vec3(0.02, 0.40, 0.45);
  vec3 body = mix(shallow, deep, 1.0 - exp(-col * 0.16));
  body *= 0.55 + 0.45 * max(dot(N, uSun), 0.0);
  // Light through the wave: lip + upper face glow when looking toward the sun.
  float back = pow(max(dot(-V, uSun), 0.0), 2.0) * 0.8 + 0.25;
  float thin = clamp(lip + smoothstep(0.6, 3.5, vP.y) * 0.4, 0.0, 1.0);
  vec3 sss = vec3(0.10, 0.85, 0.62) * thin * back * (inside ? 0.6 : 1.0);
  vec3 c = body + sss * 0.75;
  // Shadow inside the tube; darker trough at the base of the face.
  c *= 1.0 - 0.55 * occ;
  c *= 0.8 + 0.2 * smoothstep(-0.2, 1.2, vP.y);
  c = mix(c, refl, F);
  float spec = pow(max(dot(R, uSun), 0.0), 700.0) * 9.0 * (1.0 - foam);
  c += vec3(1.0, 0.92, 0.8) * spec;
  // Foam: broken-up white with bubbly holes, lit diffusely.
  float fn = fbm(q * 0.55 + vec2(-t * 0.25, 0.0)) * 0.65 + fbm(q * 2.3 + vec2(t * 0.6, t * 0.2)) * 0.35;
  float fm = smoothstep(1.0 - foam * 1.05, 1.15 - foam * 0.85, fn + foam * 0.35);
  fm = max(fm, smoothstep(0.85, 1.0, foam) * 0.9);
  vec3 fN = normalize(N + vec3(fbm(q * 1.7 + t * 0.4) - 0.5, 0.0, fbm(q * 1.7 + 4.0 - t * 0.3) - 0.5) * 1.4);
  float fl = 0.55 + 0.5 * max(dot(fN, uSun), 0.0);
  fl *= 0.8 + 0.25 * fbm(q * 4.0 + t);
  vec3 foamCol = vec3(0.93, 0.97, 1.0) * fl;
  c = mix(c, foamCol, fm);
  // Opacity: see the bottom through flat shallow water, wave faces opaque.
  float a = 0.18 + 0.82 * (1.0 - exp(-col * 0.13));
  a = clamp(a + smoothstep(0.15, 1.0, vP.y) * 0.9 + fm + F * 0.5 + lip, 0.0, 1.0);
  if (inside) a = 1.0;
  if (uXray > 0.5) {
    // See-through water: keep only foam, the lip and a hint of the wave body.
    a = clamp(0.06 + fm * 0.7 + lip * 0.25 + smoothstep(0.3, 2.5, vP.y) * 0.3, 0.0, 1.0);
  }
  float fog = 1.0 - exp(-length(vP - uCam) * 0.0009);
  c = mix(c, skyCol(normalize(vP - uCam)), fog * 0.6);
  vec3 outc = tonemap(c);
  if (uBreakOn > 0.5) {
    vec2 uv = vec2(vP.x / uDomain.x, vP.z / uDomain.y);
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      vec4 b = texture(uBreak, uv);
      vec3 bc = mix(vec3(1.0, 0.85, 0.2), vec3(1.0, 0.2, 0.35), b.g);
      outc = mix(outc, bc, clamp(b.r * 1.2, 0.0, 0.7) * (1.0 - fm * 0.5));
      a = max(a, clamp(b.r * 1.2, 0.0, 0.7));
    }
  }
  o = vec4(outc * a, a);
}`;

const CAP_VS = /* glsl */ `#version 300 es
in vec2 aXY; uniform mat4 uVP; uniform float uZ; out vec2 vXY;
void main() { vXY = aXY; gl_Position = uVP * vec4(aXY.x, aXY.y, uZ, 1.0); }`;

const CAP_FS = /* glsl */ `#version 300 es
precision highp float;
${COMMON}
uniform vec4 uColor; uniform float uMode;
in vec2 vXY; out vec4 o;
void main() {
  vec3 c;
  if (uMode < 0.5) {
    // Water cross-section: light from the surface, darker with depth.
    float d = max(-vXY.y, 0.0);
    c = mix(vec3(0.08, 0.55, 0.62), vec3(0.01, 0.12, 0.25), 1.0 - exp(-d * 0.25));
    c += vec3(0.05, 0.25, 0.2) * smoothstep(0.0, 3.0, vXY.y);
  } else {
    float n = fbm(vXY * 1.5);
    c = mix(vec3(0.62, 0.50, 0.33), vec3(0.75, 0.63, 0.44), n) * (0.75 + 0.25 * smoothstep(-12.0, 0.0, vXY.y));
  }
  o = vec4(tonemap(c * uColor.rgb), 1.0);
}`;

const OVL_VS = /* glsl */ `#version 300 es
in vec3 aPos; in vec4 aCol; uniform mat4 uVP; out vec4 vCol;
void main() { vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;

const OVL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec4 vCol; out vec4 o;
void main() { o = vec4(vCol.rgb * vCol.a, vCol.a); }`;

const SPRAY_VS = /* glsl */ `#version 300 es
in vec4 aP; uniform mat4 uVP; uniform float uScale; out float vA;
void main() {
  vec4 p = uVP * vec4(aP.xyz, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(uScale * 0.35 / p.w, 1.5, 40.0);
  vA = aP.w;
}`;

const SPRAY_FS = /* glsl */ `#version 300 es
precision highp float;
uniform float uCut; in float vA; out vec4 o;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d) * 4.0;
  if (r > 1.0) discard;
  float a = (1.0 - r) * vA * 0.75;
  o = vec4(vec3(0.95, 0.98, 1.0) * a, a);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

// ---------------------------------------------------------------- spray

export class Spray {
  static readonly MAX = 6000;
  readonly p = new Float32Array(Spray.MAX * 4); // x y z alpha (render)
  readonly v = new Float32Array(Spray.MAX * 3);
  readonly life = new Float32Array(Spray.MAX);
  readonly maxLife = new Float32Array(Spray.MAX);
  /** Air speed the drops are dragged toward (m/s). */
  wind = { x: 0, z: 0 };
  count = 0;
  private cursor = 0;
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, n: number): void {
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % Spray.MAX;
      if (this.count < Spray.MAX) this.count++;
      this.p[4 * i] = x;
      this.p[4 * i + 1] = y;
      this.p[4 * i + 2] = z;
      this.p[4 * i + 3] = 1;
      this.v[3 * i] = vx;
      this.v[3 * i + 1] = vy;
      this.v[3 * i + 2] = vz;
      const L = 0.8 + Math.random() * 1.2;
      this.life[i] = L;
      this.maxLife[i] = L;
    }
  }
  step(dt: number): void {
    const drag = Math.exp(-dt * 1.2);
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        this.p[4 * i + 3] = 0;
        continue;
      }
      this.life[i] -= dt;
      this.v[3 * i] = this.wind.x + (this.v[3 * i] - this.wind.x) * drag;
      this.v[3 * i + 2] = this.wind.z + (this.v[3 * i + 2] - this.wind.z) * drag;
      this.v[3 * i + 1] = this.v[3 * i + 1] * drag - 9.81 * dt * 0.7;
      this.p[4 * i] += this.v[3 * i] * dt;
      this.p[4 * i + 1] += this.v[3 * i + 1] * dt;
      this.p[4 * i + 2] += this.v[3 * i + 2] * dt;
      if (this.p[4 * i + 1] < -0.2) this.life[i] = 0;
      this.p[4 * i + 3] = Math.max(0, this.life[i] / this.maxLife[i]);
    }
  }
}

// ---------------------------------------------------------------- renderer

export interface CameraState {
  eye: number[];
  target: number[];
  fov: number; // degrees
}

export class StudioRenderer {
  readonly gl: WebGL2RenderingContext;
  private skyProg: WebGLProgram;
  private bedProg: WebGLProgram;
  private waterProg: WebGLProgram;
  private capProg: WebGLProgram;
  private sprayProg: WebGLProgram;
  private ovlProg: WebGLProgram;
  private ovlVao: WebGLVertexArrayObject;
  private ovlVbo: WebGLBuffer;
  private ovlCount = 0;
  depthColor = false;
  xray = false;
  /** Vertical exaggeration of the picture (heights only; the camera is in picture space). */
  yScale = 1;
  private lastInvVP: Mat4 | null = null;
  private skyVao: WebGLVertexArrayObject;
  private bedVao: WebGLVertexArrayObject | null = null;
  private bedVbo: WebGLBuffer | null = null;
  private bedIbo: WebGLBuffer | null = null;
  private bedCount = 0;
  private waterVao: WebGLVertexArrayObject;
  private waterVbo: WebGLBuffer;
  private waterCount = 0;
  private oceanVao: WebGLVertexArrayObject;
  private oceanCount = 0;
  private oceanVbo: WebGLBuffer | null = null;
  breakOnWater = false;
  showBreak = true;
  private capVao: WebGLVertexArrayObject;
  private capVbo: WebGLBuffer;
  private sprayVao: WebGLVertexArrayObject;
  private sprayVbo: WebGLBuffer;
  private breakTex: WebGLTexture;
  readonly breakMap = new Float32Array(260 * 128 * 2); // r = intensity, g = hollow
  private breakBytes = new Uint8Array(260 * 128 * 4);
  breakDirty = true;
  readonly sun = normalize3([-0.55, 0.5, 0.25]);
  contours = true;
  /** Wind on the water (m/s, blowing to); null = the plain ripples. */
  wind: { x: number; z: number } | null = null;
  private bathy: Bathymetry | null = null;

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, stencil: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 not available');
    this.gl = gl;
    this.skyProg = compile(gl, SKY_VS, SKY_FS);
    this.bedProg = compile(gl, BED_VS, BED_FS);
    this.waterProg = compile(gl, WATER_VS, WATER_FS);
    this.capProg = compile(gl, CAP_VS, CAP_FS);
    this.sprayProg = compile(gl, SPRAY_VS, SPRAY_FS);
    this.ovlProg = compile(gl, OVL_VS, OVL_FS);
    this.ovlVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.ovlVao);
    this.ovlVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ovlVbo);
    {
      const ap = gl.getAttribLocation(this.ovlProg, 'aPos');
      const ac = gl.getAttribLocation(this.ovlProg, 'aCol');
      gl.enableVertexAttribArray(ap);
      gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(ac);
      gl.vertexAttribPointer(ac, 4, gl.FLOAT, false, 28, 12);
    }
    gl.bindVertexArray(null);

    // Sky: one big triangle.
    this.skyVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.skyVao);
    const sb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const la = gl.getAttribLocation(this.skyProg, 'aPos');
    gl.enableVertexAttribArray(la);
    gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0);

    // Water mesh: dynamic positions, static indices.
    this.waterVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.waterVao);
    this.waterVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waterVbo);
    gl.bufferData(gl.ARRAY_BUFFER, NS * NU * STRIDE * 4, gl.DYNAMIC_DRAW);
    this.bindWaterAttribs();
    const idx = new Uint32Array((NS - 1) * (NU - 1) * 6);
    let k = 0;
    for (let j = 0; j < NS - 1; j++)
      for (let i = 0; i < NU - 1; i++) {
        const a = j * NU + i;
        const b = a + 1;
        const c = a + NU;
        const d = c + 1;
        idx[k++] = a; idx[k++] = c; idx[k++] = b;
        idx[k++] = b; idx[k++] = c; idx[k++] = d;
      }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.waterCount = idx.length;

    // Outer ocean: flat skirt around the simulated domain.
    this.oceanVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.oceanVao);
    const ob = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ob);
    this.oceanVbo = ob!;
    gl.bufferData(gl.ARRAY_BUFFER, STRIDE * 4, gl.STATIC_DRAW);
    this.bindWaterAttribs();
    this.oceanCount = 0;

    // Cut cap (stencil fan, dynamic).
    this.capVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.capVao);
    this.capVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.capVbo);
    gl.bufferData(gl.ARRAY_BUFFER, (NU + 8) * 3 * 2 * 4 * 2, gl.DYNAMIC_DRAW);
    const ca = gl.getAttribLocation(this.capProg, 'aXY');
    gl.enableVertexAttribArray(ca);
    gl.vertexAttribPointer(ca, 2, gl.FLOAT, false, 0, 0);

    // Spray.
    this.sprayVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.sprayVao);
    this.sprayVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprayVbo);
    gl.bufferData(gl.ARRAY_BUFFER, Spray.MAX * 16, gl.DYNAMIC_DRAW);
    const pa = gl.getAttribLocation(this.sprayProg, 'aP');
    gl.enableVertexAttribArray(pa);
    gl.vertexAttribPointer(pa, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.breakTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.breakTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private bindWaterAttribs(): void {
    const gl = this.gl;
    const p = this.waterProg;
    const f = 4;
    const ap = gl.getAttribLocation(p, 'aPos');
    const an = gl.getAttribLocation(p, 'aNrm');
    const aa = gl.getAttribLocation(p, 'aAttr');
    gl.enableVertexAttribArray(ap);
    gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, STRIDE * f, 0);
    gl.enableVertexAttribArray(an);
    gl.vertexAttribPointer(an, 3, gl.FLOAT, false, STRIDE * f, 3 * f);
    gl.enableVertexAttribArray(aa);
    gl.vertexAttribPointer(aa, 3, gl.FLOAT, false, STRIDE * f, 6 * f);
  }

  /** Build the static seabed mesh (extends past the domain so no edge shows). */
  setBathymetry(b: Bathymetry, keepMap = false): void {
    const gl = this.gl;
    this.bathy = b;
    const x0 = -220;
    const x1 = LX + 400;
    const z0 = -400;
    const z1 = LZ + 400;
    const nx = 300;
    const nz = 240;
    // Denser in the domain: warp parameters so ~70% of samples land inside it.
    const warp = (t: number, a: number, b: number, lo: number, hi: number) => {
      // piecewise linear: [0,0.15]->[a,lo], [0.15,0.85]->[lo,hi], [0.85,1]->[hi,b]
      if (t < 0.15) return a + (lo - a) * (t / 0.15);
      if (t > 0.85) return hi + (b - hi) * ((t - 0.85) / 0.15);
      return lo + (hi - lo) * ((t - 0.15) / 0.7);
    };
    const pos = new Float32Array(nx * nz * 7);
    const bedAt = (x: number, z: number) => b.bed(Math.max(0, x), Math.min(LZ, Math.max(0, z)));
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = warp(i / (nx - 1), x0, x1, -10, LX + 5);
        const z = warp(j / (nz - 1), z0, z1, -5, LZ + 5);
        const o = (j * nx + i) * 7;
        pos[o] = x;
        pos[o + 1] = bedAt(x, z);
        pos[o + 2] = z;
        pos[o + 6] = b.rock(Math.max(0, x), Math.min(LZ, Math.max(0, z)));
      }
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const o = (j * nx + i) * 7;
        const [w, e] = [i > 0 ? o - 7 : o, i < nx - 1 ? o + 7 : o];
        const [s, t] = [j > 0 ? o - 7 * nx : o, j < nz - 1 ? o + 7 * nx : o];
        const gx = (pos[e + 1] - pos[w + 1]) / (pos[e] - pos[w]);
        const gz = (pos[t + 1] - pos[s + 1]) / (pos[t + 2] - pos[s + 2]);
        const l = 1 / Math.sqrt(1 + gx * gx + gz * gz);
        pos[o + 3] = -gx * l;
        pos[o + 4] = l;
        pos[o + 5] = -gz * l;
      }
    const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
    let k = 0;
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        idx[k++] = a; idx[k++] = a + nx; idx[k++] = a + 1;
        idx[k++] = a + 1; idx[k++] = a + nx; idx[k++] = a + nx + 1;
      }
    this.buildSkirt(bedAt);
    const extra = structureMesh(b); // box triangles, same vertex layout
    const allPos = new Float32Array(pos.length + extra.length);
    allPos.set(pos);
    allPos.set(extra, pos.length);
    const allIdx = new Uint32Array(idx.length + extra.length / 7);
    allIdx.set(idx);
    for (let q = 0; q < extra.length / 7; q++) allIdx[idx.length + q] = nx * nz + q;
    if (!this.bedVao) this.bedVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.bedVao);
    const vb = (this.bedVbo ??= gl.createBuffer());
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, allPos, gl.STATIC_DRAW);
    const p = this.bedProg;
    const ap = gl.getAttribLocation(p, 'aPos');
    const an = gl.getAttribLocation(p, 'aNrm');
    const ar = gl.getAttribLocation(p, 'aRock');
    gl.enableVertexAttribArray(ap);
    gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(an);
    gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(ar);
    gl.vertexAttribPointer(ar, 1, gl.FLOAT, false, 28, 24);
    const ib = (this.bedIbo ??= gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, allIdx, gl.STATIC_DRAW);
    this.bedCount = allIdx.length;
    gl.bindVertexArray(null);
    if (keepMap) return;
    this.breakMap.fill(0);
    this.breakDirty = true;
  }

  /** Flat ocean around the simulated strip, with the real column depth. */
  private buildSkirt(bedAt: (x: number, z: number) => number): void {
    const gl = this.gl;
    const q: number[] = [];
    const x0 = -9.5;
    const zA = sliceZ(0);
    const zB = sliceZ(NS - 1);
    const vert = (x: number, z: number) => q.push(x, -0.01, z, 0, 1, 0, 0, 0, Math.max(0, -0.01 - bedAt(x, z)));
    const grid = (ax: number, bx: number, az: number, bz: number, nx: number, nz: number) => {
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const xa = ax + ((bx - ax) * i) / nx;
          const xb = ax + ((bx - ax) * (i + 1)) / nx;
          const za = az + ((bz - az) * j) / nz;
          const zb = az + ((bz - az) * (j + 1)) / nz;
          vert(xa, za); vert(xa, zb); vert(xb, za);
          vert(xb, za); vert(xa, zb); vert(xb, zb);
        }
    };
    const big = 2500;
    grid(-big, x0, -big, LZ + big, 4, 8); // offshore
    grid(x0, LX + 40, -260, zA, 70, 14); // left side (fine near the domain)
    grid(x0, LX + 40, zB, LZ + 260, 70, 14); // right side
    grid(x0, LX + 40, -big, -260, 4, 2);
    grid(x0, LX + 40, LZ + 260, LZ + big, 4, 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.oceanVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(q), gl.STATIC_DRAW);
    this.oceanCount = q.length / STRIDE;
  }

  /** Splat break onsets (x, z, hollow triples) into the break-zone map. */
  addOnsets(on: number[]): void {
    const W = 260;
    const Hh = 128;
    for (let k = 0; k < on.length; k += 3) {
      const cx = (on[k] / LX) * W;
      const cz = (on[k + 1] / LZ) * Hh;
      const hol = on[k + 2];
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          const ix = Math.round(cx + dx);
          const iz = Math.round(cz + dz);
          if (ix < 0 || ix >= W || iz < 0 || iz >= Hh) continue;
          const w = Math.exp(-(dx * dx) / 2 - dz * dz);
          const o = (iz * W + ix) * 2;
          this.breakMap[o] = Math.min(1, this.breakMap[o] + 0.22 * w);
          this.breakMap[o + 1] = this.breakMap[o + 1] * 0.9 + hol * 0.1;
        }
    }
    if (on.length) this.breakDirty = true;
  }

  private uploadBreak(): void {
    const gl = this.gl;
    const n = 260 * 128;
    for (let i = 0; i < n; i++) {
      this.breakBytes[4 * i] = Math.round(this.breakMap[2 * i] * 255);
      this.breakBytes[4 * i + 1] = Math.round(this.breakMap[2 * i + 1] * 255);
      this.breakBytes[4 * i + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.breakTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 260, 128, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.breakBytes);
    this.breakDirty = false;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(this.canvas.clientWidth * dpr);
    const h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private setCommon(prog: WebGLProgram, cam: CameraState, vp: Mat4, time: number, cut: number): void {
    const gl = this.gl;
    gl.useProgram(prog);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    gl.uniformMatrix4fv(u('uVP'), false, vp);
    gl.uniform3fv(u('uSun'), this.sun);
    gl.uniform3fv(u('uCam'), cam.eye);
    gl.uniform1f(u('uTime'), time);
    gl.uniform1f(u('uCut'), cut);
  }

  render(
    cam: CameraState,
    water: Float32Array,
    spray: Spray,
    time: number,
    cut: { on: boolean; slice: number; poly: number[] }
  ): void {
    const gl = this.gl;
    this.resize();
    const W = this.canvas.width;
    const H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    const proj = perspective((cam.fov * Math.PI) / 180, W / H, 0.3, 4000);
    const view = lookAt(cam.eye, cam.target, [0, 1, 0]);
    if (this.yScale !== 1) for (let i = 4; i < 8; i++) view[i] *= this.yScale;
    const vp = mul(proj, view);
    this.lastInvVP = invert(vp);
    const cutZ = cut.on ? sliceZ(cut.slice) : 1e9;

    gl.clearColor(0.6, 0.8, 0.95, 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    // Sky.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.setCommon(this.skyProg, cam, vp, time, cutZ);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.skyProg, 'uInvVP'), false, invert(vp));
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);

    // Seabed.
    if (this.bedVao) {
      if (this.breakDirty) this.uploadBreak();
      this.setCommon(this.bedProg, cam, vp, time, cutZ);
      gl.uniform1f(gl.getUniformLocation(this.bedProg, 'uContours'), this.contours ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(this.bedProg, 'uBreakOn'), this.showBreak ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(this.bedProg, 'uDepthColor'), this.depthColor ? 1 : 0);
      gl.uniform2f(gl.getUniformLocation(this.bedProg, 'uDomain'), LX, LZ);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.breakTex);
      gl.uniform1i(gl.getUniformLocation(this.bedProg, 'uBreak'), 0);
      gl.bindVertexArray(this.bedVao);
      gl.drawElements(gl.TRIANGLES, this.bedCount, gl.UNSIGNED_INT, 0);
    }

    // Cut-plane caps (drawn before the water so the surface sits on top).
    if (cut.on && this.bathy) this.drawCaps(cam, vp, time, cut.slice, cut.poly);

    // Water.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.setCommon(this.waterProg, cam, vp, time, cutZ);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uBreakOn'), this.breakOnWater ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.waterProg, 'uXray'), this.xray || this.depthColor ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(this.waterProg, 'uDomain'), LX, LZ);
    const ws = this.wind ? Math.hypot(this.wind.x, this.wind.z) : 0;
    const [wx, wz] = ws > 0.1 ? [this.wind!.x / ws, this.wind!.z / ws] : [1, 0];
    // Off the land the wind has no room to raise waves here.
    const raw = ws * (wx < 0 ? 1 + 0.6 * wx : 1);
    gl.uniform2f(gl.getUniformLocation(this.waterProg, 'uWind'), wx, wz);
    gl.uniform2f(gl.getUniformLocation(this.waterProg, 'uChop'), this.wind ? Math.min(0.22, 0.02 + 0.016 * raw) : 0.06, Math.min(1, Math.max(0, (raw - 6.5) / 6)));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.breakTex);
    gl.uniform1i(gl.getUniformLocation(this.waterProg, 'uBreak'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waterVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, water);
    gl.bindVertexArray(this.waterVao);
    gl.drawElements(gl.TRIANGLES, this.waterCount, gl.UNSIGNED_INT, 0);
    if (!cut.on) {
      gl.bindVertexArray(this.oceanVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.oceanCount);
    }

    // Spray.
    if (spray.count) {
      gl.depthMask(false);
      gl.useProgram(this.sprayProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.sprayProg, 'uVP'), false, vp);
      gl.uniform1f(gl.getUniformLocation(this.sprayProg, 'uScale'), H * 0.5);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sprayVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, spray.p.subarray(0, spray.count * 4));
      gl.bindVertexArray(this.sprayVao);
      gl.drawArrays(gl.POINTS, 0, spray.count);
      gl.depthMask(true);
    }
    // Overlay (current arrows, section marker): always on top.
    if (this.ovlCount) {
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.ovlProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.ovlProg, 'uVP'), false, vp);
      gl.bindVertexArray(this.ovlVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.ovlCount);
      gl.enable(gl.DEPTH_TEST);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  /** Overlay triangles: interleaved x,y,z,r,g,b,a (7 floats per vertex). */
  setOverlay(data: Float32Array, vertexCount: number): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ovlVbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, vertexCount * 7), gl.DYNAMIC_DRAW);
    this.ovlCount = vertexCount;
  }

  /** Where a screen point hits the still-water plane y = 0 (x, z), or null. */
  pickGround(clientX: number, clientY: number): [number, number] | null {
    const inv = this.lastInvVP;
    if (!inv) return null;
    const r = this.canvas.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((clientY - r.top) / r.height) * 2;
    const un = (z: number) => {
      const v = [nx, ny, z, 1];
      const o = [0, 0, 0, 0];
      for (let rr = 0; rr < 4; rr++) for (let c = 0; c < 4; c++) o[rr] += inv[c * 4 + rr] * v[c];
      return [o[0] / o[3], o[1] / o[3], o[2] / o[3]];
    };
    const a = un(-1);
    const b = un(1);
    const dy = b[1] - a[1];
    if (Math.abs(dy) < 1e-9) return null;
    const t = -a[1] / dy;
    if (t < 0 || t > 1) return null;
    return [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t];
  }

  private drawCaps(cam: CameraState, vp: Mat4, time: number, slice: number, poly: number[]): void {
    const gl = this.gl;
    const b = this.bathy!;
    const z = sliceZ(slice);
    const BOT = -16;
    // Water polygon: surface polyline, then down to BOT and back -> fan from
    // a pivot with stencil INVERT gives an even-odd fill (barrel air stays out).
    const pts: number[] = [];
    for (let i = 0; i < poly.length; i += 2) pts.push(poly[i], Math.max(poly[i + 1], BOT + 0.01));
    const xl = pts[pts.length - 2];
    const xf = pts[0];
    pts.push(xl, BOT, xf, BOT);
    const n = pts.length / 2;
    const tri: number[] = [];
    const px = xf;
    const py = BOT - 1;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      tri.push(px, py, pts[2 * i], pts[2 * i + 1], pts[2 * k], pts[2 * k + 1]);
    }
    // Sand polygon: bed profile down to BOT (a heightfield, triangle strip).
    const sand: number[] = [];
    const sx0 = -10;
    const sx1 = LX + 10;
    const steps = 360;
    let prevX = sx0;
    let prevY = b.bed(0, z);
    for (let s = 1; s <= steps; s++) {
      const x = sx0 + ((sx1 - sx0) * s) / steps;
      const y = b.bed(Math.max(0, x), z);
      sand.push(prevX, prevY, prevX, BOT, x, y, x, y, prevX, BOT, x, BOT);
      prevX = x;
      prevY = y;
    }
    const all = new Float32Array(tri.length + sand.length + 12);
    all.set(tri, 0);
    all.set(sand, tri.length);
    // Full-rect quad for the stencil-resolve pass.
    const q = [sx0, BOT, sx1, BOT, sx0, 12, sx0, 12, sx1, BOT, sx1, 12];
    all.set(q, tri.length + sand.length);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.capVbo);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(this.capVao);
    this.setCommon(this.capProg, cam, vp, time, 1e9);
    gl.uniform1f(gl.getUniformLocation(this.capProg, 'uZ'), z);
    gl.uniform4f(gl.getUniformLocation(this.capProg, 'uColor'), 1, 1, 1, 1);
    gl.enable(gl.STENCIL_TEST);
    // 1) sand cross-section, tagging its pixels with stencil bit 0x80.
    gl.stencilMask(0x80);
    gl.stencilFunc(gl.ALWAYS, 0x80, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.uniform1f(gl.getUniformLocation(this.capProg, 'uMode'), 1);
    gl.drawArrays(gl.TRIANGLES, tri.length / 2, sand.length / 2);
    // 2) even-odd fill of the water polygon into bit 0x01 (no colour).
    gl.colorMask(false, false, false, false);
    gl.depthMask(false);
    gl.stencilMask(0x01);
    gl.stencilFunc(gl.ALWAYS, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
    gl.drawArrays(gl.TRIANGLES, 0, tri.length / 2);
    // 3) water colour where inside the polygon and not sand.
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.stencilFunc(gl.EQUAL, 0x01, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.uniform1f(gl.getUniformLocation(this.capProg, 'uMode'), 0);
    gl.drawArrays(gl.TRIANGLES, (tri.length + sand.length) / 2, 6);
    gl.stencilMask(0xff);
    gl.disable(gl.STENCIL_TEST);
  }
}

/** Timber beams, and the blocks or stones a jetty is built of, as lit boxes. */
function structureMesh(b: Bathymetry): number[] {
  const out: number[] = [];
  // Box with half-sizes h, yawed then tilted about its centre.
  const box = (c: number[], h: number[], mat: number, yaw = 0, tilt = 0) => {
    const [cy, sy, ct, sn] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tilt), Math.sin(tilt)];
    solid(c, h, mat, (p) => {
      const x = p[0] * ct - p[1] * sn;
      const y = p[0] * sn + p[1] * ct;
      return [x * cy - p[2] * sy, y, x * sy + p[2] * cy];
    });
  };
  const solid = (c: number[], h: number[], mat: number, rot: (p: number[]) => number[]) => {
    for (let a = 0; a < 3; a++)
      for (const s of [-1, 1]) {
        const n = [0, 0, 0];
        n[a] = s;
        const rn = rot(n);
        const u = (a + 1) % 3;
        const v = (a + 2) % 3;
        for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
          const l = [0, 0, 0];
          l[a] = s * h[a];
          l[u] = p * h[u];
          l[v] = q * h[v];
          const r = rot(l);
          out.push(c[0] + r[0], c[1] + r[1], c[2] + r[2], rn[0], rn[1], rn[2], mat);
        }
      }
  };
  for (const { c, h, axes } of b.beams) solid(c, h, 2, (p) => [0, 1, 2].map((a) => axes[0][a] * p[0] + axes[1][a] * p[1] + axes[2][a] * p[2]));
  const st = b.structure;
  if (st?.kind !== 'jetty') return out;
  if (st.footprint < 8) {
    // Smooth wall: cast blocks end to end around a core that closes the joints.
    const mid = (st.tipX + st.endX) / 2;
    const top = b.bed(mid, st.z) + 0.4;
    const half = st.footprint + 0.25;
    const h = (top + 7.8) / 2;
    for (let x = st.tipX - 1; x < st.endX + 6; x += 6) box([x + 2.9, top - h, st.z], [2.95, h, half], 3);
    box([mid + 2.5, top - h - 0.1, st.z], [(st.endX - st.tipX) / 2 + 3.3, h, half - 0.1], 3);
    box([mid + 2, top + 0.15, st.z], [(st.endX - st.tipX) / 2 + 3, 0.18, half * 0.75], 3);
    return out;
  }
  let seed = 11;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let x = st.tipX - 9; x < st.endX + 4; x += 1.7)
    for (let e = -10; e <= 10; e += 1.8) {
      const px = x + (rnd() - 0.5) * 1.2;
      const pz = st.z + e + (rnd() - 0.5) * 1.2;
      const s = 0.65 + 0.55 * rnd();
      const yaw = rnd() * 3.14;
      const tilt = (rnd() - 0.5) * 1.2;
      if (b.rock(px, pz) < 0.5) continue;
      box([px, b.bed(px, pz), pz], [s, s * 0.75, s * 0.9], 3, yaw, tilt);
    }
  return out;
}

function normalize3(v: number[]): number[] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function invert(m: Mat4): Mat4 {
  const inv = new Float32Array(16);
  const a = m;
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  let det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  det = det ? 1 / det : 0;
  for (let i = 0; i < 16; i++) inv[i] *= det;
  return inv;
}
