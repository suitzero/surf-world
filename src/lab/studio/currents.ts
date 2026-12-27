/**
 * Wave Studio — wave-driven nearshore currents.
 *
 * A small depth-averaged circulation solver on a staggered (MAC) grid that
 * shares the wave model's alongshore slices (128 x 1.5625 m) and uses 2 m
 * cross-shore cells. It answers "where does the water go?" for the same
 * bathymetry that breaks the waves:
 *
 *  - Forcing: breaking waves lose energy at D = g H^3 / (4 h T) (bore
 *    dissipation, Battjes-Janssen form). That momentum (D / c, along the
 *    wave rays) pushes the water: set-up against the beach, longshore
 *    currents under oblique swell, rip currents where the forcing varies
 *    alongshore (deep channels between bars / beside a reef).
 *  - Mass: waves carry water shoreward near the surface, Qw = E/c =
 *    g H^2 / (8 c) per unit crest (plus the roller where foaming). The
 *    rigid-lid projection enforces div(h U + Qw) = 0, so the depth-mean
 *    Eulerian current U contains the return flow (undertow) automatically.
 *  - Vertical structure (documented approximation): Lagrangian velocity at
 *    relative height s (0 bed, 1 surface) is U + (Qw / h) * p(s), p with
 *    depth mean 1 (mass conserved). Where waves break p = 3 s^2: the roller
 *    carries the water in at the top, the undertow runs out below. Where they
 *    pass unbroken p is the Stokes drift of linear theory, nearly uniform in
 *    shallow water, so a channel runs out to sea at the surface too.
 *  - Momentum is advected (first-order upwind): a rip keeps going past the
 *    surf zone as a narrow jet instead of stopping where the push ends.
 *  - Quadratic bottom friction (rough reef rock > sand), small eddy
 *    viscosity. Offshore and both alongshore ends are open (the coast
 *    continues), the beach is a wall.
 *
 * Not a calibrated model: magnitudes are kept plausible (~0.1 - 1.5 m/s)
 * with the stated gains; the patterns (undertow, longshore, rips, reef
 * circulation cells) are the point.
 */
import { LX } from './bathy.ts';
import type { WaveModel } from './waves.ts';
import { G, NS, SLICE_DZ, crestSlope, waveNumber } from './waves.ts';

export const CX0 = -10;
export const CDX = 2;
export const CNX = Math.ceil((LX + 6 - CX0) / CDX); // cells across shore
export const CNZ = NS;

const CF_SAND = 0.015;
const CF_ROCK = 0.08;
/** Extra drag of a pier's piles on the flow under the deck. */
const CF_PILES = 0.03;
const NU_EDDY = 0.8;
const H_MIN = 0.15;
/** Gains that keep speeds in the observed range (see header). */
const FORCE_GAIN = 0.65;
const MASS_GAIN = 0.6;
const SOR_ITERS = 32;

