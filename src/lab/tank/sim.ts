/**
 * Particle Tank — ONE unified particle state (v2 refactor per Hagyoon:
 * "do not build front/side as separate things — one simulation state,
 * views are projections of it").
 *
 * State: positions (x, y, z) for every particle in shared typed arrays,
 * one bed field b(x,z), one air-fraction (foam) array, one step()
 * advancing the whole state. Side / Front / Top are pure renderers
 * projecting this state (render.ts) — no per-view state anywhere.
 *
 * Approximation, documented: particle INTERACTION is slab-local —
 * particles are grouped in z-slabs and the PBF neighbor search runs
 * within each slab (full 3D interaction at this count is too slow on
 * CPU). The data model, bed, foam, morphodynamics and rendering all
 * operate on the single unified state; z of a particle is fixed (no
 * lateral exchange between slabs).
 *
 * Physics: position-based fluid (Macklin & Müller 2013). No eta field:
 * water IS the particles. Shoaling, breaking and whitewater emerge or
 * do not happen. HARD INVARIANT: every solver iteration ends with
 * boundary projection against b(x,z), and morphodynamics re-projects
 * after moving the bed, so no particle is ever below the bed.
 *
 * Determinism: fixed dt, seeded init jitter, no Math.random, no Date.
 */
import { BedField, PADDLE_X0_M, TABLE_DX_M, TANK_LENGTH_M, TANK_Y_MAX_M, TANK_Y_MIN_M } from './bathymetry.ts';
import type { TankPreset } from './bathymetry.ts';
import { SeededRng } from '../../sim/prng.ts';

export type { TankPreset };

export interface TankParams {
  preset: TankPreset;
  /** Still-water depth offshore (m). */
  depthM: number;
  /** Target incident wave height (m); paddle stroke is derived from it. */
  heightM: number;
  /** Wave period (s). */
  periodS: number;
  /** Particle spacing dx (m). */
  spacingM: number;
  seed: number;
  /** Fixed timestep (s). Default 1/60. */
  dt?: number;
  /** PBF constraint iterations per substep. Default 3. */
  iterations?: number;
  /** Substeps per step. Default 1. */
  substeps?: number;
  /** Kernel radius = kernelFactor * spacing. Default 2.3. */
  kernelFactor?: number;
  /** Tangential velocity retention per step for bed-contact particles. */
  bedFriction?: number;
  /** XSPH viscosity coefficient. */
  xsphC?: number;
  /** Lambda clamp magnitude (solver stability). */
  lambdaClamp?: number;
  /** Number of z-slabs (interaction groups / bed rows). Default 9. */
  slices?: number;
  /** Alongshore slab spacing (m). Default 6. */
  sliceSpacingM?: number;
  /** Swell direction angle (deg): paddle phase varies with z, so the
   *  crest line is angled and breaking peels alongshore. Default 20. */
  directionDeg?: number;
  /** Morphological acceleration factor for bed evolution (Exner).
   *  0 = fixed bed. Default 150 (visible change within ~1 min). */
  morphoFactor?: number;
}

export const TANK_DEFAULTS: TankParams = {
  preset: 'sandbar',
  depthM: 3.5,
  heightM: 1.6,
  periodS: 7,
  spacingM: 0.3,
  seed: 7,
  slices: 9,
  sliceSpacingM: 6,
  directionDeg: 20,
  morphoFactor: 200,
};

const GRAVITY = 9.81;
const MAX_SPEED = 10;

export class TankSim {
  readonly params: Required<TankParams>;
  readonly bed: BedField;
  readonly count: number;
  readonly h: number; // kernel radius
  readonly restDensity: number;

  // Particle state (structure of arrays).
  px: Float32Array;
  py: Float32Array;
  /** Alongshore coordinate — fixed per particle (slab-local interaction). */
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  /** EMA-smoothed velocity (tau 0.25 s): PBF instantaneous velocity is
   *  noise-dominated; foam generation and sediment flux read this. */
  evx: Float32Array;
  evy: Float32Array;
  /** Slab (bed row) index per particle; constant per index range. */
  readonly slabOf: Uint8Array;
  /** Particle index range [slabStart[k], slabStart[k+1]) per slab. */
  readonly slabStart: Int32Array;
  /** Neighbor count from the latest neighbor search (diagnostics/render). */
  readonly neighborCount: Uint16Array;
  /** Air fraction a_i in [0,1] (v2 aeration state): generated at
   *  impact/splash, decays over seconds, reduces effective gravity so
   *  whitewater stays at the surface and advects shoreward as a patch.
   *  This is an aeration-state model, not resolved bubbles. */
  foam: Float32Array;
  /** rho/rho0 from the latest iteration (diagnostics/render). */
  readonly densityRatio: Float32Array;

  timeS = 0;
  stepCount = 0;
  /** Min over particles of (y - b(x)) after the last step (invariant). */
  lastMinClearanceM = Infinity;
  /** Mean |rho/rho0 - 1| over well-neighbored particles, last step. */
  lastMeanDensityError = 0;
  /** Particles with <= 3 neighbors above the bed (spray/airborne proxy). */
  lastAirborneCount = 0;
  lastMaxSpeed = 0;

