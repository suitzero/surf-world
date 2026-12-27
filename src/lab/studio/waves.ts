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
 *  - Jetty: slices whose crest runs onto the rocks end there and the lee
 *    side is starved (the shadow); a diffusion term D ~ 0.05 c L stands in
 *    for diffraction.
 *  - Reflection: energy that reaches the wall leaves the incident wave and
 *    K^2 of it feeds a second crest line, tied to the incident crest at the
 *    wall and travelling away from it (mirror angle). It is an ordinary wave
 *    after that (refracts, shoals, breaks). Where it crosses an incoming
 *    crest the heights add (`boost`), so the peak breaks earlier and bigger:
 *    the wedge.
 *  - Pier: open piles, waves pass; a small energy loss under the deck.
 *
 *  - Several swells at once: each is its own train of crests with its own
 *    period and angle. Where a crest rides over another swell's crest the water
 *    is higher, so it reaches the breaking limit earlier (`cross`): peaks.
 *  - Wind: blowing out to sea it holds the crest up (breaks in shallower water,
 *    more hollow), blowing in it pushes the crest over early (Douglass 1990).
 *
 * Fully deterministic for (params, seed).
 */
import { SeededRng } from '../../sim/prng.ts';
import type { Bathymetry } from './bathy.ts';
import { LX, LZ } from './bathy.ts';

export const NS = 128; // alongshore slices
export const MAX_WAVES = 14;
export const G = 9.81;

/** One swell where it enters the strip (about 10 m deep). */
export interface Train {
  heightM: number;
  periodS: number;
  directionDeg: number; // + = waves travel toward -z
}

export interface SwellParams {
  heightM: number; // offshore (deep-water) wave height
  periodS: number;
  directionDeg: number; // + = crest reaches large z first, so waves travel toward -z
  sets: boolean; // group waves into sets
  /** Exact offshore height of each wave in turn (the last one repeats); overrides heightM and sets. */
  heights?: number[];
  /** More swells running at the same time. */
  others?: Train[];
  /** Where the wind blows to (m/s): x + = onto the beach. */
  wind?: { x: number; z: number };
}

export interface WaveSummary {
  id: number;
  /** Which swell it belongs to (0 = the main one). */
  train: number;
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
  train: number;
  /** Period (s) it was born with. */
  T: number;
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
  /** Bounced off a structure (drawn as a hump, left out of the readout). */
  reflected: boolean;
  /** Extra height where reflected waves cross this crest (m). */
  boost: Float64Array;
  /** Water level of the other swells under this crest (m). */
  cross: Float64Array;
  /** Reflected waves fed by this one at the wall, per side (-z, +z). */
  echo: [Wave | null, Wave | null];
}

