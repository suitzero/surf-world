/**
 * Particle Tank bathymetry — solid bed profile b(x) for the 2D wave flume.
 *
 * Coordinates: x = shoreward (m, 0 at the offshore wall), y = up (m,
 * 0 = still-water level). The bed is a height function y = b(x); offshore
 * b = -depthM, and the beach rises above y = 0 at the shoreward end.
 *
 * The bed is DEFINED by a sampled table (0.05 m spacing, linear interp).
 * The solver's boundary projection and the no-particle-below-bed invariant
 * test both read this same table, so "the bed" means exactly one thing.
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

/** Analytic bed profile before tabulation. */
function bedAnalytic(preset: TankPreset, depthM: number, x: number): number {
  const d = depthM;
  if (preset === 'beach') {
    // Flat offshore, then a concave equilibrium-style profile
    // (gentle at the toe, steeper near the shoreline) up to +2.2 m.
    if (x < 32) return -d;
    const t = (x - 32) / (TANK_LENGTH_M - 32);
    return -d + (d + 2.2) * Math.pow(t, 1.45);
  }
  if (preset === 'sandbar') {
    // Gentle base slope, a Gaussian bar whose crest sits at y = -1.15 m,
    // a trough behind it, then the beach rise.
    let base: number;
    if (x < 30) base = -d;
    else if (x < 64) base = lerp(-d, -d * 0.52, smoothstep(30, 64, x));
    else base = lerp(-d * 0.52, 2.2, Math.pow((x - 64) / (TANK_LENGTH_M - 64), 1.3));
    const baseAtBar = lerp(-d, -d * 0.52, smoothstep(30, 64, 47));
    const barH = -1.15 - baseAtBar;
    const g = Math.exp(-Math.pow((x - 47) / 5.5, 2));
    return base + barH * g;
  }
  // reef: deep flat, a ramp up to a shallow reef flat (y = -1.25 m),
  // a slightly deeper lagoon, then the beach rise.
  if (x < 44) return -d;
  if (x < 49) return lerp(-d, -1.25, smoothstep(44, 49, x));
  if (x < 62) return -1.25;
  if (x < 69) return lerp(-1.25, -1.95, smoothstep(62, 69, x));
  return lerp(-1.95, 2.2, Math.pow((x - 69) / (TANK_LENGTH_M - 69), 1.3));
}

export class BedTable {
  readonly preset: TankPreset;
  readonly depthM: number;
  /** Sampled bed elevations (spacing TABLE_DX_M) — exposed for the
   *  solver's inlined boundary projection. Treat as read-only. */
  readonly ys: Float32Array;
  readonly slopes: Float32Array;
  readonly n: number;

  constructor(preset: TankPreset, depthM: number) {
    this.preset = preset;
    this.depthM = depthM;
    this.n = Math.floor(TANK_LENGTH_M / TABLE_DX_M) + 2;
    this.ys = new Float32Array(this.n);
    this.slopes = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.ys[i] = bedAnalytic(preset, depthM, i * TABLE_DX_M);
    }
    for (let i = 0; i < this.n; i++) {
      const a = this.ys[Math.max(0, i - 1)];
      const b = this.ys[Math.min(this.n - 1, i + 1)];
      this.slopes[i] = (b - a) / (2 * TABLE_DX_M);
    }
  }

  /** Bed elevation b(x), clamped to the tank. */
  bedY(x: number): number {
    const f = Math.min(this.n - 1.001, Math.max(0, x * (1 / TABLE_DX_M)));
    const i = Math.floor(f);
    const t = f - i;
    return this.ys[i] * (1 - t) + this.ys[i + 1] * t;
  }

  /** db/dx at x (from the same table). */
  bedSlope(x: number): number {
    const f = Math.min(this.n - 1.001, Math.max(0, x * (1 / TABLE_DX_M)));
    const i = Math.floor(f);
    const t = f - i;
    return this.slopes[i] * (1 - t) + this.slopes[i + 1] * t;
  }

  /** Shoreward-most x where the bed crosses still-water level (y = 0). */
  shorelineX(): number {
    for (let i = 0; i < this.n; i++) {
      if (this.ys[i] >= 0) return i * TABLE_DX_M;
    }
    return TANK_LENGTH_M;
  }
}