export class CurrentField {
  /** Still-water depth at cell centres (0 = dry). */
  readonly h = new Float32Array(CNX * CNZ);
  private cf = new Float32Array(CNX * CNZ);
  /** Depth-mean Eulerian velocity at cell centres (for drawing). */
  readonly uc = new Float32Array(CNX * CNZ);
  readonly vc = new Float32Array(CNX * CNZ);
  /** Time-averaged wave mass flux (m^2/s) at centres. */
  readonly qwx = new Float32Array(CNX * CNZ);
  readonly qwz = new Float32Array(CNX * CNZ);
  // U on x-faces: row j has CNX+1 faces (face i between cells i-1 and i).
  private U = new Float32Array((CNX + 1) * CNZ);
  // V on z-faces: CNZ+1 rows of CNX (face j between cells j-1 and j).
  private V = new Float32Array(CNX * (CNZ + 1));
  private P = new Float32Array(CNX * CNZ);
  private div = new Float32Array(CNX * CNZ);
  private hu = new Float32Array((CNX + 1) * CNZ);
  private hv = new Float32Array(CNX * (CNZ + 1));
  private impX = new Float32Array(CNX * CNZ);
  private impZ = new Float32Array(CNX * CNZ);
  private accQx = new Float32Array(CNX * CNZ);
  private accQz = new Float32Array(CNX * CNZ);
  /** Shoreward flux seen in all / in broken waves, for the share that breaks. */
  private accM = new Float32Array(CNX * CNZ);
  private accB = new Float32Array(CNX * CNZ);
  private qm = new Float32Array(CNX * CNZ);
  private qb = new Float32Array(CNX * CNZ);
  /** 2kh of the swell at each cell. */
  private kh2 = new Float32Array(CNX * CNZ);
  private khT = 0;
  private U0 = new Float32Array((CNX + 1) * CNZ);
  private V0 = new Float32Array(CNX * (CNZ + 1));
  /** The last wave period of accumulated forcing, one entry per update. */
  private past: { t: number; a: Float32Array[] }[] = [];
  private pastT = 0;
  private sums = Array.from({ length: 6 }, () => new Float64Array(CNX * CNZ));
  private accT = 0;
  private mixed = false;
  private wind: { x: number; z: number } | null = null;
  private slope = new Float64Array(NS);
  /** Seconds of forcing seen. */
  age = 0;

  constructor(model: WaveModel) {
    this.setDepths(model);
  }

  /** Reads the seabed again (tide, moved sand); the water keeps the speed it had. */
  setDepths(model: WaveModel): void {
    this.khT = 0;
    const rock = model.bathy.rock;
    const st = model.bathy.structure;
    for (let j = 0; j < CNZ; j++)
      for (let i = 0; i < CNX; i++) {
        const x = CX0 + (i + 0.5) * CDX;
        const d = -model.table.bed(j, x);
        const k = j * CNX + i;
        this.h[k] = d > H_MIN ? d : 0;
        const r = rock(Math.max(0, x), (j + 0.5) * SLICE_DZ);
        if (this.h[k] <= 0) this.P[k] = 0;
        this.cf[k] = CF_SAND + (CF_ROCK - CF_SAND) * Math.min(1, Math.max(0, r));
        if (st?.kind === 'pier' && x > st.tipX && Math.abs((j + 0.5) * SLICE_DZ - st.z) < 5) this.cf[k] += CF_PILES;
      }
    const NXF = CNX + 1;
    for (let j = 0; j < CNZ; j++)
      for (let i = 0; i <= CNX; i++) {
        // Face 0 is the open offshore boundary (depth of the first cell).
        const a = i > 0 ? this.h[j * CNX + i - 1] : this.h[j * CNX];
        const b = i < CNX ? this.h[j * CNX + i] : 0;
        this.hu[j * NXF + i] = a > 0 && b > 0 ? 0.5 * (a + b) : 0;
      }
    for (let j = 0; j <= CNZ; j++)
      for (let i = 0; i < CNX; i++) {
        // Faces 0 and CNZ are open alongshore boundaries.
        const a = j > 0 ? this.h[(j - 1) * CNX + i] : this.h[i];
        const b = j < CNZ ? this.h[j * CNX + i] : this.h[(CNZ - 1) * CNX + i];
        this.hv[j * CNX + i] = a > 0 && b > 0 ? 0.5 * (a + b) : 0;
      }
  }

