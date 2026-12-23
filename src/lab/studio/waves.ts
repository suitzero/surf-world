/**
 * Wave Studio — crest-line wave model.
 *
 * Instead of solving the free surface (Wave Lab / Particle Tank), each
 * incoming wave is a crest line x = xc(z) sampled on NS alongshore slices.
 * Per slice the crest carries an energy flux, a breaking stage and a
 * hollowness. Everything the eye uses to read a break comes from the
 * bathymetry under the crest:
 *
 *  - Propagation: crest moves normal to itself at the linear phase speed
 *    (amplitude-corrected near breaking), x_t = c * sqrt(1 + xc_z^2). Slower
 *    crests over shallow ground make the line bend -> refraction.
 *  - Height: energy flux A = H^2 cg cos(theta) conserved along x and
 *    carried alongshore along the rays (normal to the crest), so shoaling
 *    and focusing on a reef peak both come out of the same rule.
 *  - Break onset: H >= gamma d, gamma rising with bed slope (steep reefs
 *    hold a bigger wave before going), or a breaking neighbour plus
 *    H >= 0.85 gamma d (this is what makes the break PEEL along the crest).
 *  - Breaker type: Iribarren number xi = tan(beta)/sqrt(Hb/L0) at onset ->
 *    hollowness h = smoothstep(0.3, 1.1, xi): spilling (h~0) ... plunging
 *    barrel (h~1). See profile.ts for the shapes.
 *  - After the lip lands the wave is a bore: H relaxes to 0.55 d; if the
 *    water deepens again (inside a sandbar) the whitewater dies and the
 *    wave REFORMS as a smaller swell that can break again on the shore.
 *
 *  - Jetty: slices whose crest runs onto the rocks end there. Energy that
 *    travels toward the wall cannot pass, so it stacks up on the exposed
 *    side (the wedge) while the lee side is starved (the shadow); a
 *    diffusion term D ~ 0.05 c L stands in for diffraction and spreads both.
 *  - Pier: open piles, waves pass; a small energy loss under the deck.
 *
 * Fully deterministic for (params, seed).
 */
import { SeededRng } from '../../sim/prng.ts';
import type { Bathymetry } from './bathy.ts';
import { LX, LZ } from './bathy.ts';

export const NS = 128; // alongshore slices
export const MAX_WAVES = 14;
export const G = 9.81;

export interface SwellParams {
  heightM: number; // offshore (deep-water) wave height
  periodS: number;
  directionDeg: number; // + = crest reaches large z first, so waves travel toward -z
  sets: boolean; // group waves into sets
}

export interface WaveSummary {
  id: number;
  /** Mean cross-shore break position (m) and depth at onset (m). */
  breakX: number;
  breakDepth: number;
  breakHeight: number;
  xi: number;
  hollow: number;
  /** Peel speed toward -z / +z (m/s), NaN when the break did not peel that way. */
  peelLeft: number;
  peelRight: number;
  /** Peel angle (deg) per direction: atan(c / v_peel). ~0 = closeout. */
  angleLeft: number;
  angleRight: number;
  brokenFraction: number;
  /** Slice index of the first break (the peak) and where it broke. */
  peakSlice: number;
  peakX: number;
}

export interface Wave {
  id: number;
  alive: boolean;
  xc: Float64Array;
  A: Float64Array; // energy flux per unit alongshore width (H^2 cg cos)
  H: Float64Array;
  st: Float64Array; // 0 unbroken, 1..2 curling, 2..2.6 collapsing, >=2.6 bore
  q: Float64Array; // pre-break steepness 0..1 (shape only)
  hol: Float64Array;
  foam: Float64Array;
  c: Float64Array; // current crest speed (x-direction)
  Lloc: Float64Array; // local wavelength
  dead: Uint8Array;
  onsetT: Float64Array; // NaN until broken
  onsetX: Float64Array;
  onsetD: Float64Array;
  onsetH: Float64Array;
  onsetXi: Float64Array;
  justLanded: Uint8Array; // set for one step when st crosses 2
  summarized: boolean;
}

