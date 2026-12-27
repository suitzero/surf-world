/**
 * Wave Studio — how the sand of a beach break moves over days and weeks.
 *
 * A wave takes ten seconds, a sandbar takes days, so the moving waves on
 * screen cannot carry the sand themselves. This is a second, much coarser
 * model that only knows averages, on a 2 x 3.125 m grid that wraps around
 * alongshore (the coast continues):
 *
 *  1. Waves: each swell is marched from sea to shore. Direction from the
 *     irrotationality of the wavenumber (refraction over bars), energy from
 *     its flux, lost where waves break (Thornton & Guza 1983). The breaking
 *     push lags the breaking by a roller length.
 *  2. Flow: steady, rigid lid, friction linear in the orbital velocity. One
 *     stream-function equation gives longshore current, undertow and rips.
 *  3. Sand, in two parts:
 *     - The average profile follows a rule, because small errors in the two
 *       opposing pushes (undertow out, peaky waves in) add up over weeks. The
 *       bar walks toward the depth where the present swell starts to break,
 *       fast in big surf and slowly in small surf (after Plant et al. 1999),
 *       and it is tall when waves are high for their period and absent when
 *       they are low and long: then the sand sits on the beach as a berm
 *       (Dean's number H/(ws T), Wright & Short 1984).
 *     - The pattern along the beach is not prescribed. Waves stir the sand,
 *       the mean flow carries it, humps slump. Water piled up behind a high
 *       spot returns through the next low one and digs it: rips cut
 *       themselves out of small random lumps, wander with the longshore
 *       current, and fill when the surf is too small to keep them open.
 *     The bed rises where more arrives than leaves; no sand is created.
 *
 * Rates are set by hand to observed orders of magnitude (a bar moves metres
 * to tens of metres a day in a storm, a few metres a day back). It is not
 * calibrated to any real beach.
 */
import { LZ } from './bathy.ts';
import type { Bathymetry } from './bathy.ts';
import { G, waveNumber } from './waves.ts';

export const SX = 2;
export const SNX = 141; // x = 0 .. 280 m
export const SNZ = 64;
export const SZ = LZ / SNZ;
const N = SNX * SNZ;

/** One swell as it enters at x = 0. */
export interface SandSwell {
  heightM: number;
  periodS: number;
  directionDeg: number; // + travels toward -z, as in SwellParams
}

export interface SandReport {
  /** Mean distance of the bar crest from the waterline (m) and depth on it (m); NaN without a bar. */
  barOut: number;
  barDepth: number;
  /** Mean waterline (m, cross-shore). */
  shore: number;
  /** Channels through the bar: alongshore position (m) and depth below the bar beside it (m). */
  rips: { z: number; dig: number }[];
}

export interface SandSnapshot {
  day: number;
  bed: Float32Array;
  barX: number;
  barA: number;
  berm: number;
}

export const TUNE = {
  gamma: 0.55,
  cf: 0.02,
  cur: 3e-5,
  slope: 2.5e-5,
  tall: 1.1,
  blur: 20,
};

const DRY = 0.12;

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function idx(i: number, k: number): number {
  return ((k + SNZ) % SNZ) * SNX + i;
}

/** k(depth) of one period, tabulated: the dispersion relation is too slow to solve per cell. */
class Dispersion {
  static readonly D = 0.05;
  private k = new Float64Array(420);
  readonly w: number;
  constructor(readonly T: number) {
    this.w = (2 * Math.PI) / T;
    for (let i = 0; i < this.k.length; i++) this.k[i] = waveNumber(this.w, Math.max(0.05, i * Dispersion.D));
  }
  at(d: number): number {
    const f = Math.min(this.k.length - 1.001, Math.max(1, d / Dispersion.D));
    const i = Math.floor(f);
    return this.k[i] + (this.k[i + 1] - this.k[i]) * (f - i);
  }
}

