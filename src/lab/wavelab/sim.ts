/**
 * Wave Lab v1 simulation core.
 *
 * State (per design WAVE-LAB-DESIGN-2026-12-18.md):
 * - Grid: eta(x,z,t), surface velocity (u,v) from the swell components'
 *   orbital motion, foam density F(x,z,t), per-cell breaking state and
 *   breaker type.
 * - Hybrid particles: water particles (lip / spray / drift) and foam
 *   particles. Airborne particles are ballistic; in-water particles are
 *   advected by bilinear interpolation of the grid velocity:
 *   x(t+dt) = x(t) + u(x(t),t) * dt.
 *
 * Breaking: a cell breaks when it sits near a crest (eta > 0.65 * A_env
 * after dissipation scaling — eta here is the v1.1 SHAPED surface, so
 * the steepened face and boosted crest are what the gate sees) AND (local height/depth ratio H_loc/d >=
 * gamma = 0.78 — the McCowan depth limit H_b <= gamma*h, computed from
 * the UNCAPPED envelope — OR the crest orbital speed reaches the phase
 * speed, u_crest/c >= 1). Breaking cells dissipate: their amplitude
 * state bleeds toward 0.45 while breaking and recovers slowly, so the
 * break onset sees the full face and the surf zone behind it is a
 * dissipated bore. Breaker type from the Iribarren number
 * xi = tan(beta) / sqrt(H/L0): xi < 0.5 spilling, 0.5..3.3 plunging,
 * above that collapsing/surging (one shared class in v1 — a stub, the
 * two are not yet distinguished).
 *
 * Plunging: during the first 0.6 s of a plunging cell's break episode,
 * lip particles are ejected from the crest with the surface velocity
 * plus a forward throw (0.3 * c). They fly ballistic arcs and land ahead
 * of the face; the barrel void is whatever air gap their trajectories
 * leave over the face — it is never drawn or scripted.
 *
 * Foam density: semi-Lagrangian advection by (u,v), diffusion-lite
 * (neighbor mix), exponential decay (tau = 6 s), source at breaking
 * cells, plus deposits from foam particles and lip landings.
 *
 * Determinism: fixed dt, seeded Mulberry32 (src/sim/prng.ts); no
 * Math.random / Date anywhere in the step path.
 */
import { GRAVITY } from '../../sim/ocean.ts';
import { nextRandom, normalizeSeed } from '../../sim/prng.ts';
import { buildWaveField } from './field.ts';
import type { WaveField } from './field.ts';
import { BreakerType, GRID_A, WL_DT, WL_GAMMA } from './types.ts';
import type { GridSpec, WaveLabParams } from './types.ts';

export const ParticleKind = {
  LIP: 0,
  SPRAY: 1,
  DRIFT: 2,
} as const;