  private ox: Float32Array; // positions at substep start
  private oy: Float32Array;
  // Ping-pong scratch for cell sorting.
  private sx: Float32Array;
  private sy: Float32Array;
  private sz: Float32Array;
  private svx: Float32Array;
  private svy: Float32Array;
  private sevx: Float32Array;
  private sevy: Float32Array;
  private sox: Float32Array;
  private soy: Float32Array;
  private sfoam: Float32Array;
  private readonly lambda: Float32Array;
  private readonly dxCorr: Float32Array;
  private readonly dyCorr: Float32Array;
  private readonly dvx: Float32Array; // XSPH scratch
  private readonly dvy: Float32Array;

  // Spatial hash (counting sort).
  private readonly cellSize: number;
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly cellStart: Int32Array;
  private readonly cellEntries: Int32Array;
  private readonly particleCell: Int32Array;
  private readonly hashCursor: Int32Array;
  // Compact neighbor list built once per substep from predicted positions
  // and reused by every kernel pass (lambda / corrections / XSPH).
  private readonly neighborStart: Int32Array;
  private readonly neighborList: Int32Array;
  /** Times the neighbor list overflowed its capacity (should stay 0). */
  neighborOverflow = 0;

  // Kernel constants (2D poly6 / spiky).
  private readonly poly6Coeff: number;
  private readonly spikyGradCoeff: number;
  private readonly wDq: number; // W_poly6(0.2h) for artificial pressure

  // Solver tuning (see report; magnitudes derived in comments there).
  private readonly epsLambda = 2;
  private readonly kArtificialPressure = 0.00001;

  constructor(params: TankParams) {
    this.params = {
      dt: 1 / 60,
      iterations: 2,
      substeps: 2,
      kernelFactor: 2.3,
      bedFriction: 0.92,
      xsphC: 0.02,
      lambdaClamp: 0.004,
      slices: 9,
      sliceSpacingM: 6,
      directionDeg: 20,
      morphoFactor: 200,
      ...params,
    };
    const p = this.params;
    this.bed = new BedField(p.preset, p.depthM, p.slices, p.sliceSpacingM);
    this.h = p.kernelFactor * p.spacingM;
    this.cellSize = this.h;
    this.gridW = Math.ceil(TANK_LENGTH_M / this.cellSize) + 2;
    this.gridH = Math.ceil((TANK_Y_MAX_M - TANK_Y_MIN_M) / this.cellSize) + 2;

    const h = this.h;
    this.poly6Coeff = 4 / (Math.PI * Math.pow(h, 8));
    this.spikyGradCoeff = -30 / (Math.PI * Math.pow(h, 5));
    this.wDq = this.poly6(0.2 * h);
    this.restDensity = this.computeRestDensity();

    // --- Initial particle fill: lattice below still-water level, above
    // the bed b(x,z), slab by slab so index ranges match slabs.
    const dx = p.spacingM;
    const rng = new SeededRng(p.seed);
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    const slabStart = new Int32Array(p.slices + 1);
    for (let k = 0; k < p.slices; k++) {
      slabStart[k] = xs.length;
      const z = this.bed.rowZ[k];
      for (let x = PADDLE_X0_M + dx * 0.6; x < TANK_LENGTH_M - dx * 0.5; x += dx) {
        const bedY = this.bed.bedY(x, k);
        if (bedY > -dx * 0.55) continue; // dry column
        for (let y = bedY + dx * 0.55; y < -dx * 0.2; y += dx) {
          xs.push(x + (rng.next() - 0.5) * dx * 0.04);
          ys.push(y + (rng.next() - 0.5) * dx * 0.04);
          zs.push(z);
        }
      }
    }
    slabStart[p.slices] = xs.length;
    this.slabStart = slabStart;
    this.count = xs.length;
    const n = this.count;
    this.px = new Float32Array(xs);
    this.py = new Float32Array(ys);
    this.pz = new Float32Array(zs);
    this.slabOf = new Uint8Array(n);
    for (let k = 0; k < p.slices; k++) {
      for (let i = slabStart[k]; i < slabStart[k + 1]; i++) this.slabOf[i] = k;
    }
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.evx = new Float32Array(n);
    this.evy = new Float32Array(n);
    this.ox = new Float32Array(n);
    this.oy = new Float32Array(n);
    this.lambda = new Float32Array(n);
    this.dxCorr = new Float32Array(n);
    this.dyCorr = new Float32Array(n);
    this.dvx = new Float32Array(n);
    this.dvy = new Float32Array(n);
    this.neighborCount = new Uint16Array(n);
    this.foam = new Float32Array(n);
    this.densityRatio = new Float32Array(n).fill(1);
    this.cellStart = new Int32Array(this.gridW * this.gridH + 1);
    this.cellEntries = new Int32Array(n);
    this.particleCell = new Int32Array(n);
    this.hashCursor = new Int32Array(this.gridW * this.gridH);
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.sz = new Float32Array(n);
    this.svx = new Float32Array(n);
    this.svy = new Float32Array(n);
    this.sevx = new Float32Array(n);
    this.sevy = new Float32Array(n);
    this.sox = new Float32Array(n);
    this.soy = new Float32Array(n);
    this.sfoam = new Float32Array(n);
    this.neighborStart = new Int32Array(n + 1);
    this.neighborList = new Int32Array(n * 40);

    // Settle: project out of the bed once so step 0 already honors the
    // invariant even where the lattice meets a slope.
    for (let i = 0; i < n; i++) this.projectParticle(i);
    this.initialBedVolume = this.bed.volume();
    this.updateDiagnostics();
  }