export class SandModel {
  /** Seabed (m, y up from mean sea level). */
  readonly bed = new Float64Array(N);
  /** The bed at day 0, same grid. */
  readonly start = new Float64Array(N);
  /** Days simulated. */
  day = 0;
  readonly h = new Float64Array(N);
  /** Rms height of all swells together. */
  readonly H = new Float64Array(N);
  readonly psi = new Float64Array(N);
  /** Mean flow of the water (m/s), without the wave drift. */
  readonly u = new Float64Array(N);
  readonly v = new Float64Array(N);
  readonly qx = new Float64Array(N);
  readonly qz = new Float64Array(N);
  private fx = new Float64Array(N);
  private fz = new Float64Array(N);
  private mx = new Float64Array(N);
  private mz = new Float64Array(N);
  private a = new Float64Array(N);
  private broken = new Float64Array(N);
  private g = new Float64Array(N);
  private kap = new Float64Array(N);
  private disp: Dispersion[] = [];
  /** The beach without its bar: monotone from sea to sand. */
  private base = new Float64Array(SNX);
  /** Mean bed (alongshore) at day 0 without the bar found in it. */
  private rest = new Float64Array(SNX);
  /** The bar: crest position (m) and height over the bare beach (m); berm height (m). */
  barX = 200;
  barA = 0;
  berm = 0;
  private shape = new Float64Array(SNX);
  private mean = new Float64Array(SNX);

  constructor(private terrain: Bathymetry) {
    const base = terrain;
    const at = (x: number, z: number) => base.bed(x, Math.min(LZ - 0.8, Math.max(0.8, z)));
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
    // Small random lumps: a perfectly even beach would never choose where to cut a rip.
    const lump = Array.from({ length: 9 }, (_, m) => [((m % 5) + 1) * ((2 * Math.PI) / LZ), rnd() * 6.28, 60 + 40 * rnd(), rnd() * 6.28]);
    for (let k = 0; k < SNZ; k++)
      for (let i = 0; i < SNX; i++) {
        const x = i * SX;
        const z = (k + 0.5) * SZ;
        // The two alongshore ends are blended into each other: the grid wraps.
        const e = Math.min(z, LZ - z);
        const mate = z < LZ / 2 ? LZ - e : e;
        const w = 0.5 * Math.max(0, 1 - e / 25);
        let y = at(x, z) * (1 - w) + at(x, mate) * w;
        const d = -y;
        if (d > 0.3 && d < 6) {
          let s = 0;
          for (const [kz, p, L, q] of lump) s += Math.sin(kz * z + p) * Math.sin((2 * Math.PI * x) / L + q);
          y += 0.03 * s * Math.min(1, d) * Math.min(1, 6 - d);
        }
        this.bed[k * SNX + i] = y;
      }
    this.start.set(this.bed);
    this.findBar();
  }

  /** Splits the mean profile into a bare beach and the bar standing on it. */
  private findBar(): void {
    const { bed, base, mean } = this;
    const col: number[] = [];
    for (let i = 0; i < SNX; i++) {
      col.length = 0;
      for (let k = 0; k < SNZ; k++) col.push(bed[k * SNX + i]);
      mean[i] = col.reduce((a, b) => a + b) / SNZ;
      base[i] = col.sort((a, b) => a - b)[SNZ >> 1];
    }
    for (let i = SNX - 2; i >= 0; i--) base[i] = Math.min(base[i], base[i + 1]);
    for (let p = 0; p < 12; p++) for (let i = 1; i < SNX - 1; i++) base[i] += 0.25 * (base[i - 1] + base[i + 1] - 2 * base[i]);
    let best = 0.12;
    this.barX = NaN;
    for (let i = 30; i < SNX; i++) {
      const y = mean[i] - base[i];
      if (base[i] < -0.8 && y > best) {
        best = y;
        this.barX = i * SX;
        this.barA = y;
      }
    }
    this.setShape();
    for (let i = 0; i < SNX; i++) this.rest[i] = mean[i] - this.shape[i];
  }

  /** Bar, the trough it was dug from, and the beach face that gave or took the rest. */
  private setShape(): void {
    const { shape, base } = this;
    shape.fill(0);
    let sh = SNX - 1;
    while (sh > 1 && base[sh] > 0) sh--;
    const shore = sh * SX;
    const hump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
    const add = (vol: number, f: (x: number) => number) => {
      let sum = 0;
      for (let i = 0; i < SNX; i++) sum += f(i * SX) * SX;
      if (sum > 0) for (let i = 0; i < SNX; i++) shape[i] += (vol * f(i * SX)) / sum;
    };
    if (this.barA > 0.01 && !Number.isNaN(this.barX)) {
      const room = Math.max(12, shore - this.barX);
      const w = Math.min(16, 0.3 * room + 5); // seaward half-width; the trough side is steeper
      const bar = (x: number) => this.barA * hump(x, this.barX, x < this.barX ? 1.5 * w : 0.8 * w);
      let v = 0;
      for (let i = 0; i < SNX; i++) {
        shape[i] += bar(i * SX);
        v += bar(i * SX) * SX;
      }
      add(-0.6 * v, (x) => hump(x, this.barX + 1.9 * w, 0.8 * w));
      add(-0.4 * v, (x) => hump(x, shore - 2, 13));
    }
    if (this.berm > 0.01) {
      const v = this.berm * 16;
      add(v, (x) => hump(x, shore + 4, 9));
      add(-v, (x) => hump(x, shore - 34, 20));
    }
  }

