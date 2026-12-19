/**
 * Particle Tank — position-based fluid (PBF, Macklin & Müller 2013) in a
 * 2D wave flume. This replaces the heightfield model Hagyoon rejected
 * ("water goes into the floor"): there is no eta field here. Water IS the
 * particles; shoaling, breaking, lip throw, whitewater and run-up either
 * emerge from the particle dynamics or they do not happen.
 *
 * Why CPU PBF, not GPU/GLSL: the lab's reproducibility rule (same seed +
 * params -> bit-identical state) is broken by GPU float nondeterminism,
 * and CPU typed-array kernels are headlessly verifiable. The kernels are
 * written as flat typed-array passes over a spatial hash so a WebGL2
 * GPGPU port is a mechanical translation if measured step cost demands it.
 *
 * Coordinates: x shoreward [0, 85] m, y up, y = 0 still-water level.
 * A piston paddle at the offshore end oscillates; the bed (bathymetry.ts)
 * is a solid boundary. HARD INVARIANT: every solver iteration ends with
 * boundary projection, so no particle can ever sit below the bed
 * (y - b(x) >= ~particle radius; tested over a 60 s run).
 *
 * Determinism: fixed dt, seeded init jitter, no Math.random, no Date.
 * Same seed + params -> identical state hash (tested).
 */
import { BedTable, PADDLE_X0_M, TABLE_DX_M, TANK_LENGTH_M, TANK_Y_MAX_M, TANK_Y_MIN_M } from './bathymetry.ts';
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
}

export const TANK_DEFAULTS: TankParams = {
  preset: 'beach',
  depthM: 3.5,
  heightM: 1.6,
  periodS: 7,
  spacingM: 0.11,
  seed: 7,
};

const GRAVITY = 9.81;
const MAX_SPEED = 10;

export class TankSim {
  readonly params: Required<TankParams>;
  readonly bed: BedTable;
  readonly count: number;
  readonly h: number; // kernel radius
  readonly restDensity: number;

