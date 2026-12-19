/**
 * Wave Lab v1 — shared types and grid constants.
 *
 * Wave Lab is a SEPARATE 2.5D wave simulator (design:
 * WAVE-LAB-DESIGN-2026-12-18.md). It does not touch the game sim in
 * src/sim/world.ts / ocean.ts; it only reuses pure helpers (dispersion
 * solver, PRNG) from there.
 *
 * Coordinates: x = alongshore (m), z = cross-shore (m, increasing toward
 * the shore), y = up (particle altitude only). State: eta(x,z,t) surface
 * elevation, (u,v) surface velocity in the (x,z) plane, b(x,z) seabed
 * (stored as still-water depth d = -b > 0), depth h = eta - b = d + eta.
 */

export const WL_NX = 128;
export const WL_NZ = 96;
export const WL_CELL_M = 2;
export const WL_LX_M = WL_NX * WL_CELL_M; // 256 m
export const WL_LZ_M = WL_NZ * WL_CELL_M; // 192 m
/** Fixed simulation timestep (s). One step per 1/30 s of sim time. */
export const WL_DT = 1 / 30;

/**
 * Grid resolution for one lab variant. The physical domain is always
 * WL_LX_M x WL_LZ_M; variants differ in cell size (variant A: 128x96 @
 * 2 m, variant B: 64x48 @ 4 m) and possibly timestep.
 */
export interface GridSpec {
  nx: number;
  nz: number;
  cellM: number;
}

export const GRID_A: GridSpec = { nx: WL_NX, nz: WL_NZ, cellM: WL_CELL_M };
export const GRID_B: GridSpec = { nx: 64, nz: 48, cellM: 4 };

export type WaveLabPreset = 'flat' | 'beach' | 'sandbar' | 'reef' | 'point';

export const WL_PRESETS: readonly WaveLabPreset[] = [
  'flat',
  'beach',
  'sandbar',
  'reef',
  'point',
];

/** One swell of the generator W = sum of W_i. */
export interface SwellSpec {
  /** Significant height H (m, crest-to-trough). */
  heightM: number;
  /** Period T (s). */
  periodS: number;
  /** Direction the swell travels, degrees from straight-onshore (+z). */
  directionDeg: number;
  /** Phase offset (degrees). */
  phaseDeg: number;
  /** Directional spread (degrees); 0 = a single component. */
  spreadDeg: number;
}

export interface WaveLabParams {
  preset: WaveLabPreset;
  /** Offshore still-water depth D (m) — the "depth" slider. */
  depthM: number;
  swells: SwellSpec[];
  seed: number;
  /**
   * v1.1 escape hatch: force the pure linear (sinusoidal) field,
   * disabling the Stokes-style nonlinear shaping. Used by the shape
   * A/B measurements and tests; the lab itself always runs shaped.
   */
  linearOnly?: boolean;
}

/** Breaker classification (Battjes / Iribarren bands). */
export const BreakerType = {
  NONE: 0,
  SPILLING: 1,
  PLUNGING: 2,
  /** Collapsing and surging share one class in v1 (stub — see sim.ts). */
  COLLAPSING_SURGING: 3,
} as const;
export type BreakerType = (typeof BreakerType)[keyof typeof BreakerType];

export const BREAKER_TYPE_NAMES: Record<number, string> = {
  0: 'none',
  1: 'spilling',
  2: 'plunging',
  3: 'collapsing/surging',
};

/** McCowan depth-limited breaking ratio H_b <= gamma * h. */
export const WL_GAMMA = 0.78;
