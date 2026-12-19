/**
 * Particle Tank bed field b(x,z) — ONE 2D bed for the single unified
 * particle state (v2 refactor per Hagyoon: one simulation state, views
 * are projections of it; no per-view or per-slice worlds).
 *
 * Coordinates: x = shoreward (m), z = alongshore (m), y = up (m,
 * 0 = still-water level). The field is sampled on a grid: x every
 * TABLE_DX_M, z at the K slab rows z_k. Each particle lives in a z-slab
 * (interaction is slab-local, a documented approximation inside the one
 * solver) and collides with its row of this field. Beach/sandbar beds
 * are erodible: morphodynamics rewrites `ys` in place (Exner update in
 * sim.ts); reef is rock and never moves.
 *
 * The solver's boundary projection and the no-particle-below-bed
 * invariant test both read this same field, so "the bed" means exactly
 * one thing — including while it moves.
 */

export type TankPreset = 'beach' | 'sandbar' | 'reef';

export const TANK_LENGTH_M = 85;
export const TANK_Y_MIN_M = -5.2;
export const TANK_Y_MAX_M = 3.6;
export const PADDLE_X0_M = 2.0;

export const TABLE_DX_M = 0.05;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Analytic initial bed b(x,z). Alongshore variation is what makes an
 * oblique swell peel: the sandbar crest sits at different x / depth at
 * different z, so breaking starts at one end and runs alongshore.
 */
function bedAnalytic(preset: TankPreset, depthM: number, x: number, z: number): number {
  const d = depthM;
  if (preset === 'beach') {
    const toe = 32 + 2.0 * Math.sin((2 * Math.PI * z) / 48);
    if (x < toe) return -d;
    const t = (x - toe) / (TANK_LENGTH_M - toe);
    return -d + (d + 2.2) * Math.pow(t, 1.45);
  }
  if (preset === 'sandbar') {
    const barX = 47 + 5.0 * Math.sin((2 * Math.PI * z) / 48);
    const crestY = -1.15 + 0.25 * Math.cos((2 * Math.PI * z) / 48);
    let base: number;
    if (x < 30) base = -d;
    else if (x < 64) base = lerp(-d, -d * 0.52, smoothstep(30, 64, x));
    else base = lerp(-d * 0.52, 2.2, Math.pow((x - 64) / (TANK_LENGTH_M - 64), 1.3));
    const baseAtBar = lerp(-d, -d * 0.52, smoothstep(30, 64, barX));
    const barH = crestY - baseAtBar;
    const g = Math.exp(-Math.pow((x - barX) / 5.5, 2));
    return base + barH * g;
  }
  // reef: deep flat, ramp to a shallow reef flat, lagoon, beach rise.
  const reefY = -1.25 + 0.15 * Math.sin((2 * Math.PI * z) / 48);
  if (x < 44) return -d;
  if (x < 49) return lerp(-d, reefY, smoothstep(44, 49, x));
  if (x < 62) return reefY;
  if (x < 69) return lerp(reefY, reefY - 0.7, smoothstep(62, 69, x));
  return lerp(reefY - 0.7, 2.2, Math.pow((x - 69) / (TANK_LENGTH_M - 69), 1.3));
}

export class BedField {
  readonly preset: TankPreset;
  readonly depthM: number;
  /** Number of z rows (slabs). */
  readonly rows: number;
  /** z coordinate of each row (m), centered on 0. */
  readonly rowZ: Float32Array;
  /** x samples per row. */
  readonly n: number;
  /** Bed elevations, row-major [row * n + i]. Morphodynamics rewrites
   *  these in place (erodible presets), then recomputeSlopes(). */
  readonly ys: Float32Array;
  readonly slopes: Float32Array;

  constructor(preset: TankPreset, depthM: number, rows: number, rowSpacingM: number) {
    this.preset = preset;
    this.depthM = depthM;
    this.rows = rows;
    this.rowZ = new Float32Array(rows);
    for (let k = 0; k < rows; k++) this.rowZ[k] = (k - (rows - 1) / 2) * rowSpacingM;
    this.n = Math.floor(TANK_LENGTH_M / TABLE_DX_M) + 2;
    this.ys = new Float32Array(rows * this.n);
    this.slopes = new Float32Array(rows * this.n);
    for (let k = 0; k < rows; k++) {
      for (let i = 0; i < this.n; i++) {
        this.ys[k * this.n + i] = bedAnalytic(preset, depthM, i * TABLE_DX_M, this.rowZ[k]);
      }
    }
    this.recomputeSlopes();
  }

  recomputeSlopes(): void {
    const { n, ys, slopes } = this;
    for (let k = 0; k < this.rows; k++) {
      const o = k * n;
      for (let i = 0; i < n; i++) {
        const a = ys[o + Math.max(0, i - 1)];
        const b = ys[o + Math.min(n - 1, i + 1)];
        slopes[o + i] = (b - a) / (2 * TABLE_DX_M);
      }
    }
  }

  /** Bed elevation b(x) on a given row, clamped to the tank. */
  bedY(x: number, row: number): number {
    const f = Math.min(this.n - 1.001, Math.max(0, x * (1 / TABLE_DX_M)));
    const i = Math.floor(f);
    const t = f - i;
    const o = row * this.n + i;
    return this.ys[o] * (1 - t) + this.ys[o + 1] * t;
  }

  bedSlope(x: number, row: number): number {
    const f = Math.min(this.n - 1.001, Math.max(0, x * (1 / TABLE_DX_M)));
    const i = Math.floor(f);
    const t = f - i;
    const o = row * this.n + i;
    return this.slopes[o] * (1 - t) + this.slopes[o + 1] * t;
  }

  /** Integral of bed elevation over x and z-rows (sediment volume
   *  proxy; relative drift is the conservation check). */
  volume(): number {
    let s = 0;
    for (let i = 0; i < this.ys.length; i++) s += this.ys[i];
    return s * TABLE_DX_M;
  }

  /** Highest bed point in [x0,x1] on a row (bar crest position/height). */
  crestIn(x0: number, x1: number, row: number): { x: number; y: number } {
    let bx = x0;
    let by = -Infinity;
    const i0 = Math.max(0, Math.floor(x0 / TABLE_DX_M));
    const i1 = Math.min(this.n - 1, Math.ceil(x1 / TABLE_DX_M));
    const o = row * this.n;
    for (let i = i0; i <= i1; i++) {
      if (this.ys[o + i] > by) {
        by = this.ys[o + i];
        bx = i * TABLE_DX_M;
      }
    }
    return { x: bx, y: by };
  }
}