  /**
   * Where the bar wants to be under these waves: over the depth in which the
   * bigger waves start to break. Also how tall, and how fast it gets there.
   */
  goal(swells: SandSwell[], tide: number): { x: number; a: number; berm: number; rate: number; Hb: number; omega: number } {
    let H2 = 0;
    let T = 0;
    let flux = 0;
    const d0 = Math.max(2, tide - this.base[0]);
    for (const s of swells) {
      const w = (2 * Math.PI) / s.periodS;
      const kd = waveNumber(w, d0) * d0;
      const cg = ((w * d0) / kd) * 0.5 * (1 + (2 * kd) / Math.sinh(Math.min(40, 2 * kd)));
      const e = s.heightM ** 2;
      H2 += e;
      T += e * s.periodS;
      flux += e * cg * Math.cos((s.directionDeg * Math.PI) / 180);
    }
    if (H2 < 1e-4) return { x: this.barX, a: this.barA, berm: this.berm, rate: 0, Hb: 0, omega: 0 };
    T /= H2;
    const Hb = (flux * Math.sqrt(0.78 / G)) ** 0.4;
    const omega = Hb / (0.042 * T);
    let i = SNX - 1;
    while (i > 20 && tide - this.base[i] < 1.25 * Hb) i--;
    const grown = smooth(1.5, 3.6, omega);
    return {
      x: i * SX,
      a: grown * Math.min(1.15, 0.42 * Hb ** 0.8),
      berm: (1 - smooth(1.5, 3.2, omega)) * Math.min(0.9, 0.5 * Hb),
      rate: Math.min(0.6, 0.32 * (Hb / 3.4) ** 1.2),
      Hb,
      omega,
    };
  }

  /** Change of the bed since day 0 at a point of the studio (m). */
  change(x: number, z: number): number {
    const fx = Math.min(SNX - 1.001, Math.max(0, x / SX));
    const fz = z / SZ - 0.5;
    const i = Math.floor(fx);
    const k = Math.floor(fz);
    const [s, t] = [fx - i, fz - k];
    const c = (a: number, b: number) => {
      const n = idx(a, b);
      return worn * this.bed[n] + (1 - worn) * (this.bed[n] - this.start[n]);
    };
    // Edges sharper than this grid (a channel's walls) wear off in the first days.
    const worn = 1 - Math.exp(-this.day / 2);
    const y = (c(i, k) * (1 - s) + c(i + 1, k) * s) * (1 - t) + (c(i, k + 1) * (1 - s) + c(i + 1, k + 1) * s) * t;
    return y - worn * this.terrain.bed(x, z);
  }

