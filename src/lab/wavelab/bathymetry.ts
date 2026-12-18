/**
 * Wave Lab bathymetry presets. Returns still-water depth d(x,z) in metres
 * (positive = water) on the given grid. z increases toward the shore
 * (z = WL_LZ_M is the beach face), x is alongshore.
 *
 * - flat:    constant depth D (control case).
 * - beach:   gradual linear slope D -> ~0.3 m. Gentle tan(beta) ~ D/LZ,
 *            Iribarren xi << 0.5 -> spilling breakers.
 * - sandbar: beach slope with a Gaussian bar offshore (depth dips over
 *            the bar, trough behind it, then the shore slope).
 * - reef:    flat offshore at D, then a step (smoothed over ~10 m) up to
 *            a shallow platform (~0.3*D), then the shore. Steep step
 *            slope -> plunging breakers at the step edge.
 * - point:   reef whose step line runs diagonally alongshore, so the
 *            break peels sideways (point-break geometry).
 */
import { GRID_A, WL_LX_M, WL_LZ_M } from './types.ts';
import type { GridSpec, WaveLabPreset } from './types.ts';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Smoothstep 0..1 between a and b. */
function smooth(a: number, b: number, v: number): number {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Depth of the plain gradual-beach profile at cross-shore position z. */
function beachProfile(z: number, D: number): number {
  const f = z / WL_LZ_M;
  return Math.max(0.25, D * (1 - 0.94 * f));
}

export function buildDepth(
  preset: WaveLabPreset,
  D: number,
  grid: GridSpec = GRID_A
): Float32Array {
  const { nx, nz, cellM } = grid;
  const depth = new Float32Array(nx * nz);
  const zStepReef = 0.45 * WL_LZ_M;
  const platform = Math.max(0.9, 0.3 * D);
  for (let iz = 0; iz < nz; iz++) {
    const z = iz * cellM + cellM / 2;
    for (let ix = 0; ix < nx; ix++) {
      const x = ix * cellM + cellM / 2;
      let d: number;
      switch (preset) {
        case 'flat':
          d = D;
          break;
        case 'beach':
          d = beachProfile(z, D);
          break;
        case 'sandbar': {
          d = beachProfile(z, D);
          const zBar = 0.52 * WL_LZ_M;
          const barH = 0.5 * beachProfile(zBar, D);
          const g = Math.exp(-(((z - zBar) / 9) ** 2));
          // Gentle alongshore undulation so sections are not identical.
          const along = 1 + 0.12 * Math.sin((x / WL_LX_M) * Math.PI * 2);
          d -= barH * g * along;
          d = Math.max(0.3, d);
          break;
        }
        case 'reef': {
          const s = smooth(zStepReef - 5, zStepReef + 5, z);
          d = D + (platform - D) * s;
          // Final run-up to the shore face.
          const shore = smooth(0.92 * WL_LZ_M, WL_LZ_M, z);
          d = d + (0.25 - d) * shore;
          break;
        }
        case 'point': {
          // Diagonal step: the reef edge sweeps alongshore with x.
          const zEdge = WL_LZ_M * (0.28 + 0.38 * (x / WL_LX_M));
          const s = smooth(zEdge - 5, zEdge + 5, z);
          d = D + (platform - D) * s;
          const shore = smooth(0.93 * WL_LZ_M, WL_LZ_M, z);
          d = d + (0.25 - d) * shore;
          break;
        }
      }
      depth[iz * nx + ix] = d;
    }
  }
  return depth;
}

/**
 * Seabed slope magnitude |grad d| per cell (central differences), used for
 * the Iribarren number. tan(beta) for a wave climbing the slope is the
 * slope component along its travel direction; v1 uses the full gradient
 * magnitude as the documented approximation.
 */
export function buildSlopeBeta(depth: Float32Array, grid: GridSpec = GRID_A): Float32Array {
  const { nx, nz, cellM } = grid;
  const out = new Float32Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const xl = depth[iz * nx + Math.max(0, ix - 1)];
      const xr = depth[iz * nx + Math.min(nx - 1, ix + 1)];
      const zl = depth[Math.max(0, iz - 1) * nx + ix];
      const zr = depth[Math.min(nz - 1, iz + 1) * nx + ix];
      const gx = (xr - xl) / (2 * cellM);
      const gz = (zr - zl) / (2 * cellM);
      out[iz * nx + ix] = Math.hypot(gx, gz);
    }
  }
  return out;
}