  /** Called every wave-model step: deposit breaking forcing and mass flux. */
  accumulate(model: WaveModel, dt: number): void {
    const lead = model.lead();
    const T = lead ? model.swell.others![lead - 1].periodS : model.swell.periodS;
    this.accT += dt;
    this.mixed = model.mixed();
    this.wind = model.swell.wind ?? null;
    if (T !== this.khT) {
      this.khT = T;
      const w = (2 * Math.PI) / T;
      for (let k = 0; k < CNX * CNZ; k++) this.kh2[k] = 2 * waveNumber(w, Math.max(0.2, this.h[k])) * Math.max(0.2, this.h[k]);
    }
    const sl = this.slope;
    const Wb = 6; // deposit band width around the crest (m)
    for (const w of model.waves) {
      if (!w.alive) continue;
      crestSlope(w, sl);
      for (let j = 0; j < NS; j++) {
        if (w.dead[j]) continue;
        const H = w.H[j];
        if (H < 0.05) continue;
        const xc = w.xc[j];
        const ic = Math.floor((xc - CX0) / CDX);
        if (ic < 0 || ic >= CNX) continue;
        const row = j * CNX;
        const h = this.h[row + ic];
        if (h <= 0) continue;
        const len = Math.sqrt(1 + sl[j] * sl[j]);
        const nx = 1 / len;
        const nz = -sl[j] / len;
        const c = Math.max(0.5, w.c[j]);
        // A fixed cell sits inside the band Wb/c of every period T, so the
        // instantaneous value is the period mean times T c / Wb.
        const band = (w.T * c) / Wb;
        const roller = 1 + 0.8 * Math.min(1, w.foam[j]);
        const qw = MASS_GAIN * ((G * H * H) / (8 * c)) * roller * band;
        let acc = 0;
        if (w.st[j] >= 1.2) {
          const hd = Math.max(0.4, h);
          const D = (G * H * H * H) / (4 * hd * w.T);
          acc = FORCE_GAIN * (D / (c * hd)) * band;
        }
        const i0 = Math.max(0, Math.floor((xc - Wb / 2 - CX0) / CDX));
        const i1 = Math.min(CNX - 1, Math.floor((xc + Wb / 2 - CX0) / CDX));
        for (let i = i0; i <= i1; i++) {
          const k = row + i;
          if (this.h[k] <= 0) continue;
          this.accQx[k] += qw * nx * dt;
          this.accQz[k] += qw * nz * dt;
          this.accM[k] += qw * dt;
          if (w.st[j] >= 1.2) this.accB[k] += qw * dt;
          if (acc > 0) {
            this.impX[k] += acc * nx * dt;
            this.impZ[k] += acc * nz * dt;
          }
        }
      }
    }
  }

  /** Time accumulated since the last update (s). */
  pending(): number {
    return this.accT;
  }