  /** Average waves over the present bed. */
  private waves(swells: SandSwell[], tide: number): void {
    const { h, H, fx, fz, mx, mz, a, broken } = this;
    for (let n = 0; n < N; n++) h[n] = tide - this.bed[n];
    const live = swells.filter((s) => s.heightM > 0.02);
    this.disp = live.map((s) => this.disp.find((d) => d.T === s.periodS) ?? new Dispersion(s.periodS));
    const M = live.length;
    // Per swell and row: alongshore wavenumber and cross-shore energy flux.
    const ky = live.map((s, m) => {
      const th = (-s.directionDeg * Math.PI) / 180;
      const row = new Float64Array(SNZ);
      for (let k = 0; k < SNZ; k++) row[k] = this.disp[m].at(h[idx(0, k)]) * Math.sin(th);
      return row;
    });
    const F = live.map(() => new Float64Array(SNZ));
    const kx = new Float64Array(SNZ);
    const tmp = new Float64Array(SNZ);
    const roll = new Float64Array(SNZ);
    const Dt = new Float64Array(SNZ);
    const cgx = live.map(() => new Float64Array(SNZ));
    const tan = live.map(() => new Float64Array(SNZ));
    for (let i = 0; i < SNX; i++) {
      for (let k = 0; k < SNZ; k++) {
        const n = idx(i, k);
        fx[n] = fz[n] = mx[n] = mz[n] = a[n] = H[n] = broken[n] = 0;
      }
      let E: number[] | null = null;
      for (let k = 0; k < SNZ; k++) {
        const n = idx(i, k);
        const d = h[n];
        if (d < DRY) {
          for (let m = 0; m < M; m++) F[m][k] = 0;
          roll[k] = 0;
          continue;
        }
        let e = 0;
        let ex = 0;
        let ez = 0;
        let u2 = 0;
        let mass = 0;
        let mzs = 0;
        let fr = 0;
        let cs = 0;
        E = [];
        for (let m = 0; m < M; m++) {
          const disp = this.disp[m];
          const kk = disp.at(d);
          ky[m][k] = Math.max(-0.92 * kk, Math.min(0.92 * kk, ky[m][k]));
          const sin = ky[m][k] / kk;
          const cos = Math.sqrt(1 - sin * sin);
          const kd = kk * d;
          const c = disp.w / kk;
          const cg = 0.5 * c * (1 + (2 * kd) / Math.sinh(Math.min(2 * kd, 40)));
          if (i === 0) F[m][k] = ((G * live[m].heightM ** 2) / 16) * cg * cos; // Hs^2 / 2 = Hrms^2
          cgx[m][k] = cg * cos;
          tan[m][k] = sin / cos;
          const Em = F[m][k] / (cg * cos);
          E.push(Em);
          e += Em;
          ex += Em * cos;
          ez += Em * sin;
          const Hm = Math.sqrt((8 * Em) / G);
          const am = (Math.PI * Hm) / (live[m].periodS * Math.sinh(Math.min(kd, 20)));
          u2 += am * am;
          mass += (Em / c) * cos;
          mzs += (Em / c) * sin;
          fr += Em / live[m].periodS;
          cs += Em * c;
        }
        if (e <= 1e-9) {
          Dt[k] = 0;
          continue;
        }
        const c = cs / e;
        const Hr = Math.sqrt((8 * e) / G);
        const x = Hr / (TUNE.gamma * d);
        const share = 1 - (1 + x * x) ** -2.5;
        let D = ((3 * Math.sqrt(Math.PI)) / 16) * (fr / e) * G * (Hr ** 5 / (TUNE.gamma ** 2 * d ** 3)) * share;
        D = Math.min(D, (0.35 * e * c) / SX);
        Dt[k] = D / e;
        const len = 4 + 2.5 * d;
        roll[k] += (D - roll[k]) * Math.min(1, SX / len);
        const [ux, uz] = [ex / e, ez / e];
        fx[n] = (roll[k] / c) * ux;
        fz[n] = (roll[k] / c) * uz;
        mx[n] = mass + roll[k] * ux;
        mz[n] = mzs + roll[k] * uz;
        H[n] = Hr;
        a[n] = Math.sqrt(u2);
        broken[n] = Math.min(1, x * x * x);
      }
      if (!E || i === SNX - 1) {
        if (!E) {
          for (let n = i + 1; n < SNX; n++)
            for (let k = 0; k < SNZ; k++) {
              const q = idx(n, k);
              fx[q] = fz[q] = mx[q] = mz[q] = a[q] = H[q] = broken[q] = 0;
            }
          break;
        }
        continue;
      }
      // March to the next row.
      for (let m = 0; m < M; m++) {
        const disp = this.disp[m];
        const [f, y, t, cx] = [F[m], ky[m], tan[m], cgx[m]];
        for (let k = 0; k < SNZ; k++) {
          const kk = disp.at(Math.max(DRY, h[idx(i, k)]));
          kx[k] = Math.sqrt(Math.max(kk * kk - y[k] * y[k], 0.01 * kk * kk));
        }
        for (let k = 0; k < SNZ; k++) {
          const [p, q] = [(k + 1) % SNZ, (k + SNZ - 1) % SNZ];
          tmp[k] = y[k] + (SX * (kx[p] - kx[q])) / (2 * SZ) + 0.12 * (y[p] + y[q] - 2 * y[k]);
        }
        y.set(tmp);
        const side = (k: number) => {
          const p = (k + 1) % SNZ;
          const s = Math.max(-1.3, Math.min(1.3, 0.5 * (t[k] + t[p])));
          // Directional spread, as much of it as one explicit step can take beside the slant.
          const spread = Math.min(0.7, 0.45 * (SZ / SX - Math.abs(s)));
          return s * (s > 0 ? f[k] : f[p]) - spread * (f[p] - f[k]);
        };
        for (let k = 0; k < SNZ; k++) {
          const loss = cx[k] > 0 ? (Dt[k] * SX) / cx[k] : 0;
          tmp[k] = Math.max(0, f[k] - (SX / SZ) * (side(k) - side((k + SNZ - 1) % SNZ)) * 0.999) * Math.exp(-loss);
        }
        f.set(tmp);
      }
    }
  }