const WATER_CAP = 8192;
const FOAM_CAP = 4096;
const FOAM_TAU_S = 6;
/** Lip ejection window at the start of a plunging break episode (s). */
const LIP_WINDOW_S = 0.6;
/** Lip particles spawned per plunging cell per second during the window. */
const LIP_RATE = 14;
/** Foam particles spawned per breaking cell per second. */
const FOAM_RATE = 2.5;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class WaveLabSim {
  readonly params: WaveLabParams;
  readonly grid: GridSpec;
  readonly dt: number;
  readonly field: WaveField;
  time = 0;
  stepCount = 0;
  rngState: number;

  readonly eta: Float32Array;
  readonly etaDot: Float32Array;
  readonly u: Float32Array;
  readonly v: Float32Array;
  readonly gradX: Float32Array;
  readonly gradZ: Float32Array;
  readonly slope: Float32Array;
  readonly curv: Float32Array;
  readonly foam: Float32Array;
  readonly breaking: Uint8Array;
  readonly breakType: Uint8Array;
  readonly breakAge: Float32Array;
  /** Per-cell dissipation state in [0.45, 1]: 1 = unbroken amplitude. */
  readonly diss: Float32Array;

  // Water particles (pooled, swap-remove; order is deterministic).
  waterCount = 0;
  readonly wpx = new Float32Array(WATER_CAP);
  readonly wpy = new Float32Array(WATER_CAP);
  readonly wpz = new Float32Array(WATER_CAP);
  readonly wvx = new Float32Array(WATER_CAP);
  readonly wvy = new Float32Array(WATER_CAP);
  readonly wvz = new Float32Array(WATER_CAP);
  readonly wlife = new Float32Array(WATER_CAP);
  readonly wkind = new Uint8Array(WATER_CAP);

  // Foam particles.
  foamCount = 0;
  readonly fpx = new Float32Array(FOAM_CAP);
  readonly fpz = new Float32Array(FOAM_CAP);
  readonly flife = new Float32Array(FOAM_CAP);

  private readonly foamNext: Float32Array;

  constructor(params: WaveLabParams, grid: GridSpec = GRID_A, dt: number = WL_DT) {
    this.params = params;
    this.grid = grid;
    this.dt = dt;
    this.field = buildWaveField(params, grid);
    this.rngState = normalizeSeed(params.seed);
    const n = grid.nx * grid.nz;
    this.eta = new Float32Array(n);
    this.etaDot = new Float32Array(n);
    this.u = new Float32Array(n);
    this.v = new Float32Array(n);
    this.gradX = new Float32Array(n);
    this.gradZ = new Float32Array(n);
    this.slope = new Float32Array(n);
    this.curv = new Float32Array(n);
    this.foam = new Float32Array(n);
    this.foamNext = new Float32Array(n);
    this.breaking = new Uint8Array(n);
    this.breakType = new Uint8Array(n);
    this.breakAge = new Float32Array(n);
    this.diss = new Float32Array(n).fill(1);
    this.evaluateField();
  }

  private rand(): number {
    const [val, next] = nextRandom(this.rngState);
    this.rngState = next;
    return val;
  }

  /** Bilinear sample of a grid array at world (x, z). */
  sampleGrid(arr: Float32Array, x: number, z: number): number {
    const { nx, nz, cellM } = this.grid;
    const fx = clamp(x / cellM - 0.5, 0, nx - 1.001);
    const fz = clamp(z / cellM - 0.5, 0, nz - 1.001);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const tx = fx - x0;
    const tz = fz - z0;
    const x1 = Math.min(nx - 1, x0 + 1);
    const z1 = Math.min(nz - 1, z0 + 1);
    const a = arr[z0 * nx + x0];
    const b = arr[z0 * nx + x1];
    const c = arr[z1 * nx + x0];
    const d = arr[z1 * nx + x1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }

  etaAt(x: number, z: number): number {
    return this.sampleGrid(this.eta, x, z);
  }

  /** eta, u, v from the swell components at the current time. */
  private evaluateField(): void {
    const { nx, nz } = this.grid;
    const { depth, components } = this.field;
    const t = this.time;
    this.eta.fill(0);
    this.etaDot.fill(0);
    this.u.fill(0);
    this.v.fill(0);
    // Amplitude is scaled by the per-cell dissipation state: a cell that
    // is breaking bleeds amplitude down toward 0.45 (broken bore), and
    // recovers slowly. The break ONSET therefore sees the full incoming
    // face; the surf zone behind it is dissipated. Breaking DETECTION
    // uses the uncapped envelope (see updateBreaking).
    for (const comp of components) {
      const { omega, phase0, tau, amp, k, dirX, dirZ, harm2, leanMu } = comp;
      for (let i = 0; i < nx * nz; i++) {
        const d1 = this.diss[i];
        const A = amp[i] * d1;
        if (A <= 0) continue;
        const ph = omega * (t - tau[i]) + phase0;
        const cos1 = Math.cos(ph);
        // Surface orbital velocity factor: omega * coth(k d), coth
        // clamped for shallow water (applied below, in phase with eta).
        const kd = k[i] * Math.max(depth[i], 0.05);
        let coth = 1 / Math.tanh(Math.min(kd, 20));
        if (coth > 4) coth = 4;
        // v1.1 nonlinear shape: B ~ A^2, so it scales with diss^2 and
        // flattens as the wave dissipates. eta, etaDot, the orbital
        // velocity, and therefore the slope / curvature / breaking /
        // lip ejection all read this SAME shaped surface; nothing
        // downstream sees the old sine. When B = mu = 0 (linearOnly)
        // the arithmetic below is exactly the v1 linear field.
        const B = harm2[i] * d1 * d1;
        const mu = leanMu[i];
        if (B <= 0 && mu <= 0) {
          this.eta[i] += A * cos1;
          this.etaDot[i] -= A * omega * Math.sin(ph);
          const uo = A * omega * coth * cos1;
          this.u[i] += dirX[i] * uo;
          this.v[i] += dirZ[i] * uo;
          continue;
        }
        const sin1 = Math.sin(ph);
        // Forward-lean phase warp: theta_w = theta - mu (1 - cos
        // theta). d(theta_w)/d(theta) = 1 - mu sin(theta): > 1 on the
        // front (shoreward, theta < 0) face -> compressed/steeper,
        // < 1 on the back face -> stretched/gentler. Extrema of the
        // profile sit at theta_w = 0 / pi, so crest = A + B and
        // trough = -(A - B) exactly.
        const phW = ph - mu * (1 - cos1);
        const cosW = Math.cos(phW);
        const sinW = Math.sin(phW);
        const cos2W = 2 * cosW * cosW - 1;
        const sin2W = 2 * sinW * cosW;
        this.eta[i] += A * cosW + B * cos2W;
        this.etaDot[i] += -(A * sinW + 2 * B * sin2W) * omega * (1 - mu * sin1);
        const kd2 = 2 * k[i] * Math.max(depth[i], 0.05);
        let coth2 = 1 / Math.tanh(Math.min(kd2, 20));
        if (coth2 > 4) coth2 = 4;
        const uo = A * omega * coth * cosW + B * 2 * omega * coth2 * cos2W;
        this.u[i] += dirX[i] * uo;
        this.v[i] += dirZ[i] * uo;
      }
    }
    // Gradients / slope / curvature from the SAME eta the renderer draws.
    const { cellM } = this.grid;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        const gx =
          (this.eta[iz * nx + Math.min(nx - 1, ix + 1)] -
            this.eta[iz * nx + Math.max(0, ix - 1)]) /
          (2 * cellM);
        const gz =
          (this.eta[Math.min(nz - 1, iz + 1) * nx + ix] -
            this.eta[Math.max(0, iz - 1) * nx + ix]) /
          (2 * cellM);
        this.gradX[i] = gx;
        this.gradZ[i] = gz;
        this.slope[i] = Math.hypot(gx, gz);
      }
    }
    // Curvature along the dominant propagation direction.
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        const dx = Math.round(this.field.domDirX[i]);
        const dz = Math.round(this.field.domDirZ[i]);
        if (dx === 0 && dz === 0) {
          this.curv[i] = 0;
          continue;
        }
        const sAt = (cx: number, cz: number): number => {
          const j =
            clamp(cz, 0, nz - 1) * nx + clamp(cx, 0, nx - 1);
          return this.gradX[j] * this.field.domDirX[i] + this.gradZ[j] * this.field.domDirZ[i];
        };
        this.curv[i] = (sAt(ix + dx, iz + dz) - sAt(ix - dx, iz - dz)) / (2 * cellM);
      }
    }
  }

  private updateBreaking(): void {
    const { nx, nz } = this.grid;
    const { depth, ampEnv, domC, domL0, slopeBeta } = this.field;
    const dt = this.dt;
    for (let i = 0; i < nx * nz; i++) {
      const d = depth[i];
      const A = ampEnv[i];
      if (d <= 0.3 || A <= 0.01) {
        this.breaking[i] = 0;
        this.breakAge[i] = 0;
        if (this.foam[i] < 0.05) this.breakType[i] = BreakerType.NONE;
        continue;
      }
      const Hloc = 2 * A;
      const ratio = Hloc / Math.max(d, 0.2);
      const crest = this.eta[i] > 0.65 * A * this.diss[i];
      const uMag = Math.hypot(this.u[i], this.v[i]);
      const speedRatio = uMag / Math.max(domC[i], 0.5);
      const isB = crest && (ratio >= WL_GAMMA || speedRatio >= 1.0);
      if (isB) {
        if (this.breaking[i] === 0) this.breakAge[i] = 0;
        this.breaking[i] = 1;
        this.breakAge[i] += dt;
        const xi = slopeBeta[i] / Math.sqrt(Hloc / Math.max(domL0[i], 1));
        this.breakType[i] =
          xi < 0.5
            ? BreakerType.SPILLING
            : xi < 3.3
              ? BreakerType.PLUNGING
              : BreakerType.COLLAPSING_SURGING;
      } else {
        this.breaking[i] = 0;
        this.breakAge[i] = 0;
        if (this.foam[i] < 0.05) this.breakType[i] = BreakerType.NONE;
      }
    }
  }

  /** Dissipation state update: breaking cells bleed amplitude fast,
   *  quiet cells recover slowly toward the unbroken envelope. */
  private updateDissipation(): void {
    const dt = this.dt;
    for (let i = 0; i < this.diss.length; i++) {
      if (this.breaking[i] === 1) {
        const d = this.diss[i] - dt * 1.4;
        this.diss[i] = d < 0.45 ? 0.45 : d;
      } else {
        const d = this.diss[i] + dt * 0.12;
        this.diss[i] = d > 1 ? 1 : d;
      }
    }
  }

  private updateFoamField(): void {
    const { nx, nz, cellM } = this.grid;
    const dt = this.dt;
    const decay = Math.exp(-dt / FOAM_TAU_S);
    const next = this.foamNext;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        const x = ix * cellM + cellM / 2;
        const z = iz * cellM + cellM / 2;
        // Semi-Lagrangian advection: trace back along the surface flow.
        let f = this.sampleGrid(this.foam, x - this.u[i] * dt, z - this.v[i] * dt);
        // Diffusion-lite: bleed toward the 4-neighbour mean.
        const avg =
          (this.foam[iz * nx + Math.max(0, ix - 1)] +
            this.foam[iz * nx + Math.min(nx - 1, ix + 1)] +
            this.foam[Math.max(0, iz - 1) * nx + ix] +
            this.foam[Math.min(nz - 1, iz + 1) * nx + ix]) /
          4;
        f = f + (avg - f) * 0.08;
        f *= decay;
        if (this.breaking[i] === 1) f += dt * 2.2;
        next[i] = f < 0 ? 0 : f > 1.5 ? 1.5 : f;
      }
    }
    this.foam.set(next);
  }

  private spawnWater(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number
  ): boolean {
    if (this.waterCount >= WATER_CAP) return false;
    const i = this.waterCount++;
    this.wpx[i] = x;
    this.wpy[i] = y;
    this.wpz[i] = z;
    this.wvx[i] = vx;
    this.wvy[i] = vy;
    this.wvz[i] = vz;
    this.wlife[i] = life;
    this.wkind[i] = kind;
    return true;
  }

  private spawnFoamParticle(x: number, z: number): boolean {
    if (this.foamCount >= FOAM_CAP) return false;
    const i = this.foamCount++;
    this.fpx[i] = x;
    this.fpz[i] = z;
    this.flife[i] = 2.5 + this.rand() * 3;
    return true;
  }

  private spawnFromBreaking(): void {
    const { nx, nz, cellM } = this.grid;
    const { domC, domDirX, domDirZ } = this.field;
    const dt = this.dt;
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        if (this.breaking[i] !== 1) continue;
        const cx = ix * cellM + cellM / 2;
        const cz = iz * cellM + cellM / 2;
        // Foam particles only from fresh break episodes (the foam FIELD
        // carries the long-lived whitewater; particles are the texture),
        // and only while the pool is under its soft budget.
        if (this.breakAge[i] < 1.5 && this.foamCount < 3500 && this.rand() < FOAM_RATE * dt) {
          this.spawnFoamParticle(
            cx + (this.rand() - 0.5) * cellM,
            cz + (this.rand() - 0.5) * cellM
          );
        }
        if (this.breakType[i] === BreakerType.PLUNGING && this.breakAge[i] < LIP_WINDOW_S) {
          if (this.rand() < LIP_RATE * dt) {
            const jx = (this.rand() - 0.5) * cellM;
            const jz = (this.rand() - 0.5) * cellM;
            const throwV = 0.45 * domC[i];
            this.spawnWater(
              ParticleKind.LIP,
              cx + jx,
              this.eta[i] + 0.1,
              cz + jz,
              this.u[i] + domDirX[i] * throwV,
              1.4 + 0.25 * Math.hypot(this.u[i], this.v[i]),
              this.v[i] + domDirZ[i] * throwV,
              2.5
            );
          }
        }
      }
    }
  }

  private removeWater(i: number): void {
    const last = --this.waterCount;
    this.wpx[i] = this.wpx[last];
    this.wpy[i] = this.wpy[last];
    this.wpz[i] = this.wpz[last];
    this.wvx[i] = this.wvx[last];
    this.wvy[i] = this.wvy[last];
    this.wvz[i] = this.wvz[last];
    this.wlife[i] = this.wlife[last];
    this.wkind[i] = this.wkind[last];
  }

  private updateWaterParticles(): void {
    const dt = this.dt;
    const lx = this.grid.nx * this.grid.cellM;
    const lz = this.grid.nz * this.grid.cellM;
    for (let i = this.waterCount - 1; i >= 0; i--) {
      let x = this.wpx[i];
      let y = this.wpy[i];
      let z = this.wpz[i];
      let vx = this.wvx[i];
      let vy = this.wvy[i];
      let vz = this.wvz[i];
      let life = this.wlife[i] - dt;
      const etaHere = this.etaAt(x, z);
      if (y > etaHere + 0.02) {
        // Airborne: ballistic.
        vy -= GRAVITY * dt;
        x += vx * dt;
        y += vy * dt;
        z += vz * dt;
        if (y <= this.etaAt(x, z)) {
          // Landing: lip particles dump foam and burst into spray.
          if (this.wkind[i] === ParticleKind.LIP) {
            const ci =
              clamp(Math.floor(z / this.grid.cellM), 0, this.grid.nz - 1) * this.grid.nx +
              clamp(Math.floor(x / this.grid.cellM), 0, this.grid.nx - 1);
            this.foam[ci] = Math.min(1.5, this.foam[ci] + 0.25);
            for (let s = 0; s < 2; s++) {
              this.spawnWater(
                ParticleKind.SPRAY,
                x,
                this.etaAt(x, z) + 0.05,
                z,
                vx * 0.3 + (this.rand() - 0.5) * 1.2,
                0.8 + this.rand() * 1.2,
                vz * 0.3 + (this.rand() - 0.5) * 1.2,
                0.7
              );
            }
          }
          y = this.etaAt(x, z);
          vy = 0;
          this.wkind[i] = ParticleKind.DRIFT;
          if (life > 0.8) life = 0.8;
        }
      } else {
        // In water: advected by the grid surface velocity.
        const uu = this.sampleGrid(this.u, x, z);
        const vv = this.sampleGrid(this.v, x, z);
        x += uu * dt;
        z += vv * dt;
        y = this.etaAt(x, z);
        vx = uu;
        vz = vv;
        vy = 0;
        if (this.wkind[i] === ParticleKind.SPRAY) life -= dt * 2;
      }
      if (life <= 0 || x < 0 || x >= lx || z < 0 || z >= lz) {
        this.removeWater(i);
        continue;
      }
      this.wpx[i] = x;
      this.wpy[i] = y;
      this.wpz[i] = z;
      this.wvx[i] = vx;
      this.wvy[i] = vy;
      this.wvz[i] = vz;
      this.wlife[i] = life;
    }
  }

  private updateFoamParticles(): void {
    const dt = this.dt;
    const lx = this.grid.nx * this.grid.cellM;
    const lz = this.grid.nz * this.grid.cellM;
    for (let i = this.foamCount - 1; i >= 0; i--) {
      const uu = this.sampleGrid(this.u, this.fpx[i], this.fpz[i]);
      const vv = this.sampleGrid(this.v, this.fpx[i], this.fpz[i]);
      this.fpx[i] += uu * dt;
      this.fpz[i] += vv * dt;
      this.flife[i] -= dt;
      // Deposit into the density field.
      const ci =
        clamp(Math.floor(this.fpz[i] / this.grid.cellM), 0, this.grid.nz - 1) * this.grid.nx +
        clamp(Math.floor(this.fpx[i] / this.grid.cellM), 0, this.grid.nx - 1);
      this.foam[ci] = Math.min(1.5, this.foam[ci] + dt * 0.5);
      if (
        this.flife[i] <= 0 ||
        this.fpx[i] < 0 ||
        this.fpx[i] >= lx ||
        this.fpz[i] < 0 ||
        this.fpz[i] >= lz
      ) {
        const last = --this.foamCount;
        this.fpx[i] = this.fpx[last];
        this.fpz[i] = this.fpz[last];
        this.flife[i] = this.flife[last];
      }
    }
  }

  /** Advance one fixed step. */
  step(): void {
    this.time += this.dt;
    this.stepCount++;
    this.evaluateField();
    this.updateBreaking();
    this.updateDissipation();
    this.spawnFromBreaking();
    this.updateFoamField();
    this.updateWaterParticles();
    this.updateFoamParticles();
  }

  /** Counts of currently breaking cells by type (for readouts/tests). */
  breakerCounts(): { spilling: number; plunging: number; collapsing: number; total: number } {
    let spilling = 0;
    let plunging = 0;
    let collapsing = 0;
    for (let i = 0; i < this.breaking.length; i++) {
      if (this.breaking[i] !== 1) continue;
      if (this.breakType[i] === BreakerType.SPILLING) spilling++;
      else if (this.breakType[i] === BreakerType.PLUNGING) plunging++;
      else if (this.breakType[i] === BreakerType.COLLAPSING_SURGING) collapsing++;
    }
    return { spilling, plunging, collapsing, total: spilling + plunging + collapsing };
  }

  /** FNV-1a hash over the full dynamic state (raw float32 bits). */
  hashState(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v >>> 0), 0x01000193) >>> 0;
    };
    const mixArr = (arr: Float32Array, count: number): void => {
      const bits = new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
      mix(count);
      for (let i = 0; i < count; i++) mix(bits[i]);
    };
    mix(this.stepCount);
    mix(this.rngState);
    mixArr(this.eta, this.eta.length);
    mixArr(this.diss, this.diss.length);
    mixArr(this.foam, this.foam.length);
    mix(this.waterCount);
    mixArr(this.wpx, this.waterCount);
    mixArr(this.wpy, this.waterCount);
    mixArr(this.wpz, this.waterCount);
    mixArr(this.wvx, this.waterCount);
    mixArr(this.wvy, this.waterCount);
    mixArr(this.wvz, this.waterCount);
    mix(this.foamCount);
    mixArr(this.fpx, this.foamCount);
    mixArr(this.fpz, this.foamCount);
    return h >>> 0;
  }
}