  // Particle state (structure of arrays).
  px: Float32Array;
  py: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  /** Neighbor count from the latest neighbor search (diagnostics/render). */
  readonly neighborCount: Uint16Array;
  /** Foam LABEL in [0,1] — rendering only, never feeds back into physics. */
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
  private svx: Float32Array;
  private svy: Float32Array;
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
      ...params,
    };
    const p = this.params;
    this.bed = new BedTable(p.preset, p.depthM);
    this.h = p.kernelFactor * p.spacingM;
    this.cellSize = this.h;
    this.gridW = Math.ceil(TANK_LENGTH_M / this.cellSize) + 2;
    this.gridH = Math.ceil((TANK_Y_MAX_M - TANK_Y_MIN_M) / this.cellSize) + 2;

    const h = this.h;
    this.poly6Coeff = 4 / (Math.PI * Math.pow(h, 8));
    this.spikyGradCoeff = -30 / (Math.PI * Math.pow(h, 5));
    this.wDq = this.poly6(0.2 * h);
    this.restDensity = this.computeRestDensity();

    // --- Initial particle fill: lattice below still-water level, above bed.
    const dx = p.spacingM;
    const rng = new SeededRng(p.seed);
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = PADDLE_X0_M + dx * 0.6; x < TANK_LENGTH_M - dx * 0.5; x += dx) {
      const bedY = this.bed.bedY(x);
      if (bedY > -dx * 0.55) continue; // dry column
      for (let y = bedY + dx * 0.55; y < -dx * 0.2; y += dx) {
        // Tiny seeded jitter breaks lattice symmetry so breaking is not
        // artificially coherent; deterministic for a given seed.
        xs.push(x + (rng.next() - 0.5) * dx * 0.04);
        ys.push(y + (rng.next() - 0.5) * dx * 0.04);
      }
    }
    this.count = xs.length;
    const n = this.count;
    this.px = new Float32Array(xs);
    this.py = new Float32Array(ys);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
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
    this.svx = new Float32Array(n);
    this.svy = new Float32Array(n);
    this.sox = new Float32Array(n);
    this.soy = new Float32Array(n);
    this.sfoam = new Float32Array(n);
    this.neighborStart = new Int32Array(n + 1);
    this.neighborList = new Int32Array(n * 40);

    // Settle: project out of the bed once so step 0 already honors the
    // invariant even where the lattice meets a slope.
    for (let i = 0; i < n; i++) this.projectParticle(i, 0);
    this.updateDiagnostics();
  }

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
  paddleX(t: number): number {
    const p = this.params;
    const omega = (2 * Math.PI) / p.periodS;
    const amp = Math.min(2.2, (p.heightM / 2) / (omega * Math.sqrt(p.depthM / GRAVITY)));
    const ramp = Math.min(1, t / (2 * p.periodS));
    const rampSmooth = ramp * ramp * (3 - 2 * ramp);
    return PADDLE_X0_M - amp * rampSmooth * Math.cos(omega * t);
  }

  /** Live-update wave forcing (UI sliders); geometry params need a reset. */
  setWave(heightM: number, periodS: number): void {
    this.params.heightM = heightM;
    this.params.periodS = periodS;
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
    this.updateDiagnostics();
  }

  private substep(dt: number, tStart: number): void {
    const n = this.count;
    // 1) Predict: gravity + advect.
    {
      const { px, py, vx, vy, ox, oy } = this;
      for (let i = 0; i < n; i++) {
        vy[i] -= GRAVITY * dt;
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
    // 3) Density-constraint iterations, each ending in boundary projection.
    const paddle = this.paddleX(tStart + dt);
    const bedYs = this.bed.ys;
    const bedSlopes = this.bed.slopes;
    const bedN = this.bed.n;
    const invTableDx = 1 / TABLE_DX_M;
    const pr = this.params.spacingM * 0.5;
    const xMinWall = Math.max(paddle, 0.2) + pr;
    const xMaxWall = TANK_LENGTH_M - pr;
    const yMaxWall = TANK_Y_MAX_M - pr;
    for (let iter = 0; iter < this.params.iterations; iter++) {
      this.computeLambda();
      this.computeCorrections();
      // Apply corrections + boundary projection (inlined projectParticle;
      // this loop is hot: iterations x particles per step).
      for (let i = 0; i < n; i++) {
        let x = px[i] + this.dxCorr[i];
        let y = py[i] + this.dyCorr[i];
        if (x < xMinWall) x = xMinWall;
        if (x > xMaxWall) x = xMaxWall;
        for (let k = 0; k < 2; k++) {
          let f = x * invTableDx;
          if (f < 0) f = 0;
          else if (f > bedN - 1.001) f = bedN - 1.001;
          const bi = Math.floor(f);
          const bt = f - bi;
          const bY = bedYs[bi] * (1 - bt) + bedYs[bi + 1] * bt;
          const slope = bedSlopes[bi] * (1 - bt) + bedSlopes[bi + 1] * bt;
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
      if (py[i] - this.bed.bedY(px[i]) < this.params.spacingM * 0.8) {
        nvx *= this.params.bedFriction;
      }
      vx[i] = nvx;
      vy[i] = nvy;
    }
    // 5) XSPH viscosity-lite (normalized weights).
    this.applyXsph();
    // 6) Foam label update (rendering only).
    this.updateFoam(dt);
  }

  private cellIndex(x: number, y: number): number {
    const inv = 1 / this.cellSize;
    let cx = Math.floor(x * inv) + 1;
    let cy = Math.floor((y - TANK_Y_MIN_M) * inv) + 1;
    cx = Math.min(this.gridW - 1, Math.max(0, cx));
    cy = Math.min(this.gridH - 1, Math.max(0, cy));
    return cy * this.gridW + cx;
  }

  private buildHash(): void {
    const { px, py, count: n, cellStart, cellEntries, particleCell, hashCursor } = this;
    const gridW = this.gridW;
    const gridH = this.gridH;
    cellStart.fill(0);
    for (let i = 0; i < n; i++) {
      const c = this.cellIndex(px[i], py[i]);
      particleCell[i] = c;
      cellStart[c + 1]++;
    }
    for (let c = 0; c < cellStart.length - 1; c++) cellStart[c + 1] += cellStart[c];
    hashCursor.set(cellStart.subarray(0, cellStart.length - 1));
    for (let i = 0; i < n; i++) {
      cellEntries[hashCursor[particleCell[i]]++] = i;
    }
    // Sort particles by cell (cache locality for every kernel pass).
    // cellEntries currently maps sorted index -> old index.
    for (let ni = 0; ni < n; ni++) {
      const oi = cellEntries[ni];
      this.sx[ni] = px[oi];
      this.sy[ni] = py[oi];
      this.svx[ni] = this.vx[oi];
      this.svy[ni] = this.vy[oi];
      this.sox[ni] = this.ox[oi];
      this.soy[ni] = this.oy[oi];
      this.sfoam[ni] = this.foam[oi];
    }
    [this.px, this.sx] = [this.sx, this.px];
    [this.py, this.sy] = [this.sy, this.py];
    [this.vx, this.svx] = [this.svx, this.vx];
    [this.vy, this.svy] = [this.svy, this.vy];
    [this.ox, this.sox] = [this.sox, this.ox];
    [this.oy, this.soy] = [this.soy, this.oy];
    [this.foam, this.sfoam] = [this.sfoam, this.foam];
    for (let c = 0; c < cellStart.length - 1; c++) {
      for (let e = cellStart[c]; e < cellStart[c + 1]; e++) particleCell[e] = c;
    }
    const spx = this.px;
    const spy = this.py;
    // Compact neighbor list (j != i, r < h) from predicted positions.
    const h2 = this.h * this.h;
    const list = this.neighborList;
    const cap = list.length;
    let total = 0;
    for (let i = 0; i < n; i++) {
      this.neighborStart[i] = total;
      const xi = spx[i];
      const yi = spy[i];
      const c = particleCell[i];
      const cx = c % gridW;
      const cy = (c / gridW) | 0;
      let cnt = 0;
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        if (gy < 0 || gy >= gridH) continue;
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          if (gx < 0 || gx >= gridW) continue;
          const cell = gy * gridW + gx;
          const end = cellStart[cell + 1];
          for (let e = cellStart[cell]; e < end; e++) {
            const j = e; // particles are sorted by cell; entry index IS the particle
            if (j === i) continue;
            const dx = xi - spx[j];
            const dy = yi - spy[j];
            if (dx * dx + dy * dy < h2) {
              if (total < cap) list[total++] = j;
              else this.neighborOverflow++;
              cnt++;
            }
          }
        }
      }
      this.neighborCount[i] = cnt + 1; // +1 for self, matches density sum
    }
    this.neighborStart[n] = total;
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
  private projectParticle(i: number, paddleX: number): void {
    const r = this.params.spacingM * 0.5;
    let x = this.px[i];
    let y = this.py[i];
    // Paddle / offshore wall.
    const xMin = Math.max(paddleX, 0.2) + r;
    if (x < xMin) x = xMin;
    // Shoreward wall.
    const xMax = TANK_LENGTH_M - r;
    if (x > xMax) x = xMax;
    // Bed: signed distance approx (y - b(x)) / sqrt(1 + b'^2), push along
    // the bed normal (-b', 1)/sqrt(1 + b'^2) until distance = r.
    for (let k = 0; k < 2; k++) {
      const b = this.bed.bedY(x);
      const slope = this.bed.bedSlope(x);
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
   * Foam is a rendering LABEL: particles that are aerated (density
   * deficit), isolated (splash), or recently landed get marked white and
   * the mark decays. It has no effect on the physics.
   */
  private updateFoam(dt: number): void {
    const decay = Math.exp(-dt / 1.6);
    for (let i = 0; i < this.count; i++) {
      let f = this.foam[i] * decay;
      const deficit = 1 - this.densityRatio[i];
      const isolated = this.neighborCount[i] <= 6;
      const fast = Math.abs(this.vx[i]) + Math.abs(this.vy[i]) > 2.2;
      if ((deficit > 0.32 && this.neighborCount[i] >= 4) || (isolated && fast)) {
        f = Math.min(1, f + 0.55);
      }
      this.foam[i] = f;
    }
  }

  private updateDiagnostics(): void {
    let minClear = Infinity;
    let errSum = 0;
    let errCount = 0;
    let airborne = 0;
    let maxSpeed = 0;
    for (let i = 0; i < this.count; i++) {
      const clear = this.py[i] - this.bed.bedY(this.px[i]);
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
  surfaceHeightAt(x: number, halfWidthM = 0.75): number {
    let top = NaN;
    for (let i = 0; i < this.count; i++) {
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
    }
    return hash >>> 0;
  }

  configString(): string {
    const p = this.params;
    return (
      `${p.preset} · H ${p.heightM.toFixed(1)}m · T ${p.periodS.toFixed(1)}s · ` +
      `depth ${p.depthM.toFixed(1)}m · dx ${p.spacingM.toFixed(2)}m · ` +
      `${this.count.toLocaleString('en-US')} particles`
    );
  }
}