  /** Mean flow: curl of the momentum balance, solved for the stream function. */
  private flow(iters: number): void {
    const { h, a, g, psi, fx, fz, mx, mz, u, v } = this;
    const wet = (n: number) => h[n] >= DRY;
    for (let n = 0; n < N; n++) g[n] = wet(n) ? (TUNE.cf * (a[n] + 0.15 + 0.7 * Math.hypot(u[n], v[n]))) / (h[n] * h[n]) : 0;
    const ax = 1 / (SX * SX);
    const az = 1 / (SZ * SZ);
    // Right-hand side, reused storage.
    const rhs = this.kap;
    const px = (n: number) => (wet(n) ? fx[n] / h[n] + g[n] * mx[n] : 0);
    const pz = (n: number) => (wet(n) ? fz[n] / h[n] + g[n] * mz[n] : 0);
    for (let k = 0; k < SNZ; k++)
      for (let i = 0; i < SNX; i++) {
        const n = k * SNX + i;
        if (!wet(n)) {
          psi[n] = rhs[n] = 0;
          continue;
        }
        const [e, w] = [idx(Math.min(SNX - 1, i + 1), k), idx(Math.max(0, i - 1), k)];
        const [p, q] = [idx(i, k + 1), idx(i, k - 1)];
        const [pp, pq] = [wet(p) ? px(p) : px(n), wet(q) ? px(q) : px(n)];
        const [pe, pw] = [wet(e) ? pz(e) : pz(n), wet(w) ? pz(w) : pz(n)];
        rhs[n] = (pp - pq) / (2 * SZ) - (pe - pw) / (2 * SX);
      }
    // Eddies and the spread of real wave directions blur the push alongshore.
    const row = new Float64Array(SNZ);
    for (let p = 0; p < TUNE.blur; p++)
      for (let i = 0; i < SNX; i++) {
        for (let k = 0; k < SNZ; k++) row[k] = rhs[k * SNX + i];
        for (let k = 0; k < SNZ; k++) rhs[k * SNX + i] = 0.5 * row[k] + 0.25 * (row[(k + 1) % SNZ] + row[(k + SNZ - 1) % SNZ]);
      }
    for (let it = 0; it < iters; it++)
      for (let k = 0; k < SNZ; k++) {
        const up = ((k + 1) % SNZ) * SNX;
        const dn = ((k + SNZ - 1) % SNZ) * SNX;
        for (let i = 0; i < SNX - 1; i++) {
          const n = k * SNX + i;
          if (g[n] === 0) continue;
          const face = (b: number) => 0.5 * (g[n] + (g[b] || g[n]));
          const ce = face(n + 1) * ax;
          const cw = i > 0 ? face(n - 1) * ax : 0; // open sea: no flow along it
          const cp = face(up + i) * az;
          const cq = face(dn + i) * az;
          const now = (ce * psi[n + 1] + (i > 0 ? cw * psi[n - 1] : 0) + cp * psi[up + i] + cq * psi[dn + i] - rhs[n]) / (ce + cw + cp + cq);
          psi[n] += 1.8 * (now - psi[n]);
        }
      }
    for (let k = 0; k < SNZ; k++)
      for (let i = 0; i < SNX; i++) {
        const n = k * SNX + i;
        if (!wet(n)) {
          u[n] = v[n] = 0;
          continue;
        }
        const qx = (psi[idx(i, k + 1)] - psi[idx(i, k - 1)]) / (2 * SZ);
        const qz = -(psi[idx(Math.min(SNX - 1, i + 1), k)] - psi[idx(Math.max(0, i - 1), k)]) / (2 * SX);
        const d = Math.max(0.35, h[n]);
        // Turbulence keeps real surf-zone currents near or below 1.5 m/s.
        const [uu, vv] = [(qx - mx[n]) / d, (qz - mz[n]) / d];
        const cap = 1 / Math.sqrt(1 + (uu * uu + vv * vv) / 2.25);
        u[n] = uu * cap;
        v[n] = vv * cap;
      }
  }

