/**
 * Wave Lab variant bench abstraction (AI-SURROGATE-DESIGN-2026-12-18.md:
 * the lab is an experiment bench where variants are compared visually
 * with error and cost numbers).
 *
 * A variant is anything that can advance a wave state by a chunk of sim
 * time and expose an eta field on demand:
 * - Variant A: "Physics (baseline)" — full grid 128x96 @ 2 m, dt 1/30.
 * - Variant B: "Physics (coarse)" — same physics, grid 64x48 @ 4 m.
 * - Variant C (future): a learned surrogate implementing this same
 *   interface (predict eta from state) slots into the bench without
 *   restructuring the page: it only needs advance() + eta sampling.
 */
import { WaveLabSim } from './sim.ts';
import { GRID_A, GRID_B, WL_DT } from './types.ts';
import type { WaveLabParams } from './types.ts';

export interface LabVariant {
  readonly id: string;
  readonly label: string;
  readonly kind: 'physics' | 'surrogate';
  readonly sim: WaveLabSim;
  /** EMA of wall-clock ms per sim step. */
  msPerStep: number;
  /** Advance the variant by the given amount of sim time. */
  advance(simSeconds: number): void;
}

export class PhysicsVariant implements LabVariant {
  readonly kind = 'physics' as const;
  readonly sim: WaveLabSim;
  msPerStep = 0;

  constructor(
    readonly id: string,
    readonly label: string,
    params: WaveLabParams,
    grid: typeof GRID_A | typeof GRID_B,
    dt: number = WL_DT
  ) {
    this.sim = new WaveLabSim(params, grid, dt);
  }

  advance(simSeconds: number): void {
    const n = Math.max(1, Math.round(simSeconds / this.sim.dt));
    const t0 = performance.now();
    for (let s = 0; s < n; s++) this.sim.step();
    const per = (performance.now() - t0) / n;
    this.msPerStep = this.msPerStep === 0 ? per : this.msPerStep * 0.9 + per * 0.1;
  }
}

export function buildVariants(params: WaveLabParams): LabVariant[] {
  return [
    new PhysicsVariant('A', 'Physics (baseline)', params, GRID_A),
    new PhysicsVariant('B', 'Physics (coarse grid)', params, GRID_B),
  ];
}

/**
 * eta error of `other` against reference `ref`, sampled at ref's cell
 * centres (other is bilinearly interpolated onto them).
 */
export function etaError(
  ref: WaveLabSim,
  other: WaveLabSim
): { rmse: number; maxAbs: number } {
  const { nx, nz, cellM } = ref.grid;
  let sumSq = 0;
  let maxAbs = 0;
  let count = 0;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const x = ix * cellM + cellM / 2;
      const z = iz * cellM + cellM / 2;
      const diff = ref.eta[iz * nx + ix] - other.sampleGrid(other.eta, x, z);
      sumSq += diff * diff;
      const a = Math.abs(diff);
      if (a > maxAbs) maxAbs = a;
      count++;
    }
  }
  return { rmse: Math.sqrt(sumSq / count), maxAbs };
}