  /** Bed volume at t=0 (sediment conservation reference). */
  readonly initialBedVolume: number;

  // ---------------------------------------------------------------- kernels
  private poly6(r: number): number {
    const h = this.h;
    if (r >= h) return 0;
    const d = h * h - r * r;
    return this.poly6Coeff * d * d * d;
  }

  /** Rest density: poly6 sum over a perfect lattice of spacing dx, m = 1. */
  private computeRestDensity(): number {
    const dx = this.params.spacingM;
    const h = this.h;
    let sum = 0;
    const R = Math.ceil(h / dx);
    for (let ix = -R; ix <= R; ix++) {
      for (let iy = -R; iy <= R; iy++) {
        const r = Math.sqrt(ix * ix + iy * iy) * dx;
        sum += this.poly6(r);
      }
    }
    return sum;
  }

  // ---------------------------------------------------------------- paddle
  /**
   * Piston paddle position. Stroke amplitude from shallow-water piston
   * theory: eta_max = U_max * sqrt(d/g), U_max = A*omega, so
   * A = (H/2) / (omega * sqrt(d/g)). Amplitude ramps in over 2 periods.
   * NOTE: no active absorption — waves reflected from the beach
   * re-reflect off the paddle. Documented gap, not hidden.
   */
  paddleX(t: number, z = 0): number {
    const p = this.params;
    const omega = (2 * Math.PI) / p.periodS;
    const amp = Math.min(2.2, (p.heightM / 2) / (omega * Math.sqrt(p.depthM / GRAVITY)));
    const ramp = Math.min(1, t / (2 * p.periodS));
    const rampSmooth = ramp * ramp * (3 - 2 * ramp);
    const cPhase = Math.sqrt(GRAVITY * p.depthM);
    const phase = omega * t - (omega / cPhase) * z * Math.sin((p.directionDeg * Math.PI) / 180);
    return PADDLE_X0_M - amp * rampSmooth * Math.cos(phase);
  }

  /** Live-update wave forcing (UI sliders); geometry params need a reset. */
  setWave(heightM: number, periodS: number, directionDeg?: number): void {
    this.params.heightM = heightM;
    this.params.periodS = periodS;
    if (directionDeg !== undefined) this.params.directionDeg = directionDeg;
  }

  setMorphoFactor(f: number): void {
    this.params.morphoFactor = f;
  }

  // ------------------------------------------------------------------ step
  step(): void {
    const p = this.params;
    const subDt = p.dt / p.substeps;
    for (let s = 0; s < p.substeps; s++) {
      this.substep(subDt, this.timeS + s * subDt);
    }
    this.timeS += p.dt;
    this.stepCount++;
    this.updateFoam(p.dt);
    if (p.morphoFactor > 0 && p.preset !== 'reef' && this.stepCount % 6 === 0) {
      this.morphoStep(p.dt * 6);
      // Re-project against the moved bed so the invariant holds at
      // every observable instant, not just inside the solver.
      for (let i = 0; i < this.count; i++) this.projectParticle(i);
    }
    this.updateDiagnostics();
  }

  private substep(dt: number, tStart: number): void {
    const n = this.count;
    // 1) Predict: gravity + advect.
    {
      const { px, py, vx, vy, ox, oy } = this;
      for (let i = 0; i < n; i++) {
        // Aerated particles are buoyant: reduced effective gravity plus
        // a gentle rise, so foam collects at the surface (v2).
        const air = this.foam[i];
        vy[i] -= GRAVITY * (1 - 0.3 * air) * dt;
        if (air > 0.5) vy[i] += 0.35 * air * dt;
        ox[i] = px[i];
        oy[i] = py[i];
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
      }
    }
    // 2) Neighbor search on predicted positions (fixed during iterations).
    //    buildHash SORTS particles by cell and swaps the state arrays, so
    //    locals must be re-read after it.
    this.buildHash();
    const { px, py, vx, vy, ox, oy } = this;
    // 3) Density-constraint iterations, each ending in boundary
    //    projection against this slab's row of b(x,z).
    const bedYs = this.bed.ys;
    const bedSlopes = this.bed.slopes;
    const bedN = this.bed.n;
    const invTableDx = 1 / TABLE_DX_M;
    const pr = this.params.spacingM * 0.5;
    const xMaxWall = TANK_LENGTH_M - pr;
    const yMaxWall = TANK_Y_MAX_M - pr;
    for (let iter = 0; iter < this.params.iterations; iter++) {
      this.computeLambda();
      this.computeCorrections();
      for (let k = 0; k < this.params.slices; k++) {
        const rowOff = k * bedN;
        const paddle = this.paddleX(tStart + dt, this.bed.rowZ[k]);
        const xMinWall = Math.max(paddle, 0.2) + pr;
        for (let i = this.slabStart[k]; i < this.slabStart[k + 1]; i++) {
          let x = px[i] + this.dxCorr[i];
          let y = py[i] + this.dyCorr[i];
          if (x < xMinWall) x = xMinWall;
          if (x > xMaxWall) x = xMaxWall;
          for (let kk = 0; kk < 2; kk++) {
            let f = x * invTableDx;
            if (f < 0) f = 0;
            else if (f > bedN - 1.001) f = bedN - 1.001;
            const bi = Math.floor(f);
            const bt = f - bi;
            const bY = bedYs[rowOff + bi] * (1 - bt) + bedYs[rowOff + bi + 1] * bt;
            const slope = bedSlopes[rowOff + bi] * (1 - bt) + bedSlopes[rowOff + bi + 1] * bt;
            const invLen = 1 / Math.sqrt(1 + slope * slope);
            const dist = (y - bY) * invLen;
            if (dist >= pr) break;
            const push = pr - dist;
            x += -slope * invLen * push;
            y += invLen * push;
            if (x < xMinWall) x = xMinWall;
            if (x > xMaxWall) x = xMaxWall;
          }
          if (y > yMaxWall) y = yMaxWall;
          px[i] = x;
          py[i] = y;
        }
      }
    }
    // 4) Velocity from position change.
    const invDt = 1 / dt;
    for (let i = 0; i < n; i++) {
      let nvx = (px[i] - ox[i]) * invDt;
      let nvy = (py[i] - oy[i]) * invDt;
      const sp2 = nvx * nvx + nvy * nvy;
      if (sp2 > MAX_SPEED * MAX_SPEED) {
        const s = MAX_SPEED / Math.sqrt(sp2);
        nvx *= s;
        nvy *= s;
      }
      // Bed friction: particles in contact with the bed lose tangential
      // velocity each step. Without this the bottom layer jitters at
      // several m/s from repeated projection (measured in tuning).
      if (py[i] - this.bed.bedY(px[i], this.slabOf[i]) < this.params.spacingM * 0.8) {
        nvx *= this.params.bedFriction;
      }
      vx[i] = nvx;
      vy[i] = nvy;
    }
    // 5) XSPH viscosity-lite (normalized weights).
    this.applyXsph();
  }