  /** One step; returns the days it covered (at most maxDays). */
  step(swells: SandSwell[], tide: number, maxDays = 0.25): number {
    this.waves(swells, tide);
    this.flow(this.day === 0 ? 300 : 25);
    const { h, a, broken, u, v, qx, qz, kap, bed, mean, rest, shape } = this;
    let kmax = 1e-9;
    for (let n = 0; n < N; n++) {
      if (h[n] < DRY) {
        qx[n] = qz[n] = kap[n] = 0;
        continue;
      }
      const s = a[n] * a[n] * (a[n] + 0.5 * Math.hypot(u[n], v[n])) * Math.min(1, Math.max(0, (h[n] - 0.3) / 0.9));
      const c = TUNE.cur * s * (0.35 + 0.65 * broken[n]);
      qx[n] = c * u[n];
      qz[n] = c * v[n];
      kap[n] = TUNE.slope * s;
      kmax = Math.max(kmax, kap[n]);
    }
    mean.fill(0);
    for (let n = 0; n < N; n++) mean[n % SNX] += bed[n] / SNZ;
    let dt = Math.min(maxDays * 86400, (0.2 * SX * SX) / kmax);
    const dz = this.fx; // scratch
    const dry = (n: number) => h[n] < DRY;
    let top = 1e-9;
    const avg = new Float64Array(SNX);
    for (let k = 0; k < SNZ; k++)
      for (let i = 0; i < SNX; i++) {
        const n = k * SNX + i;
        const e = i < SNX - 1 ? this.face(n, n + 1, qx, SX, dry) : 0;
        const w = i > 0 ? this.face(n - 1, n, qx, SX, dry) : 0;
        const p = this.face(n, idx(i, k + 1), qz, SZ, dry);
        const q = this.face(idx(i, k - 1), n, qz, SZ, dry);
        dz[n] = -((e - w) / SX + (p - q) / SZ);
        avg[i] += dz[n] / SNZ;
      }
    // Only the part that differs along the beach; the average has its own rule.
    for (let n = 0; n < N; n++) {
      dz[n] -= avg[n % SNX];
      top = Math.max(top, Math.abs(dz[n]));
    }
    dt = Math.min(dt, 0.12 / top);
    const days = dt / 86400;
    const to = this.goal(swells, tide);
    if (Number.isNaN(this.barX)) this.barX = to.x;
    const k = 1 - Math.exp(-to.rate * days);
    this.barX += (to.x - this.barX) * k;
    this.barA += (to.a - this.barA) * k;
    this.berm += (to.berm - this.berm) * k;
    this.setShape();
    const m = 1 - Math.exp(-days / 0.4);
    // Small surf pushes sand into the holes; a saturated storm surf zone planes
    // the bumps off; and no bump outgrows the water it was dug from.
    const heal = 0.02 + 0.07 * (1 - smooth(2, 3.5, to.omega)) + 0.25 * smooth(6, 9, to.omega);
    avg.fill(0);
    for (let n = 0; n < N; n++) {
      const p = bed[n] - mean[n % SNX];
      // (dz is done with: it now holds the whole change of the pattern.)
      // The swash combs the waterline straight within a day or so.
      const comb = 1.5 * (1 - smooth(0.3, 1.3, h[n]));
      dz[n] = dz[n] * dt - p * Math.min(0.5, (heal + comb + 0.5 * (p / TUNE.tall) ** 4) * days);
      avg[n % SNX] += dz[n] / SNZ;
    }
    for (let n = 0; n < N; n++) {
      const i = n % SNX;
      bed[n] += dz[n] - avg[i] + (rest[i] + shape[i] - mean[i]) * m;
    }
    this.slump();
    this.day += days;
    return days;
  }

  private face(a: number, b: number, q: Float64Array, d: number, dry: (n: number) => boolean): number {
    if (dry(a) || dry(b)) return 0;
    const lean = d === SX ? (this.mean[b % SNX] - this.mean[a % SNX]) / d : 0;
    const drop = (this.bed[b] - this.bed[a]) / d - lean;
    return 0.5 * (q[a] + q[b]) - 0.5 * (this.kap[a] + this.kap[b]) * drop;
  }