  /**
   * Advance the circulation by the accumulated time. scale > 1 replays the
   * same (period-averaged) forcing for longer: used only to spin the
   * circulation up quickly after a reset.
   */
  update(scale = 1): void {
    const dtReal = this.accT;
    if (dtReal <= 0) return;
    const dt = dtReal * scale;
    this.accT = 0;
    this.age += dt;
    const { U, V, hu, hv, cf } = this;
    const NXF = CNX + 1;
    const N = CNX * CNZ;
    // Average over exactly one wave period: the pulse of each passing crest
    // drops out and only the steady push is left.
    const acc = [this.accQx, this.accQz, this.accM, this.accB, this.impX, this.impZ];
    const { past, sums } = this;
    if (this.mixed) {
      // Several periods never repeat together: a fading memory of about 40 s instead.
      const keep = Math.exp(-dtReal / 40);
      past.length = 0;
      this.pastT *= keep;
      for (const sum of sums) for (let k = 0; k < N; k++) sum[k] *= keep;
    } else {
      if (!past.length && this.pastT > 0) {
        this.pastT = 0;
        for (const sum of sums) sum.fill(0);
      }
      past.push({ t: dtReal, a: acc.map((f) => f.slice()) });
    }
    this.pastT += dtReal;
    acc.forEach((f, n) => {
      const sum = sums[n];
      for (let k = 0; k < N; k++) sum[k] += f[k];
      f.fill(0);
    });
    while (past.length > 1 && this.pastT - past[0].t > this.khT - 0.5 * dtReal) {
      const old = past.shift()!;
      this.pastT -= old.t;
      old.a.forEach((f, n) => {
        const sum = sums[n];
        for (let k = 0; k < N; k++) sum[k] -= f[k];
      });
    }
    const [sx, sz, sm, sb, fx, fz] = sums;
    for (let k = 0; k < N; k++) {
      this.qwx[k] = sx[k] / this.pastT;
      this.qwz[k] = sz[k] / this.pastT;
      this.qm[k] = sm[k] / this.pastT;
      this.qb[k] = sb[k] / this.pastT;
    }
    const push = dt / this.pastT;
    this.advect(dt);
    // Forcing impulse onto interior faces.
    for (let j = 0; j < CNZ; j++)
      for (let i = 1; i < CNX; i++) {
        const f = j * NXF + i;
        if (hu[f] > 0) U[f] += 0.5 * push * (fx[j * CNX + i - 1] + fx[j * CNX + i]);
      }
    for (let j = 1; j < CNZ; j++)
      for (let i = 0; i < CNX; i++) {
        const f = j * CNX + i;
        if (hv[f] > 0) V[f] += 0.5 * push * (fz[(j - 1) * CNX + i] + fz[f]);
      }
    if (this.wind) {
      // Wind drag on the surface: rho_air / rho * Cd * W^2 over the depth.
      const { x, z } = this.wind;
      const drag = 1.9e-6 * Math.hypot(x, z) * dt;
      for (let f = 0; f < U.length; f++) if (hu[f] > 0) U[f] += (drag * x) / hu[f];
      for (let f = 0; f < V.length; f++) if (hv[f] > 0) V[f] += (drag * z) / hv[f];
    }
    // Eddy viscosity (explicit, sub-stepped) + implicit quadratic friction.
    const idx2 = 1 / (CDX * CDX);
    const idz2 = 1 / (SLICE_DZ * SLICE_DZ);
    const sub = Math.max(1, Math.ceil(dt / 0.3));
    const ds = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let j = 0; j < CNZ; j++) {
        const jp = Math.min(CNZ - 1, j + 1);
        const jm = Math.max(0, j - 1);
        for (let i = 1; i < CNX; i++) {
          const f = j * NXF + i;
          if (hu[f] <= 0) {
            U[f] = 0;
            continue;
          }
          const lap = (U[f - 1] + U[f + 1] - 2 * U[f]) * idx2 + (U[jp * NXF + i] + U[jm * NXF + i] - 2 * U[f]) * idz2;
          const c = 0.5 * (cf[j * CNX + i - 1] + cf[j * CNX + i]);
          U[f] = (U[f] + NU_EDDY * lap * ds) / (1 + (ds * c * Math.abs(U[f])) / hu[f]);
        }
        U[j * NXF + CNX] = 0;
      }
      for (let j = 0; j <= CNZ; j++) {
        const jp = Math.min(CNZ, j + 1);
        const jm = Math.max(0, j - 1);
        for (let i = 0; i < CNX; i++) {
          const f = j * CNX + i;
          if (hv[f] <= 0) {
            V[f] = 0;
            continue;
          }
          const il = i > 0 ? f - 1 : f;
          const ir = i < CNX - 1 ? f + 1 : f;
          const lap = (V[il] + V[ir] - 2 * V[f]) * idx2 + (V[jp * CNX + i] + V[jm * CNX + i] - 2 * V[f]) * idz2;
          const c = cf[Math.min(CNZ - 1, j) * CNX + i];
          V[f] = (V[f] + NU_EDDY * lap * ds) / (1 + (ds * c * Math.abs(V[f])) / hv[f]);
        }
      }
    }
    this.project();
    for (let j = 0; j < CNZ; j++)
      for (let i = 0; i < CNX; i++) {
        const k = j * CNX + i;
        if (this.h[k] <= 0) {
          this.uc[k] = 0;
          this.vc[k] = 0;
          continue;
        }
        this.uc[k] = 0.5 * (U[j * NXF + i] + U[j * NXF + i + 1]);
        this.vc[k] = 0.5 * (V[k] + V[k + CNX]);
      }
  }

  /** u . grad u, first-order upwind; dry neighbours do not drag. */
  private advect(dt: number): void {
    const { U, V, U0, V0, hu, hv } = this;
    const NXF = CNX + 1;
    let top = 0.1;
    for (let k = 0; k < U.length; k++) top = Math.max(top, Math.abs(U[k]) / CDX);
    for (let k = 0; k < V.length; k++) top = Math.max(top, Math.abs(V[k]) / SLICE_DZ);
    const sub = Math.max(1, Math.ceil(dt * top * 2.5));
    const ax = dt / sub / CDX;
    const az = dt / sub / SLICE_DZ;
    for (let s = 0; s < sub; s++) {
      U0.set(U);
      V0.set(V);
      for (let j = 0; j < CNZ; j++)
        for (let i = 1; i < CNX; i++) {
          const f = j * NXF + i;
          if (hu[f] <= 0) continue;
          const k = j * CNX + i;
          const u = U0[f];
          const v = 0.25 * (V0[k - 1] + V0[k] + V0[k - 1 + CNX] + V0[k + CNX]);
          const fx = u > 0 ? f - 1 : f + 1;
          const jz = v > 0 ? j - 1 : j + 1;
          const fz = jz < 0 || jz >= CNZ ? f : jz * NXF + i;
          const dx = hu[fx] > 0 ? u - U0[fx] : 0;
          const dz = hu[fz] > 0 ? u - U0[fz] : 0;
          U[f] = u - Math.abs(u) * ax * dx - Math.abs(v) * az * dz;
        }
      for (let j = 1; j < CNZ; j++)
        for (let i = 0; i < CNX; i++) {
          const f = j * CNX + i;
          if (hv[f] <= 0) continue;
          const g = j * NXF + i;
          const v = V0[f];
          const u = 0.25 * (U0[g] + U0[g + 1] + U0[g - NXF] + U0[g + 1 - NXF]);
          const fz = v > 0 ? f - CNX : f + CNX;
          const ix = u > 0 ? i - 1 : i + 1;
          const fx = ix < 0 || ix >= CNX ? f : j * CNX + ix;
          const dz = hv[fz] > 0 ? v - V0[fz] : 0;
          const dx = hv[fx] > 0 ? v - V0[fx] : 0;
          V[f] = v - Math.abs(v) * az * dz - Math.abs(u) * ax * dx;
        }
    }
  }

  /** Rigid-lid projection: div(h U + Qw) = 0 with P = 0 on open boundaries. */
  private project(): void {
    const { U, V, P, div, h, hu, hv, qwx, qwz } = this;
    const NXF = CNX + 1;
    for (let j = 0; j < CNZ; j++)
      for (let i = 0; i < CNX; i++) {
        const k = j * CNX + i;
        if (h[k] <= 0) {
          div[k] = 0;
          P[k] = 0;
          continue;
        }
        const fw = j * NXF + i;
        const qe = i < CNX - 1 && hu[fw + 1] > 0 ? hu[fw + 1] * U[fw + 1] + 0.5 * (qwx[k] + qwx[k + 1]) : 0;
        const qwv = hu[fw] > 0 ? hu[fw] * U[fw] + (i > 0 ? 0.5 * (qwx[k - 1] + qwx[k]) : qwx[k]) : 0;
        const fs = k;
        const fn = k + CNX;
        const qs = hv[fs] > 0 ? hv[fs] * V[fs] + (j > 0 ? 0.5 * (qwz[k - CNX] + qwz[k]) : qwz[k]) : 0;
        const qn = hv[fn] > 0 ? hv[fn] * V[fn] + (j < CNZ - 1 ? 0.5 * (qwz[k] + qwz[k + CNX]) : qwz[k]) : 0;
        div[k] = (qe - qwv) / CDX + (qn - qs) / SLICE_DZ;
      }
    const idx2 = 1 / (CDX * CDX);
    const idz2 = 1 / (SLICE_DZ * SLICE_DZ);
    const omega = 1.75;
    for (let it = 0; it < SOR_ITERS; it++) {
      for (let j = 0; j < CNZ; j++)
        for (let i = 0; i < CNX; i++) {
          const k = j * CNX + i;
          if (h[k] <= 0) continue;
          const fw = j * NXF + i;
          const ce = hu[fw + 1] * idx2;
          const cw = hu[fw] * idx2;
          const cs = hv[k] * idz2;
          const cn = hv[k + CNX] * idz2;
          // Neighbour pressure; outside the domain (open boundary) P = 0.
          const pe = i < CNX - 1 ? P[k + 1] : 0;
          const pw = i > 0 ? P[k - 1] : 0;
          const ps = j > 0 ? P[k - CNX] : 0;
          const pn = j < CNZ - 1 ? P[k + CNX] : 0;
          const diag = ce + cw + cs + cn;
          if (diag <= 0) continue;
          const pNew = (ce * pe + cw * pw + cs * ps + cn * pn - div[k]) / diag;
          P[k] += omega * (pNew - P[k]);
        }
    }
    for (let j = 0; j < CNZ; j++)
      for (let i = 0; i <= CNX; i++) {
        const f = j * NXF + i;
        if (hu[f] <= 0) continue;
        const pr = i < CNX ? P[j * CNX + i] : 0;
        const pl = i > 0 ? P[j * CNX + i - 1] : 0;
        U[f] -= (pr - pl) / CDX;
      }
    for (let j = 0; j <= CNZ; j++)
      for (let i = 0; i < CNX; i++) {
        const f = j * CNX + i;
        if (hv[f] <= 0) continue;
        const pn = j < CNZ ? P[j * CNX + i] : 0;
        const ps = j > 0 ? P[(j - 1) * CNX + i] : 0;
        V[f] -= (pn - ps) / SLICE_DZ;
      }
  }

  /**
   * Lagrangian current at (x, slice j) and relative height s (0 bed, 1
   * surface). Writes [ux, uz] into out; returns false on dry ground.
   */
  sample(x: number, j: number, s: number, out: number[]): boolean {
    const f = (x - CX0) / CDX - 0.5;
    let i = Math.floor(f);
    let t = f - i;
    if (i < 0) {
      i = 0;
      t = 0;
    }
    if (i >= CNX - 1) {
      i = CNX - 2;
      t = 1;
    }
    const jj = Math.min(CNZ - 1, Math.max(0, j));
    const k = jj * CNX + i;
    const ha = this.h[k];
    const hb = this.h[k + 1];
    const wa = ha > 0 ? 1 - t : 0;
    const wb = hb > 0 ? t : 0;
    const ws = wa + wb;
    if (ws <= 0) return false;
    const lerp = (arr: Float32Array) => (arr[k] * wa + arr[k + 1] * wb) / ws;
    const hh = Math.max(0.4, lerp(this.h));
    const qm = lerp(this.qm);
    const broken = qm > 1e-6 ? Math.min(1, lerp(this.qb) / qm) : 0;
    const k2 = Math.min(12, lerp(this.kh2));
    const prof = broken * 3 * s * s + ((1 - broken) * k2 * Math.cosh(k2 * s)) / Math.sinh(k2);
    out[0] = lerp(this.uc) + (lerp(this.qwx) / hh) * prof;
    out[1] = lerp(this.vc) + (lerp(this.qwz) / hh) * prof;
    return true;
  }

  /** Still-water depth at (x, slice j) from the grid. */
  depth(x: number, j: number): number {
    const i = Math.min(CNX - 1, Math.max(0, Math.floor((x - CX0) / CDX)));
    return this.h[Math.min(CNZ - 1, Math.max(0, j)) * CNX + i];
  }
}