export const SLICE_DZ = LZ / NS;
export function sliceZ(j: number): number {
  return (j + 0.5) * SLICE_DZ;
}

/** Linear dispersion: wavenumber for angular frequency w at depth d (Fenton 1990 explicit approx). */
export function waveNumber(w: number, d: number): number {
  const dd = Math.max(d, 0.02);
  const k0d = (w * w * dd) / G;
  const kd = k0d / Math.pow(Math.tanh(Math.pow(k0d, 0.75)), 2 / 3);
  return kd / dd;
}

/** Crest slope dxc/dz; never differenced across a slice that has ended. */
export function crestSlope(w: Wave, out: Float64Array): void {
  for (let j = 0; j < NS; j++) {
    const jl = j > 0 && !w.dead[j - 1] ? j - 1 : j;
    const jr = j < NS - 1 && !w.dead[j + 1] ? j + 1 : j;
    const s = jr > jl ? (w.xc[jr] - w.xc[jl]) / ((jr - jl) * SLICE_DZ) : 0;
    out[j] = Math.max(-2.5, Math.min(2.5, s));
  }
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Cross-shore bed table per slice for fast lookup (0.5 m spacing, x from -80). */
export class BedTable {
  static readonly X0 = -80;
  static readonly DX = 0.5;
  readonly nx: number;
  readonly data: Float32Array;
  constructor(public bathy: Bathymetry) {
    this.nx = Math.ceil((LX + 20 - BedTable.X0) / BedTable.DX) + 1;
    this.data = new Float32Array(this.nx * NS);
    for (let j = 0; j < NS; j++) {
      const z = sliceZ(j);
      for (let i = 0; i < this.nx; i++) {
        const x = BedTable.X0 + i * BedTable.DX;
        this.data[j * this.nx + i] = bathy.bed(Math.max(0, x), z);
      }
    }
  }
  bed(j: number, x: number): number {
    const f = (x - BedTable.X0) / BedTable.DX;
    let i = Math.floor(f);
    if (i < 0) return this.data[j * this.nx];
    if (i >= this.nx - 1) return this.data[j * this.nx + this.nx - 1];
    const t = f - i;
    i += j * this.nx;
    return this.data[i] * (1 - t) + this.data[i + 1] * t;
  }
}

export class WaveModel {
  readonly waves: Wave[] = [];
  readonly table: BedTable;
  t = 0;
  private nextSpawn = 0;
  private waveCount = 0;
  private rng: SeededRng;
  readonly summaries: WaveSummary[] = [];
  /** Break onsets (x, z, hollow) since the last drain, for the break-zone map. */
  readonly onsets: number[] = [];
  /** Water thrown up by rocks / piles since the last drain: x, z, H triples. */
  readonly splashes: number[] = [];
  /** 1 on slices whose bed is the jetty mound (left out of the break readout). */
  readonly onRocks = new Uint8Array(NS);
  private pilesAt: number[][] = Array.from({ length: NS }, () => []);
  private tmp = new Float64Array(NS);
  private tmp2 = new Float64Array(NS + 1);

  constructor(
    public bathy: Bathymetry,
    public swell: SwellParams,
    seed = 7
  ) {
    this.table = new BedTable(bathy);
    this.rng = new SeededRng(seed);
    const st = bathy.structure;
    if (st) {
      for (let j = 0; j < NS; j++) if (Math.abs(sliceZ(j) - st.z) < st.footprint) this.onRocks[j] = 1;
      for (const p of st.piles) this.pilesAt[Math.min(NS - 1, Math.floor(p.z / SLICE_DZ))].push(p.x);
    }
  }

  private splash(x: number, z: number, H: number): void {
    if (this.splashes.length < 600) this.splashes.push(x, z, H);
  }

  private omega(): number {
    return (2 * Math.PI) / this.swell.periodS;
  }

  /** Offshore deep-water wavelength L0 = g T^2 / 2 pi. */
  L0(): number {
    return (G * this.swell.periodS ** 2) / (2 * Math.PI);
  }

  private setEnvelope(n: number): number {
    if (!this.swell.sets) return 1;
    // 9-wave cycle: 5-wave set building to the 3rd/4th wave, then a lull.
    const P = 9;
    const m = n % P;
    if (m < 5) return 0.75 + 0.3 * Math.sin((Math.PI * (m + 0.5)) / 5);
    return 0.5;
  }

  private spawn(): void {
    if (this.waves.filter((w) => w.alive).length >= MAX_WAVES) return;
    const n = this.waveCount++;
    const jitter = 1 + 0.12 * (this.rng.next() - 0.5);
    const H0 = this.swell.heightM * this.setEnvelope(n) * jitter;
    const th = (this.swell.directionDeg * Math.PI) / 180;
    const tanT = Math.tan(th);
    const w = this.omega();
    const mk = () => new Float64Array(NS);
    const wave: Wave = {
      id: n,
      alive: true,
      xc: mk(),
      A: mk(),
      H: mk(),
      st: mk(),
      q: mk(),
      hol: mk(),
      foam: mk(),
      c: mk(),
      Lloc: mk(),
      dead: new Uint8Array(NS),
      onsetT: mk().fill(NaN),
      onsetX: mk().fill(NaN),
      onsetD: mk().fill(NaN),
      onsetH: mk().fill(NaN),
      onsetXi: mk().fill(NaN),
      justLanded: new Uint8Array(NS),
      summarized: false,
    };
    const x0 = -30 - Math.abs(tanT) * LZ * 0.5;
    for (let j = 0; j < NS; j++) {
      wave.xc[j] = x0 + (sliceZ(j) - LZ / 2) * tanT;
      const d = -this.table.bed(j, wave.xc[j]);
      const k = waveNumber(w, d);
      const kd = k * d;
      const cg = (w / k) * 0.5 * (1 + (2 * kd) / Math.sinh(Math.min(2 * kd, 40)));
      wave.A[j] = H0 * H0 * cg * Math.cos(th);
      wave.H[j] = H0;
    }
    this.waves.push(wave);
  }

  step(dt: number): void {
    this.t += dt;
    if (this.t >= this.nextSpawn) {
      this.spawn();
      this.nextSpawn += this.swell.periodS;
    }
    const w = this.omega();
    const L0 = this.L0();
    for (const wave of this.waves) {
      if (!wave.alive) continue;
      this.stepWave(wave, dt, w, L0);
    }
    // Retire finished waves and summarize broken ones.
    for (const wave of this.waves) {
      if (!wave.alive) continue;
      let anyAlive = false;
      for (let j = 0; j < NS; j++) if (!wave.dead[j]) anyAlive = true;
      if (!anyAlive) {
        wave.alive = false;
      }
      if (!wave.summarized) {
        // Summarize once every live slice has either broken or died.
        let pending = false;
        let broken = 0;
        for (let j = 0; j < NS; j++) {
          if (this.onRocks[j]) continue;
          if (!Number.isNaN(wave.onsetT[j])) broken++;
          else if (!wave.dead[j] && wave.xc[j] < LX) pending = true;
        }
        if (!pending || !wave.alive) {
          wave.summarized = true;
          if (broken > 0) this.summaries.push(this.summarize(wave));
          if (this.summaries.length > 30) this.summaries.shift();
        }
      }
    }
    while (this.waves.length && !this.waves[0].alive) this.waves.shift();
  }

  private stepWave(wave: Wave, dt: number, w: number, L0: number): void {
    const { xc, A, H, st, hol, foam, c, dead } = wave;
    const T = this.swell.periodS;
    // Crest slope dxc/dz (central differences, one-sided at the ends).
    const slope = this.tmp;
    crestSlope(wave, slope);
    const structure = this.bathy.structure;
    for (let j = 0; j < NS; j++) {
      wave.justLanded[j] = 0;
      if (dead[j]) continue;
      const x = xc[j];
      const d = -this.table.bed(j, x);
      if (d < 0.05 || x > LX + 5) {
        if (this.onRocks[j] && H[j] > 0.3) this.splash(x, sliceZ(j), H[j]);
        dead[j] = 1;
        H[j] = 0;
        continue;
      }
      const k = waveNumber(w, d);
      const kd = k * d;
      const cLin = w / k;
      const cg = cLin * 0.5 * (1 + (2 * kd) / Math.sinh(Math.min(2 * kd, 40)));
      const sec = Math.sqrt(1 + slope[j] * slope[j]);
      wave.Lloc[j] = cLin * T;
      // Local bed slope seen by the wave over the last quarter wavelength.
      const back = Math.max(2, 0.25 * cLin * T);
      const tanB = Math.max(0, (-this.table.bed(j, x - back) - d) / back);
      const gamma = Math.min(1.3, 0.78 + 1.6 * tanB);
      if (st[j] < 1) {
        H[j] = Math.sqrt(Math.max(0, A[j]) / (cg / sec));
        const xi = tanB / Math.sqrt(Math.max(H[j], 0.05) / L0);
        hol[j] = smoothstep(0.3, 1.1, xi);
        const ratio = H[j] / (gamma * d);
        wave.q[j] = smoothstep(0.5, 1.0, ratio);
        const nb = Math.max(j > 0 ? st[j - 1] : 0, j < NS - 1 ? st[j + 1] : 0);
        if (H[j] > 0.12 && (ratio >= 1 || (nb >= 1.15 && ratio >= 0.93))) {
          st[j] = 1;
          wave.onsetT[j] = this.t;
          wave.onsetX[j] = x;
          wave.onsetD[j] = d;
          wave.onsetH[j] = H[j];
          wave.onsetXi[j] = xi;
          this.onsets.push(x, sliceZ(j), hol[j]);
        }
      } else if (st[j] < 2.6) {
        const h = hol[j];
        const tCurl = (1.0 + 1.5 * h) * 2 * Math.sqrt(Math.max(H[j], 0.2) / G);
        const prev = st[j];
        st[j] += dt / tCurl;
        if (prev < 2 && st[j] >= 2) wave.justLanded[j] = 1;
        // The roller/lip carries the energy; height starts to drop after impact.
        if (st[j] > 2) H[j] += (Math.min(H[j], 0.6 * d) - H[j]) * Math.min(1, dt / 0.9);
        foam[j] = Math.max(foam[j], h < 0.5 ? smoothstep(1, 1.5, st[j]) : smoothstep(1.85, 2.15, st[j]));
      } else {
        // Bore: relax toward 0.55 d; whitewater dies if the water deepens.
        const target = 0.55 * d;
        if (H[j] > target) H[j] += (target - H[j]) * Math.min(1, dt / 1.2);
        H[j] *= 1 - 0.015 * dt; // turbulent dissipation
        if (H[j] < 0.32 * d) {
          foam[j] -= dt / 3.5;
          if (foam[j] <= 0.15) {
            // Reform as an unbroken swell.
            foam[j] = 0;
            st[j] = 0;
            A[j] = H[j] * H[j] * (cg / sec);
            wave.q[j] = 0;
          }
        } else {
          foam[j] = Math.min(1, foam[j] + dt);
        }
        if (H[j] < 0.06) {
          dead[j] = 1;
          H[j] = 0;
        }
      }
      // Phase speed: linear, amplitude-corrected in shallow water / bores.
      const cAmp = Math.sqrt(G * (d + 0.5 * H[j]));
      c[j] = Math.min(Math.max(cLin, cAmp), cLin * 1.35 + 0.5);
      xc[j] += c[j] * sec * dt;
      if (structure?.kind === 'pier') {
        if (H[j] > 0.5) for (const px of this.pilesAt[j]) if (x < px && xc[j] >= px) this.splash(px, sliceZ(j), H[j] * 0.45);
        if (Math.abs(sliceZ(j) - structure.z) < 5 && x > structure.tipX) A[j] *= 1 - 0.0015 * c[j] * dt;
      }
    }
    // Alongshore coupling: ray transport of energy flux (upwind, conservative)
    // and a weak crest-line relaxation that keeps the crest continuous.
    // flux[j] is the flux through the interface between slice j-1 and j
    // (j = 0 and j = NS are open boundaries: zero-gradient ghost slices).
    const flux = this.tmp2;
    const vzAt = (j: number): number => {
      const s = slope[j];
      return (-c[j] * s) / Math.sqrt(1 + s * s);
    };
    const frozen = (j: number): boolean => dead[j] === 1 || st[j] >= 1;
    for (let j = 0; j <= NS; j++) {
      const a = j - 1;
      const b = j;
      if (a < 0 || b >= NS) {
        const e = a < 0 ? b : a;
        flux[j] = frozen(e) ? 0 : vzAt(e) * A[e];
        continue;
      }
      if (frozen(a) || frozen(b)) {
        flux[j] = 0;
        continue;
      }
      const vz = 0.5 * (vzAt(a) + vzAt(b));
      flux[j] = vz * (vz > 0 ? A[a] : A[b]);
    }
    const k = dt / SLICE_DZ;
    for (let j = 0; j < NS; j++) {
      if (frozen(j)) continue;
      A[j] = Math.max(0, A[j] - k * (flux[j + 1] - flux[j]));
    }
    if (structure?.kind === 'jetty') {
      // Diffraction stand-in, only once the crest has reached the tip.
      flux.fill(0);
      for (let j = 1; j < NS; j++) {
        if (frozen(j - 1) || frozen(j) || Math.max(xc[j - 1], xc[j]) < structure.tipX) continue;
        const D = 0.05 * c[j] * wave.Lloc[j];
        flux[j] = Math.min(0.24, (D * dt) / (SLICE_DZ * SLICE_DZ)) * (A[j] - A[j - 1]);
      }
      for (let j = 0; j < NS; j++) if (!frozen(j)) A[j] = Math.max(0, A[j] + flux[j + 1] - flux[j]);
    }
    for (let j = 1; j < NS - 1; j++) {
      // A crest cut by the rocks is two independent lines.
      const l = dead[j - 1] ? xc[j] : xc[j - 1];
      const r = dead[j + 1] ? xc[j] : xc[j + 1];
      slope[j] = l + r - 2 * xc[j];
    }
    for (let j = 1; j < NS - 1; j++) if (!dead[j]) xc[j] += 0.08 * slope[j];
  }

  /** Running summary of the youngest wave that has started breaking. */
  liveSummary(): WaveSummary | null {
    for (let w = this.waves.length - 1; w >= 0; w--) {
      const wave = this.waves[w];
      if (!wave.alive) continue;
      for (let j = 0; j < NS; j++) if (!Number.isNaN(wave.onsetT[j]) && !this.onRocks[j]) return this.summarize(wave);
    }
    return null;
  }

  /**
   * The most photogenic section right now: on the youngest breaking wave,
   * the curling slice furthest along its peel (where the barrel is open).
   * dir = +1 if that section is peeling toward +z, -1 toward -z.
   */
  activeCurl(): { x: number; z: number; H: number; dir: number; slope: number } | null {
    for (let w = this.waves.length - 1; w >= 0; w--) {
      const wave = this.waves[w];
      if (!wave.alive) continue;
      let first = Infinity;
      let peak = -1;
      for (let j = 0; j < NS; j++) {
        const t = wave.onsetT[j];
        if (!Number.isNaN(t) && t < first && !this.onRocks[j]) {
          first = t;
          peak = j;
        }
      }
      if (peak < 0) continue;
      let best = -1;
      let bestScore = -Infinity;
      for (let j = 0; j < NS; j++) {
        const st = wave.st[j];
        if (wave.dead[j] || this.onRocks[j] || st < 1.3 || st > 2.0) continue;
        const score = Math.abs(j - peak) + wave.H[j] * 2 + (j > peak ? 0.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = j;
        }
      }
      if (best < 0) continue;
      const jl = Math.max(0, best - 3);
      const jr = Math.min(NS - 1, best + 3);
      const slope = (wave.xc[jr] - wave.xc[jl]) / ((jr - jl) * SLICE_DZ);
      return { x: wave.xc[best], z: sliceZ(best), H: wave.H[best], dir: best >= peak ? 1 : -1, slope };
    }
    return null;
  }

  private summarize(wave: Wave): WaveSummary {
    let n = 0;
    let sx = 0;
    let sd = 0;
    let sh = 0;
    let sxi = 0;
    let shol = 0;
    let first = Infinity;
    let peak = 0;
    for (let j = 0; j < NS; j++) {
      if (Number.isNaN(wave.onsetT[j]) || this.onRocks[j]) continue;
      n++;
      sx += wave.onsetX[j];
      sd += wave.onsetD[j];
      sh = Math.max(sh, wave.onsetH[j]);
      sxi += wave.onsetXi[j];
      shol += wave.hol[j];
      if (wave.onsetT[j] < first) {
        first = wave.onsetT[j];
        peak = j;
      }
    }
    // Peel: local rate of the break point along the crest, measured over a
    // 7-slice window everywhere the crest broke (so several peaks on one
    // wave are each measured), then the median per direction. Angle uses
    // the local crest speed: alpha = atan(c / v_peel) (0 = closeout).
    const W = 3;
    const left: number[][] = [];
    const right: number[][] = [];
    for (let j = W; j < NS - W; j++) {
      const ta = wave.onsetT[j - W];
      const tb = wave.onsetT[j + W];
      if (Number.isNaN(ta) || Number.isNaN(tb) || Number.isNaN(wave.onsetT[j])) continue;
      if (this.onRocks[j - W] || this.onRocks[j] || this.onRocks[j + W]) continue;
      const dT = tb - ta;
      const v = Math.abs(dT) < 1e-9 ? Infinity : (2 * W * SLICE_DZ) / Math.abs(dT);
      const c = Math.max(0.5, wave.c[j]);
      const ang = Number.isFinite(v) ? (Math.atan(c / v) * 180) / Math.PI : 0;
      (dT >= 0 ? right : left).push([v, ang]);
    }
    const med = (arr: number[][], k: number): number => {
      if (arr.length < 4) return NaN;
      const v = arr.map((x) => x[k]).sort((p, q) => p - q);
      return v[v.length >> 1];
    };
    const vl = med(left, 0);
    const al = med(left, 1);
    const vr = med(right, 0);
    const ar = med(right, 1);
    return {
      id: wave.id,
      breakX: sx / n,
      breakDepth: sd / n,
      breakHeight: sh,
      xi: sxi / n,
      hollow: shol / n,
      peelLeft: vl,
      peelRight: vr,
      angleLeft: al,
      angleRight: ar,
      brokenFraction: n / NS,
      peakSlice: peak,
      peakX: wave.onsetX[peak],
    };
  }
}

export function breakerName(hollow: number): string {
  if (hollow < 0.25) return 'spilling';
  if (hollow < 0.6) return 'plunging (soft)';
  if (hollow < 0.9) return 'plunging';
  return 'plunging — hollow barrel';
}

export function peelVerdict(angle: number): string {
  if (Number.isNaN(angle)) return '—';
  if (angle < 15) return 'closeout';
  if (angle < 30) return 'fast / racy';
  if (angle < 50) return 'makeable, fast';
  if (angle < 70) return 'ideal peel';
  return 'slow, mushy shoulder';
}
