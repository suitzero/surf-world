/**
 * Wave Studio — instantaneous water velocity under the waves.
 *
 * currents.ts gives the wave-AVERAGED flow. What a surfer feels is the
 * back-and-forth on top of it: the water ahead of a wave is drawn seaward
 * and up the face into the crest, then thrown shoreward under it.
 *
 * It is read off the drawn surface, per slice, for a wave of permanent form
 * moving shoreward at speed c (so continuity holds column by column):
 *
 *   depth-mean   u = c eta / (h + eta)      (< 0 in the trough, > 0 at the crest)
 *   surface      w = -c d(eta)/dx           (> 0 on the face, ahead of the crest)
 *
 * eta is measured from the local mean level (moving average over about half
 * a wavelength). Vertical structure is linear theory: u ~ cosh(k h s),
 * w ~ sinh(k h s), s = 0 bed .. 1 surface. Under a thrown lip the column is
 * the water below the tube (the lip gets its own arrows, see overlay.ts).
 * Capped at u in [-0.6 c, c] and |w| < 0.8 c: linear theory overshoots at
 * the break point.
 */
import type { SurfaceBuilder } from './surface.ts';
import { NU, STRIDE } from './surface.ts';
import { LX } from './bathy.ts';
import type { WaveModel } from './waves.ts';
import { G, NS, crestSlope, waveNumber } from './waves.ts';

const X0 = -40;
const N = LX + 50 - X0; // 1 m bins

/** What depends only on the bed and the wave period, per slice. */
interface SliceStatic {
  h: Float32Array; // still-water depth
  kh: Float32Array;
  c0: Float32Array; // linear phase speed
  half: Uint8Array; // half-width (m) of the mean-level window
}

export class OrbitalField {
  /** Water column top (below any thrown lip) per 1 m bin, metres. */
  private lo = new Float32Array(N);
  private eta = new Float32Array(N);
  private sum = new Float64Array(N + 1);
  private c = new Float32Array(N);
  private st!: SliceStatic;
  private cache: (SliceStatic | undefined)[] = [];
  private cacheKey: [WaveModel['table'] | null, number] = [null, 0];
  /** Crest slope of the nearest wave (its travel direction). */
  private dir = new Float32Array(N);
  private slopes: Float64Array[] = [];
  private model!: WaveModel;

  /** Call once per frame before compute(). */
  begin(model: WaveModel): void {
    this.model = model;
    const T = model.swell.periodS;
    if (this.cacheKey[0] !== model.table || this.cacheKey[1] !== T) {
      this.cacheKey = [model.table, T];
      this.cache = [];
    }
    model.waves.forEach((w, i) => crestSlope(w, (this.slopes[i] ??= new Float64Array(NS))));
  }

  private statics(j: number): SliceStatic {
    const hit = this.cache[j];
    if (hit) return hit;
    const w = (2 * Math.PI) / this.model.swell.periodS;
    const s: SliceStatic = { h: new Float32Array(N), kh: new Float32Array(N), c0: new Float32Array(N), half: new Uint8Array(N) };
    for (let b = 0; b < N; b++) {
      const depth = Math.max(0, -this.model.table.bed(j, b + X0));
      const k = waveNumber(w, Math.max(depth, 0.2));
      s.h[b] = depth;
      s.kh[b] = Math.max(0.01, k * depth);
      s.c0[b] = Math.min(w / k, Math.sqrt(G * Math.max(depth, 0.3)));
      s.half[b] = Math.round(Math.min(32, Math.max(10, (0.25 * 2 * Math.PI) / k)));
    }
    return (this.cache[j] = s);
  }

  /** Read slice j of the current surface mesh. */
  compute(surface: SurfaceBuilder, j: number): void {
    const { lo, eta, sum, c, dir, model } = this;
    const { h, c0, half: halfs } = (this.st = this.statics(j));
    lo.fill(1e9);
    const d = surface.data;
    let xa = d[j * NU * STRIDE];
    let ya = d[j * NU * STRIDE + 1];
    for (let i = 1; i < NU; i++) {
      const o = (j * NU + i) * STRIDE;
      const xb = d[o];
      const yb = d[o + 1];
      const i0 = Math.max(0, Math.ceil(Math.min(xa, xb) - X0));
      const i1 = Math.min(N - 1, Math.floor(Math.max(xa, xb) - X0));
      for (let b = i0; b <= i1; b++) {
        const t = Math.abs(xb - xa) < 1e-6 ? 0 : (b + X0 - xa) / (xb - xa);
        const y = ya + (yb - ya) * t;
        if (y < lo[b]) lo[b] = y;
      }
      xa = xb;
      ya = yb;
    }
    sum[0] = 0;
    for (let b = 0; b < N; b++) {
      if (lo[b] > 1e8) lo[b] = 0;
      sum[b + 1] = sum[b] + lo[b];
    }
    for (let b = 0; b < N; b++) {
      c[b] = c0[b] * (1 + 0.25 * Math.min(1, lo[b] / Math.max(1, h[b])));
      const half = halfs[b];
      const a = Math.max(0, b - half);
      const z = Math.min(N, b + half + 1);
      eta[b] = lo[b] - (sum[z] - sum[a]) / (z - a);
      let best = Infinity;
      dir[b] = 0;
      for (let q = 0; q < model.waves.length; q++) {
        const wv = model.waves[q];
        if (wv.dead[j] || wv.H[j] < 0.15) continue;
        const dist = Math.abs(wv.xc[j] - (b + X0));
        if (dist < best) {
          best = dist;
          dir[b] = this.slopes[q][j];
        }
      }
    }
  }

  /** Height (m) of the top of the water column at x. */
  top(x: number): number {
    return this.lo[this.bin(x)];
  }

  /** Wave velocity (ux, uy, uz) at x and relative height s in the column. */
  sample(x: number, s: number, out: number[]): void {
    const b = Math.max(2, Math.min(N - 3, this.bin(x)));
    const c = this.c[b];
    const e = this.eta[b];
    const kh = this.st.kh[b];
    const sh = Math.sinh(Math.min(kh, 12));
    const mean = (c * e) / Math.max(0.3, this.st.h[b] + e);
    const u = Math.max(-0.6 * c, Math.min(c, (mean * kh * Math.cosh(Math.min(kh, 12) * s)) / sh));
    const slope = (this.lo[b + 2] - this.lo[b - 2]) / 4;
    const w = Math.max(-0.8 * c, Math.min(0.8 * c, -c * slope)) * (Math.sinh(Math.min(kh, 12) * s) / sh);
    const len = Math.sqrt(1 + this.dir[b] * this.dir[b]);
    out[0] = u / len;
    out[1] = w;
    out[2] = (-u * this.dir[b]) / len;
  }

  private bin(x: number): number {
    return Math.max(0, Math.min(N - 1, Math.round(x - X0)));
  }
}