  /** Sand cannot stand steeper than about 1 : 4 under breaking waves; the dry beach caves in. */
  private slump(): void {
    const { bed } = this;
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < SNZ; k++)
        for (let i = 0; i < SNX - 1; i++) {
          const n = k * SNX + i;
          const over = bed[n + 1] - bed[n];
          const lim = 0.25 * SX;
          if (Math.abs(over) > lim) {
            const m = 0.5 * (Math.abs(over) - lim) * Math.sign(over);
            bed[n + 1] -= m;
            bed[n] += m;
          }
        }
  }

  /**
   * Sand passing along the shore (m3 per day, + toward +z): the engineers' rule
   * of thumb (CERC formula, K = 0.39), good to a factor of a few.
   */
  drift(swells: SandSwell[], tide: number): number {
    let sum = 0;
    for (const s of swells) {
      if (s.heightM < 0.05) continue;
      const { Hb } = this.goal([s], tide);
      const d0 = Math.max(2, tide - this.base[0]);
      const w = (2 * Math.PI) / s.periodS;
      const c = w / waveNumber(w, d0);
      const cb = Math.min(c, Math.sqrt((G * Hb) / 0.78));
      const th = Math.asin((Math.sin((s.directionDeg * Math.PI) / 180) * cb) / c);
      sum -= (0.39 * Math.sqrt(G / 0.78) * Hb ** 2.5 * Math.sin(2 * th)) / (16 * 1.65 * 0.6);
    }
    return sum * 86400;
  }

  /** Everything needed to return to this day. */
  snapshot(): SandSnapshot {
    return { day: this.day, bed: Float32Array.from(this.bed), barX: this.barX, barA: this.barA, berm: this.berm };
  }

  restore(s: SandSnapshot): void {
    this.bed.set(s.bed);
    this.day = s.day;
    this.barX = s.barX;
    this.barA = s.barA;
    this.berm = s.berm;
  }

  report(tide: number): SandReport {
    const { bed } = this;
    let shore = 0;
    const crest = new Float64Array(SNZ).fill(NaN);
    const crestD = new Float64Array(SNZ);
    for (let k = 0; k < SNZ; k++) {
      let s = 0;
      while (s < SNX - 1 && bed[k * SNX + s] < tide) s++;
      shore += (s * SX) / SNZ;
      // The outermost hump with a trough of 15 cm or more behind it.
      let best = 0;
      let low = Infinity;
      for (let i = s; i > 20; i--) {
        const y = bed[k * SNX + i];
        low = Math.min(low, y);
        if (y - low > Math.max(0.15, best) && y < tide - 0.3) {
          best = y - low;
          crest[k] = i * SX;
          crestD[k] = tide - y;
        }
      }
    }
    const has = [...crest.keys()].filter((k) => !Number.isNaN(crest[k]));
    const mean = (f: (k: number) => number) => has.reduce((s, k) => s + f(k), 0) / has.length;
    const barX = has.length >= SNZ / 5 ? mean((k) => crest[k]) : NaN;
    // Along the bar line: where the bed dips well below its neighbours.
    const rips: SandReport['rips'] = [];
    if (!Number.isNaN(barX)) {
      const i0 = Math.round((barX - 8) / SX);
      const line = Float64Array.from({ length: SNZ }, (_, k) => {
        let top = -99;
        for (let i = i0; i <= i0 + 8; i++) top = Math.max(top, bed[k * SNX + i]);
        return top;
      });
      const W = 10;
      for (let k = 0; k < SNZ; k++) {
        let low = true;
        for (let e = -W; e <= W; e++) if (line[(k + e + SNZ) % SNZ] < line[k] || (e < 0 && line[(k + e + SNZ) % SNZ] === line[k])) low = false;
        if (!low) continue;
        let [l, r] = [-99, -99];
        for (let e = 1; e <= 20; e++) {
          l = Math.max(l, line[(k - e + SNZ) % SNZ]);
          r = Math.max(r, line[(k + e) % SNZ]);
        }
        const dig = Math.min(l, r) - line[k];
        if (dig > 0.3) rips.push({ z: (k + 0.5) * SZ, dig });
      }
    }
    return { barOut: shore - barX, barDepth: has.length ? mean((k) => crestD[k]) : NaN, shore, rips };
  }
}