/** Cross-shore shape of a reflected hump: 1 at its crest. */
export function pulse(dx: number, L: number): number {
  const w = Math.min(9, Math.max(3, 0.09 * L));
  const s = 1 / Math.cosh(Math.max(-20, Math.min(20, dx / w)));
  return s * s;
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

/** Height a wave can hold, as a share of the depth: steeper ground lets it wait longer. */
export function breakLimit(tanB: number): number {
  return Math.min(1.3, 0.78 + 1.6 * tanB);
}

/** Wind on the crest: offshore wind lets it stand in shallower water, onshore wind tips it early. */
export function windHold(blow: number, c: number): number {
  return Math.min(1.2, Math.max(0.82, 1 - (0.12 * blow) / Math.max(3, c)));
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
  table: BedTable;
  t = 0;
  private nextSpawn = [0];
  private counts = [0];
  private waveCount = 0;
  private rng: SeededRng;
  readonly summaries: WaveSummary[] = [];
  /** Break onsets (x, z, hollow) since the last drain, for the break-zone map. */
  readonly onsets: number[] = [];
  /** Water thrown up by rocks / piles since the last drain: x, z, H triples. */
  readonly splashes: number[] = [];
  /** 1 on slices whose bed is the jetty mound (left out of the break readout). */
  readonly onRocks = new Uint8Array(NS);
  /** Open-water slice next to the wall, on the -z and +z side. */
  private wallSlice: [number, number] = [-1, -1];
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
      if (st.footprint > 0) this.wallSlice = [this.onRocks.indexOf(1) - 1, this.onRocks.lastIndexOf(1) + 1];
      for (const p of st.piles) this.pilesAt[Math.min(NS - 1, Math.floor(p.z / SLICE_DZ))].push(p.x);
    }
  }

  /** A new seabed under the waves that are already running (tide, moved sand). */
  setBathymetry(bathy: Bathymetry): void {
    this.bathy = bathy;
    this.table = new BedTable(bathy);
  }

  /** The swell that brings the most power: the one to watch. */
  lead(): number {
    let best = this.swell.heightM ** 2 * this.swell.periodS;
    let p = 0;
    this.swell.others?.forEach((o, i) => {
      const e = o.heightM ** 2 * o.periodS;
      if (e > best) {
        best = e;
        p = i + 1;
      }
    });
    return p;
  }

  /** Latest finished wave of the leading swell (any swell if it has none yet). */
  latest(): WaveSummary | undefined {
    const p = this.lead();
    for (let i = this.summaries.length - 1; i >= 0; i--) if (this.summaries[i].train === p) return this.summaries[i];
    return this.summaries[this.summaries.length - 1];
  }

  private splash(x: number, z: number, H: number): void {
    if (this.splashes.length < 600) this.splashes.push(x, z, H);
  }

  private setEnvelope(n: number): number {
    if (!this.swell.sets) return 1;
    // 9-wave cycle: 5-wave set building to the 3rd/4th wave, then a lull.
    const P = 9;
    const m = n % P;
    if (m < 5) return 0.75 + 0.3 * Math.sin((Math.PI * (m + 0.5)) / 5);
    return 0.5;
  }

  private blank(id: number, train: number, T: number): Wave {
    const mk = () => new Float64Array(NS);
    return {
      id,
      train,
      T,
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
      reflected: false,
      boost: mk(),
      cross: mk(),
      echo: [null, null],
    };
  }

  private spawn(p: number): void {
    const s = p ? this.swell.others![p - 1] : this.swell;
    if (p && s.heightM < 0.05) return;
    if (this.waves.filter((w) => w.alive && !w.reflected && w.train === p).length >= MAX_WAVES) return;
    const n = this.counts[p]++;
    const jitter = 1 + 0.12 * (this.rng.next() - 0.5);
    const list = p ? undefined : this.swell.heights;
    // The swells' sets do not arrive in step.
    const H0 = list?.length ? list[Math.min(n, list.length - 1)] : s.heightM * this.setEnvelope(n + 4 * p) * jitter;
    const th = (s.directionDeg * Math.PI) / 180;
    const tanT = Math.tan(th);
    const w = (2 * Math.PI) / s.periodS;
    const wave = this.blank(this.waveCount++, p, s.periodS);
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
    const others = this.swell.others ?? [];
    for (let p = 0; p <= others.length; p++) {
      const T = p ? others[p - 1].periodS : this.swell.periodS;
      if (p >= this.nextSpawn.length) {
        this.nextSpawn.push(this.t + 0.37 * T);
        this.counts.push(0);
      }
      if (this.t >= this.nextSpawn[p]) {
        this.spawn(p);
        // A swell that comes back after a pause starts fresh.
        this.nextSpawn[p] = Math.max(this.nextSpawn[p] + T, this.t - T);
      }
    }
    if (this.mixed()) this.addCross();
    for (const wave of this.waves) {
      if (!wave.alive) continue;
      this.stepWave(wave, dt, (2 * Math.PI) / wave.T);
    }
    if (this.bathy.structure?.reflect) {
      for (const wave of [...this.waves]) if (wave.alive && !wave.reflected) this.reflect(wave, dt, (2 * Math.PI) / wave.T);
      this.addBoost(dt);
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
    for (let i = this.waves.length - 1; i >= 0; i--) if (!this.waves[i].alive) this.waves.splice(i, 1);
  }

  /** Feed the reflected crest from the energy this wave brings to the wall. */
  private reflect(wave: Wave, dt: number, w: number): void {
    const L0 = (G * wave.T ** 2) / (2 * Math.PI);
    const st = this.bathy.structure!;
    const { a, b, tan } = st.reflect!;
    for (const side of [0, 1] as const) {
      const out = side ? 1 : -1; // away from the wall
      const j0 = this.wallSlice[side];
      if (j0 < 1 || j0 > NS - 2 || wave.dead[j0]) continue;
      const x = wave.xc[j0];
      if (x < st.tipX || x > st.endX) continue;
      // One-sided slope on the open-water side (the wall slices lag behind).
      const s = (wave.xc[j0 + 3 * out] - wave.xc[j0]) / (3 * SLICE_DZ); // > 0: leaning into the wall
      if (!(s > 0.02) || wave.dead[j0 + 3 * out]) continue;
      const sec = Math.sqrt(1 + s * s);
      let echo = wave.echo[side];
      if (!echo) {
        echo = wave.echo[side] = this.blank(wave.id, wave.train, wave.T);
        echo.reflected = true;
        echo.summarized = true;
        for (let j = 0; j < NS; j++) {
          const e = (j - j0) * out;
          if (e < 0) echo.dead[j] = 1;
          else echo.xc[j] = x - s * e * SLICE_DZ;
        }
        this.waves.push(echo);
      }
      if (echo.dead[j0]) continue;
      const H = wave.H[j0];
      const cg = this.groupSpeed(w, -this.table.bed(j0, x));
      const broken = wave.st[j0] >= 1;
      const A = broken ? (H * H * cg) / sec : wave.A[j0];
      const flux = ((wave.c[j0] * s) / sec) * A;
      const xi = tan / Math.sqrt(Math.max(H, 0.1) / L0);
      const K = ((a * xi * xi) / (xi * xi + b)) * (broken ? 0.6 : 1);
      const k = dt / SLICE_DZ;
      if (!broken) wave.A[j0] = Math.max(0, A - k * flux);
      if (echo.st[j0] < 1) echo.A[j0] += k * K * K * flux;
      echo.xc[j0] = x;
      // Water thrown up along the wall as the crest runs past.
      const beat = Math.floor(this.t / 0.12);
      if (beat !== Math.floor((this.t - dt) / 0.12) && H > 0.5) this.splash(x, sliceZ(j0 - out), H * Math.min(0.7, 0.25 + s));
    }
  }

  /** Heights add where a reflected crest crosses an incoming one. */
  private addBoost(dt: number): void {
    for (const wave of this.waves) {
      if (!wave.alive || wave.reflected) continue;
      wave.boost.fill(0);
      for (const e of this.waves) {
        if (!e.alive || !e.reflected) continue;
        for (let j = 0; j < NS; j++) {
          if (wave.dead[j] || e.dead[j] || e.H[j] < 0.02) continue;
          const p = pulse(wave.xc[j] - e.xc[j], e.Lloc[j]);
          if (p < 0.01) continue;
          wave.boost[j] += e.H[j] * p;
          // The combined crest breaks: the reflected wave loses its share too.
          if (wave.st[j] >= 1.5) {
            e.A[j] *= 1 - Math.min(1, 1.2 * p * dt);
            if (e.st[j] >= 1) e.H[j] *= 1 - Math.min(1, 0.6 * p * dt);
          }
        }
      }
    }
  }

  /** More than one swell in the water right now. */
  mixed(): boolean {
    for (const w of this.waves) if (w.train !== this.waves[0].train) return true;
    return false;
  }

  /** How high the other swells stand under each crest. */
  private addCross(): void {
    for (const wave of this.waves) {
      wave.cross.fill(0);
      if (wave.reflected) continue;
      for (const o of this.waves) {
        if (o.train === wave.train || o.reflected || !o.alive) continue;
        for (let j = 0; j < NS; j++) {
          if (wave.dead[j] || o.dead[j]) continue;
          const L = o.Lloc[j] || 60;
          const s = wave.xc[j] - o.xc[j];
          const half = s < 0 ? Math.min(0.42 * L, 70) : 0.25 * L;
          if (Math.abs(s) >= half) continue;
          const c = 0.5 * (1 + Math.cos((Math.PI * s) / half));
          wave.cross[j] = Math.max(wave.cross[j], o.H[j] * c);
        }
      }
    }
  }

  private groupSpeed(w: number, d: number): number {
    const k = waveNumber(w, d);
    const kd = k * Math.max(d, 0.02);
    return (w / k) * 0.5 * (1 + (2 * kd) / Math.sinh(Math.min(2 * kd, 40)));
  }

  private stepWave(wave: Wave, dt: number, w: number): void {
    const { xc, A, H, st, hol, foam, c, dead } = wave;
    const T = wave.T;
    const L0 = (G * T * T) / (2 * Math.PI);
    const blow = this.swell.wind?.x ?? 0; // + = onto the beach
    const hollowWind = 1 - 0.3 * Math.tanh(blow / 9);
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
      const gamma = breakLimit(tanB) * windHold(blow, cLin);
      if (st[j] < 1) {
        H[j] = Math.sqrt(Math.max(0, A[j]) / (cg / sec));
        const xi = (tanB / Math.sqrt(Math.max(H[j], 0.05) / L0)) * hollowWind;
        hol[j] = smoothstep(0.3, 1.1, xi);
        if (wave.reflected) hol[j] = 0;
        const Hc = H[j] + wave.boost[j] + wave.cross[j]; // height incl. crossing waves
        const ratio = Hc / (gamma * d);
        wave.q[j] = smoothstep(0.5, 1.0, ratio);
        const nb = Math.max(j > 0 ? st[j - 1] : 0, j < NS - 1 ? st[j + 1] : 0);
        if (H[j] > 0.12 && (ratio >= 1 || (nb >= 1.15 && ratio >= 0.93))) {
          st[j] = 1;
          wave.onsetT[j] = this.t;
          wave.onsetX[j] = x;
          wave.onsetD[j] = d;
          wave.onsetH[j] = Hc;
          wave.onsetXi[j] = xi;
          if (!wave.reflected) this.onsets.push(x, sliceZ(j), hol[j]);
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
      if (frozen(a) || frozen(b) || (this.wallSlice[0] >= 0 && this.onRocks[a] !== this.onRocks[b] && structure!.tipX < Math.max(xc[a], xc[b]))) {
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
    const lead = this.lead();
    for (let w = this.waves.length - 1; w >= 0; w--) {
      const wave = this.waves[w];
      if (!wave.alive || wave.reflected || wave.train !== lead) continue;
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
    // Beside a smooth wall the wedge is what to watch: not the lee side, and not
    // the far end of an oblique swell, which breaks on its own.
    const st0 = this.bathy.structure;
    const wedge = st0?.reflect?.a === 1 ? st0 : null;
    const lead = this.lead();
    for (let w = this.waves.length - 1; w >= 0; w--) {
      const wave = this.waves[w];
      if (!wave.alive || wave.reflected || wave.train !== lead) continue;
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
      if (this.bathy.structure?.reflect) peak = this.highestOnset(wave);
      let best = -1;
      let bestScore = -Infinity;
      for (let j = 0; j < NS; j++) {
        const st = wave.st[j];
        if (wave.dead[j] || this.onRocks[j] || st < 1.3 || st > 2.0) continue;
        if (wedge && (sliceZ(j) < wedge.z || sliceZ(j) > wedge.z + 50)) continue;
        const far = Math.abs(j - peak) * (this.bathy.structure?.reflect ? -1 : 1); // a wedge is best at its peak
        const score = far + (wave.H[j] + wave.boost[j]) * 2 + (j > peak ? 0.5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = j;
        }
      }
      if (best < 0) continue;
      // Crest direction from live neighbours only: across the rocks it would be nonsense.
      let jl = best;
      let jr = best;
      while (jl > 0 && best - jl < 3 && !wave.dead[jl - 1] && !this.onRocks[jl - 1]) jl--;
      while (jr < NS - 1 && jr - best < 3 && !wave.dead[jr + 1] && !this.onRocks[jr + 1]) jr++;
      const slope = (wave.xc[jr] - wave.xc[jl]) / (Math.max(1, jr - jl) * SLICE_DZ);
      // Beside a wall look from the open side, never from behind the wall.
      const st = this.bathy.structure;
      const dir = st?.reflect ? (sliceZ(best) > st.z ? 1 : -1) : best >= peak ? 1 : -1;
      return { x: wave.xc[best], z: sliceZ(best), H: wave.H[best] + wave.boost[best], dir, slope };
    }
    return null;
  }

  /** The wedge: beside a reflecting wall the peak is where the wave broke biggest. */
  private highestOnset(wave: Wave): number {
    let best = 0;
    let H = -1;
    for (let j = 0; j < NS; j++)
      if (!this.onRocks[j] && wave.onsetH[j] > H) {
        H = wave.onsetH[j];
        best = j;
      }
    return best;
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
    const wedge = !!this.bathy.structure?.reflect;
    if (wedge) peak = this.highestOnset(wave);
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
      if (wedge && Math.abs(j - peak) > 24) continue; // the ride off the peak only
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
      train: wave.train,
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