  private cellIndex(x: number, y: number): number {
    const inv = 1 / this.cellSize;
    let cx = Math.floor(x * inv) + 1;
    let cy = Math.floor((y - TANK_Y_MIN_M) * inv) + 1;
    cx = Math.min(this.gridW - 1, Math.max(0, cx));
    cy = Math.min(this.gridH - 1, Math.max(0, cy));
    return cy * this.gridW + cx;
  }

  /**
   * Neighbor search, slab-local (documented approximation inside the one
   * solver): particles interact only within their z-slab. Sorting is
   * confined to each slab's index range, so slab membership — and the
   * unified state's structure — never changes.
   */
  private buildHash(): void {
    const gridW = this.gridW;
    const gridH = this.gridH;
    const h2 = this.h * this.h;
    const list = this.neighborList;
    const cap = list.length;
    let total = 0;
    for (let k = 0; k < this.params.slices; k++) {
      const s0 = this.slabStart[k];
      const s1 = this.slabStart[k + 1];
      const { px, py, cellStart, cellEntries, particleCell, hashCursor } = this;
      cellStart.fill(0);
      for (let i = s0; i < s1; i++) {
        const c = this.cellIndex(px[i], py[i]);
        particleCell[i] = c;
        cellStart[c + 1]++;
      }
      for (let c = 0; c < cellStart.length - 1; c++) cellStart[c + 1] += cellStart[c];
      // cellStart now holds slab-local offsets; shift by s0 for entries.
      hashCursor.set(cellStart.subarray(0, cellStart.length - 1));
      for (let i = s0; i < s1; i++) {
        cellEntries[s0 + hashCursor[particleCell[i]]++] = i;
      }
      for (let ni = s0; ni < s1; ni++) {
        const oi = cellEntries[ni];
        this.sx[ni] = px[oi];
        this.sy[ni] = py[oi];
        this.sz[ni] = this.pz[oi];
        this.svx[ni] = this.vx[oi];
        this.svy[ni] = this.vy[oi];
        this.sevx[ni] = this.evx[oi];
        this.sevy[ni] = this.evy[oi];
        this.sox[ni] = this.ox[oi];
        this.soy[ni] = this.oy[oi];
        this.sfoam[ni] = this.foam[oi];
      }
      // Swap state arrays (whole arrays; other slabs' ranges untouched
      // because we only wrote this slab's range into scratch — copy back
      // instead of swapping to keep other slabs intact).
      for (let ni = s0; ni < s1; ni++) {
        px[ni] = this.sx[ni];
        py[ni] = this.sy[ni];
        this.pz[ni] = this.sz[ni];
        this.vx[ni] = this.svx[ni];
        this.vy[ni] = this.svy[ni];
        this.evx[ni] = this.sevx[ni];
        this.evy[ni] = this.sevy[ni];
        this.ox[ni] = this.sox[ni];
        this.oy[ni] = this.soy[ni];
        this.foam[ni] = this.sfoam[ni];
      }
      for (let c = 0; c < cellStart.length - 1; c++) {
        for (let e = cellStart[c]; e < cellStart[c + 1]; e++) particleCell[s0 + e] = c;
      }
      for (let i = s0; i < s1; i++) {
        this.neighborStart[i] = total;
        const xi = px[i];
        const yi = py[i];
        const c = particleCell[i];
        const cx = c % gridW;
        const cy = (c / gridW) | 0;
        let cnt = 0;
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          if (gy < 0 || gy >= gridH) continue;
          for (let gx = cx - 1; gx <= cx + 1; gx++) {
            if (gx < 0 || gx >= gridW) continue;
            const cell = gy * gridW + gx;
            const end = s0 + cellStart[cell + 1];
            for (let e = s0 + cellStart[cell]; e < end; e++) {
              const j = e;
              if (j === i) continue;
              const dx = xi - px[j];
              const dy = yi - py[j];
              if (dx * dx + dy * dy < h2) {
                if (total < cap) list[total++] = j;
                else this.neighborOverflow++;
                cnt++;
              }
            }
          }
        }
        this.neighborCount[i] = cnt + 1;
      }
    }
    this.neighborStart[this.count] = total;
  }

  private computeLambda(): void {
    const { px, py, count: n, neighborStart, neighborList } = this;
    const h = this.h;
    const h2 = h * h;
    const invRho0 = 1 / this.restDensity;
    const poly6C = this.poly6Coeff;
    const spikyC = this.spikyGradCoeff;
    const selfW = poly6C * h2 * h2 * h2; // W_poly6(0)
    for (let i = 0; i < n; i++) {
      const xi = px[i];
      const yi = py[i];
      let rho = selfW;
      let gradIx = 0;
      let gradIy = 0;
      let sumGradJ2 = 0;
      const end = neighborStart[i + 1];
      for (let e = neighborStart[i]; e < end; e++) {
        const j = neighborList[e];
        const dx = xi - px[j];
        const dy = yi - py[j];
        const r2 = dx * dx + dy * dy;
        if (r2 >= h2) continue;
        const d = h2 - r2;
        rho += poly6C * d * d * d;
        if (r2 > 1e-12) {
          const r = Math.sqrt(r2);
          const s = (spikyC * (h - r) * (h - r)) / r;
          const gxW = s * dx;
          const gyW = s * dy;
          gradIx += gxW;
          gradIy += gyW;
          sumGradJ2 += gxW * gxW + gyW * gyW;
        }
      }
      const ratio = rho * invRho0;
      this.densityRatio[i] = ratio;
      const C = ratio - 1;
      const gradI2 = gradIx * gradIx + gradIy * gradIy;
      const denom = (gradI2 + sumGradJ2) * invRho0 * invRho0 + this.epsLambda;
      const lam = -C / denom;
      // Clamp: isolated/surface particles have tiny denominators and would
      // otherwise get enormous lambdas and slingshot (observed in v0).
      const lc = this.params.lambdaClamp;
      this.lambda[i] = lam > lc ? lc : lam < -lc ? -lc : lam;
    }
  }

  private computeCorrections(): void {
    const { px, py, count: n, neighborStart, neighborList, lambda } = this;
    const h = this.h;
    const h2 = h * h;
    const invRho0 = 1 / this.restDensity;
    const poly6C = this.poly6Coeff;
    const spikyC = this.spikyGradCoeff;
    const kAP = this.kArtificialPressure;
    const invWDq = 1 / this.wDq;
    const maxDelta = this.params.spacingM * 0.5;
    const maxDelta2 = maxDelta * maxDelta;
    for (let i = 0; i < n; i++) {
      const xi = px[i];
      const yi = py[i];
      const lamI = lambda[i];
      let sumX = 0;
      let sumY = 0;
      const end = neighborStart[i + 1];
      for (let e = neighborStart[i]; e < end; e++) {
        const j = neighborList[e];
        const dx = xi - px[j];
        const dy = yi - py[j];
        const r2 = dx * dx + dy * dy;
        if (r2 >= h2 || r2 < 1e-12) continue;
        const r = Math.sqrt(r2);
        const d = h2 - r2;
        const wRatio = poly6C * d * d * d * invWDq;
        const sCorr = -kAP * wRatio * wRatio * wRatio * wRatio;
        const s = ((lamI + lambda[j] + sCorr) * spikyC * (h - r) * (h - r)) / r;
        sumX += s * dx;
        sumY += s * dy;
      }
      let ddx = sumX * invRho0;
      let ddy = sumY * invRho0;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 > maxDelta2) {
        const sc = maxDelta / Math.sqrt(d2);
        ddx *= sc;
        ddy *= sc;
      }
      this.dxCorr[i] = ddx;
      this.dyCorr[i] = ddy;
    }
  }

  /**
   * Project particle i out of all solids: bed (along bed normal), paddle
   * plane, offshore/shoreward walls, tank ceiling. This is what makes
   * "water below the seabed" impossible rather than unlikely.
   */
  private projectParticle(i: number): void {
    const r = this.params.spacingM * 0.5;
    let x = this.px[i];
    let y = this.py[i];
    // Paddle / offshore wall.
    const xMin = Math.max(this.paddleX(this.timeS, this.pz[i]), 0.2) + r;
    if (x < xMin) x = xMin;
    // Shoreward wall.
    const xMax = TANK_LENGTH_M - r;
    if (x > xMax) x = xMax;
    // Bed: signed distance approx (y - b(x)) / sqrt(1 + b'^2), push along
    // the bed normal (-b', 1)/sqrt(1 + b'^2) until distance = r.
    for (let k = 0; k < 2; k++) {
      const b = this.bed.bedY(x, this.slabOf[i]);
      const slope = this.bed.bedSlope(x, this.slabOf[i]);
      const invLen = 1 / Math.sqrt(1 + slope * slope);
      const dist = (y - b) * invLen;
      if (dist >= r) break;
      const push = r - dist;
      x += -slope * invLen * push;
      y += invLen * push;
      if (x < xMin) x = xMin;
      if (x > xMax) x = xMax;
    }
    if (y > TANK_Y_MAX_M - r) y = TANK_Y_MAX_M - r;
    this.px[i] = x;
    this.py[i] = y;
  }

  private applyXsph(): void {
    const { px, py, vx, vy, count: n, neighborStart, neighborList } = this;
    const h2 = this.h * this.h;
    const poly6C = this.poly6Coeff;
    const c = this.params.xsphC;
    for (let i = 0; i < n; i++) {
      const xi = px[i];
      const yi = py[i];
      const vxi = vx[i];
      const vyi = vy[i];
      let wSum = 0;
      let dvx = 0;
      let dvy = 0;
      const end = neighborStart[i + 1];
      for (let e = neighborStart[i]; e < end; e++) {
        const j = neighborList[e];
        const dx = xi - px[j];
        const dy = yi - py[j];
        const r2 = dx * dx + dy * dy;
        if (r2 >= h2) continue;
        const d = h2 - r2;
        const w = poly6C * d * d * d;
        wSum += w;
        dvx += w * (vx[j] - vxi);
        dvy += w * (vy[j] - vyi);
      }
      if (wSum > 0) {
        this.dvx[i] = (c * dvx) / wSum;
        this.dvy[i] = (c * dvy) / wSum;
      } else {
        this.dvx[i] = 0;
        this.dvy[i] = 0;
      }
    }
    for (let i = 0; i < n; i++) {
      vx[i] += this.dvx[i];
      vy[i] += this.dvy[i];
    }
  }

  /**
   * Aeration state update (v2), once per step. Measured constraint:
   * instantaneous (and even EMA) particle velocity in this PBF solver
   * is jitter-dominated (median |v| ~1.7 m/s in a CALM tank), so
   * per-particle velocity thresholds cannot discriminate breaking.
   * Generation therefore reads CELL-AVERAGED surface flow (1 m bins per
   * slab, EMA velocity): coherent bore/face motion survives averaging,
   * jitter cancels. Air is generated for surface particles in bins
   * whose mean flow is fast and falling/shoreward (breaking face /
   * bore), plus spray particles; it SPREADS by neighbor entrainment
   * diffusion and DECAYS with a ~7 s constant so whitewater persists
   * as a patch advecting shoreward. Buoyancy feedback is weak (first
   * tuning ran away to all-foam churn). v1 peaked at 67 foam-labeled
   * particles; target is an order of magnitude more coverage.
   */
  private updateFoam(dt: number): void {
    const alpha = dt / (dt + 0.25);
    for (let i = 0; i < this.count; i++) {
      this.evx[i] += alpha * (this.vx[i] - this.evx[i]);
      this.evy[i] += alpha * (this.vy[i] - this.evy[i]);
    }
    // Cell-averaged surface flow per slab (1 m x-bins).
    const bins = Math.ceil(TANK_LENGTH_M);
    const rows = this.params.slices;
    const cellVx = new Float32Array(rows * bins);
    const cellVy = new Float32Array(rows * bins);
    const cellN = new Int32Array(rows * bins);
    for (let i = 0; i < this.count; i++) {
      if (this.neighborCount[i] > 11) continue; // surface-ish only
      const b = Math.floor(this.px[i]);
      if (b < 0 || b >= bins) continue;
      const idx = this.slabOf[i] * bins + b;
      cellVx[idx] += this.evx[i];
      cellVy[idx] += this.evy[i];
      cellN[idx]++;
    }
    for (let idx = 0; idx < rows * bins; idx++) {
      if (cellN[idx] > 0) {
        cellVx[idx] /= cellN[idx];
        cellVy[idx] /= cellN[idx];
      }
    }
    const decay = Math.exp(-dt / 7);
    const { neighborStart, neighborList } = this;
    const next = this.sfoam;
    for (let i = 0; i < this.count; i++) {
      let a = this.foam[i] * decay;
      // Entrainment diffusion toward neighbor mean air.
      const end = neighborStart[i + 1];
      let airSum = 0;
      let cnt = 0;
      for (let e = neighborStart[i]; e < end; e++) {
        airSum += this.foam[neighborList[e]];
        cnt++;
      }
      if (cnt > 0) a += dt * 0.8 * (airSum / cnt - a);
      // Generation: surface particle in a fast, falling/shoreward bin.
      if (this.neighborCount[i] <= 11) {
        const b = Math.floor(this.px[i]);
        if (b >= 0 && b < bins) {
          const idx = this.slabOf[i] * bins + b;
          const cvx = cellVx[idx];
          const cvy = cellVy[idx];
          const cspeed = Math.hypot(cvx, cvy);
          if (cspeed > 0.88 && (cvy < -0.08 || cvx > 1.35)) {
            a += (cspeed - 0.88) * 3.0 * dt;
          }
        }
        if (this.neighborCount[i] <= 5 && Math.hypot(this.evx[i], this.evy[i]) > 2.2) {
          a += 0.9 * dt; // spray
        }
      }
      next[i] = a > 1 ? 1 : a < 0 ? 0 : a;
    }
    this.foam.set(next);
  }

  /** Particles with air fraction above threshold (whitewater count). */
  foamCount(threshold = 0.35): number {
    let c = 0;
    for (let i = 0; i < this.count; i++) if (this.foam[i] > threshold) c++;
    return c;
  }

  /**
   * Mean shoreward velocity of near-bed particles per x-bin (for the
   * Exner sediment flux in multi.ts). Bins of binW from x0; returns
   * {u, n} arrays. Particles within 2.2*spacing of the bed count.
   */
  nearBedVelocityBins(row: number, x0: number, x1: number, binW: number): { u: Float32Array; n: Int32Array } {
    const bins = Math.max(1, Math.floor((x1 - x0) / binW));
    const sum = new Float32Array(bins);
    const n = new Int32Array(bins);
    const layer = this.params.spacingM * 2.2;
    const contact = this.params.spacingM * 0.4;
    for (let i = this.slabStart[row]; i < this.slabStart[row + 1]; i++) {
      const x = this.px[i];
      if (x < x0 || x >= x1) continue;
      const clear = this.py[i] - this.bed.bedY(x, row);
      if (clear > layer || clear < contact) continue;
      const b = Math.floor((x - x0) / binW);
      sum[b] += this.evx[i];
      n[b]++;
    }
    const u = new Float32Array(bins);
    for (let b = 0; b < bins; b++) u[b] = n[b] > 0 ? sum[b] / n[b] : 0;
    return { u, n };
  }

  /** Project every particle out of the (possibly just-moved) bed and
   *  refresh diagnostics — called after a morphodynamics bed update so
   *  the invariant holds against the evolving bed at all times. */
  projectAll(): void {
    for (let i = 0; i < this.count; i++) this.projectParticle(i);
    this.updateDiagnostics();
  }


  private updateDiagnostics(): void {
    let minClear = Infinity;
    let errSum = 0;
    let errCount = 0;
    let airborne = 0;
    let maxSpeed = 0;
    for (let i = 0; i < this.count; i++) {
      const clear = this.py[i] - this.bed.bedY(this.px[i], this.slabOf[i]);
      if (clear < minClear) minClear = clear;
      // Interior only: free-surface particles legitimately run a density
      // deficit (missing neighbors above), which is not compressibility.
      if (this.neighborCount[i] >= 9 && this.py[i] < -0.8) {
        errSum += Math.abs(this.densityRatio[i] - 1);
        errCount++;
      }
      if (this.neighborCount[i] <= 3 && clear > 0.45) airborne++;
      const sp = Math.hypot(this.vx[i], this.vy[i]);
      if (sp > maxSpeed) maxSpeed = sp;
    }
    this.lastMinClearanceM = minClear;
    this.lastMeanDensityError = errCount > 0 ? errSum / errCount : 0;
    this.lastAirborneCount = airborne;
    this.lastMaxSpeed = maxSpeed;
  }

  // ------------------------------------------------------------ diagnostics
  /**
   * Surface elevation at a gauge: highest well-neighbored particle within
   * ±halfWidthM of x (spray excluded by the neighbor threshold), or NaN
   * if the column is dry.
   */
  surfaceHeightAt(x: number, row?: number, halfWidthM = 0.75): number {
    let top = NaN;
    const r = row ?? Math.floor(this.params.slices / 2);
    for (let i = this.slabStart[r]; i < this.slabStart[r + 1]; i++) {
      if (Math.abs(this.px[i] - x) > halfWidthM) continue;
      if (this.neighborCount[i] < 5) continue;
      if (Number.isNaN(top) || this.py[i] > top) top = this.py[i];
    }
    return top;
  }

  /** Max vx among surface-ish particles in [x0, x1] (crest speed proxy). */
  maxSurfaceVx(x0: number, x1: number): number {
    let m = -Infinity;
    for (let i = 0; i < this.count; i++) {
      if (this.px[i] < x0 || this.px[i] > x1) continue;
      if (this.neighborCount[i] < 4 || this.neighborCount[i] > 13) continue;
      if (this.vx[i] > m) m = this.vx[i];
    }
    return m;
  }

  /** FNV-1a hash over positions quantized to 0.1 mm. */
  stateHash(): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < this.count; i++) {
      const qx = Math.round(this.px[i] * 10000) | 0;
      const qy = Math.round(this.py[i] * 10000) | 0;
      hash ^= qx & 0xff;
      hash = Math.imul(hash, 0x01000193);
      hash ^= (qx >> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193);
      hash ^= qy & 0xff;
      hash = Math.imul(hash, 0x01000193);
      hash ^= (qy >> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193);
      const qz = Math.round(this.pz[i] * 10000) | 0;
      hash ^= qz & 0xff;
      hash = Math.imul(hash, 0x01000193);
      const qa = Math.round(this.foam[i] * 10000) | 0;
      hash ^= qa & 0xff;
      hash = Math.imul(hash, 0x01000193);
    }
    for (let i = 0; i < this.bed.ys.length; i += 37) {
      const qb = Math.round(this.bed.ys[i] * 10000) | 0;
      hash ^= qb & 0xff;
      hash = Math.imul(hash, 0x01000193);
      hash ^= (qb >> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }

  configString(): string {
    const p = this.params;
    return (
      `${p.preset} · H ${p.heightM.toFixed(1)}m · T ${p.periodS.toFixed(1)}s · ` +
      `dir ${p.directionDeg.toFixed(0)}° · depth ${p.depthM.toFixed(1)}m · ` +
      `dx ${p.spacingM.toFixed(2)}m · ${this.count.toLocaleString('en-US')} particles · ` +
      `one state, ${p.slices} z-slabs (slab-local interaction) · morpho ×${p.morphoFactor.toFixed(0)}`
    );
  }

  /** Shoreward extent of the whitewater patch: x-range where 1 m bins
   *  hold >= 5 foam particles (air fraction > threshold). */
  foamExtentM(threshold = 0.35): { x0: number; x1: number; length: number } {
    const bins = new Int32Array(Math.ceil(TANK_LENGTH_M));
    for (let i = 0; i < this.count; i++) {
      if (this.foam[i] <= threshold) continue;
      const b = Math.floor(this.px[i]);
      if (b >= 0 && b < bins.length) bins[b]++;
    }
    let x0 = -1;
    let x1 = -1;
    for (let b = 0; b < bins.length; b++) {
      if (bins[b] >= 5) {
        if (x0 < 0) x0 = b;
        x1 = b;
      }
    }
    if (x0 < 0) return { x0: 0, x1: 0, length: 0 };
    return { x0, x1: x1 + 1, length: x1 + 1 - x0 };
  }

  /**
   * Morphodynamics: Exner bed update on the 2D bed field b(x,z).
   * Per row, sediment flux q from near-bed particle velocity
   * (q = kq * sign(u_b) * max(0, |u_b| - u_crit)^3), then
   * db/dt = -(morphoFactor / (1 - porosity)) * dq/dx in finite-volume
   * form with zero flux at the wet-region boundaries, so total sediment
   * is conserved by construction (telescoping sum). A slope limiter
   * (angle of repose) redistributes by pairwise transfer, also
   * conserving. morphoFactor is a stated time-scale cheat: real bed
   * evolution is far slower than the wave motion.
   */
  private morphoStep(dt: number): void {
    const p = this.params;
    const porosity = 0.4;
    const uCrit = 0.25;
    const kq = 6e-3;
    const x0 = 8;
    const x1 = 82;
    const binW = 1;
    const bins = Math.floor((x1 - x0) / binW);
    const bed = this.bed;
    for (let row = 0; row < p.slices; row++) {
      const { u } = this.nearBedVelocityBins(row, x0, x1, binW);
      // Smooth near-bed velocity over 3 bins (orbital oscillation noise).
      const us = new Float32Array(bins);
      for (let b = 0; b < bins; b++) {
        const a = u[Math.max(0, b - 1)];
        const c = u[Math.min(bins - 1, b + 1)];
        us[b] = (a + 2 * u[b] + c) / 4;
      }
      const q = new Float32Array(bins);
      const wet = new Uint8Array(bins);
      for (let b = 0; b < bins; b++) {
        const xc = x0 + (b + 0.5) * binW;
        wet[b] = bed.bedY(xc, row) < 0.2 ? 1 : 0;
        if (!wet[b]) continue;
        const excess = Math.abs(us[b]) - uCrit;
        if (excess > 0) q[b] = kq * Math.sign(us[b]) * excess * excess * excess;
      }
      // Face fluxes; zero at dry boundaries and domain ends (conserving).
      const db = new Float32Array(bins);
      const scale = (-p.morphoFactor / (1 - porosity)) * dt;
      let maxDb = 0;
      for (let b = 0; b < bins; b++) {
        if (!wet[b]) continue;
        const qL = b > 0 && wet[b - 1] ? 0.5 * (q[b - 1] + q[b]) : 0;
        const qR = b < bins - 1 && wet[b + 1] ? 0.5 * (q[b] + q[b + 1]) : 0;
        db[b] = (scale * (qR - qL)) / binW;
        if (Math.abs(db[b]) > maxDb) maxDb = Math.abs(db[b]);
      }
      // Cap per-step bed motion by uniform scaling (keeps sum(db)=0).
      const cap = 0.006;
      if (maxDb > cap) {
        const f = cap / maxDb;
        for (let b = 0; b < bins; b++) db[b] *= f;
      }
      // Slope limiter (angle of repose tan = 0.6) on bin bed heights,
      // pairwise transfer so sediment is conserved.
      const hb = new Float32Array(bins);
      for (let b = 0; b < bins; b++) hb[b] = bed.bedY(x0 + (b + 0.5) * binW, row) + db[b];
      for (let pass = 0; pass < 3; pass++) {
        for (let b = 0; b < bins - 1; b++) {
          if (!wet[b] || !wet[b + 1]) continue;
          const diff = hb[b + 1] - hb[b];
          const maxDiff = 0.6 * binW;
          if (Math.abs(diff) > maxDiff) {
            const move = (Math.abs(diff) - maxDiff) / 2;
            const dir = Math.sign(diff);
            hb[b] += dir * move;
            hb[b + 1] -= dir * move;
            db[b] += dir * move;
            db[b + 1] -= dir * move;
          }
        }
      }
      // Apply db to the table, linearly interpolated between bin centers.
      const rowOff = row * bed.n;
      for (let i = 0; i < bed.n; i++) {
        const x = i * TABLE_DX_M;
        if (x < x0 || x >= x1) continue;
        const f = (x - x0) / binW - 0.5;
        const b0 = Math.floor(f);
        const t = f - b0;
        const d0 = b0 >= 0 && b0 < bins ? db[b0] : 0;
        const d1 = b0 + 1 >= 0 && b0 + 1 < bins ? db[b0 + 1] : 0;
        bed.ys[rowOff + i] += d0 * (1 - t) + d1 * t;
      }
    }
    bed.recomputeSlopes();
  }
}
