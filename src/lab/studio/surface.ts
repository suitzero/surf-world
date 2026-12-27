/**
 * Wave Studio — builds the water surface mesh from the crest-line model.
 *
 * The mesh is NS slices (alongshore) x NU columns. Column u is a
 * Lagrangian-style parameter: far from any crest the vertex sits at x = u,
 * y = 0. Near a crest, s = u - xc selects a point on that wave's profile:
 *   s in [-Lb, 0]        back of the wave (heightfield, x = u)
 *   s in [0, Ws]         the parametric front (profile.ts), may overhang
 *   s in [Ws, Ws + B]    blend back to x = u (flat water stretched)
 * Ws is wider than the front's real extent so the curl always gets enough
 * vertices (~0.33 m per column) to read as a tube.
 */
import { LX, LZ } from './bathy.ts';
import { FRONT_END_X, N_CTRL, backShape, evalFront, frontControls, lipWeight } from './profile.ts';
import type { Wave, WaveModel } from './waves.ts';
import { NS, SLICE_DZ, pulse, sliceZ } from './waves.ts';

export const U0 = -10;
export const DU = 0.34;
export const NU = Math.ceil((LX + 10 - U0) / DU) + 1;

/** Floats per vertex: pos3, normal3, foam, lip, column depth. */
export const STRIDE = 9;

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface SprayEmitter {
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, n: number): void;
}

/** Foam left on the water after a bore passes (x,z grid, 1 m x slice). */
export class FoamField {
  static readonly DX = 1;
  readonly nx = Math.ceil(LX / FoamField.DX) + 1;
  readonly v = new Float32Array(this.nx * NS);
  decay(dt: number): void {
    const f = Math.exp(-dt / 9);
    for (let i = 0; i < this.v.length; i++) this.v[i] *= f;
  }
  deposit(j: number, x0: number, x1: number, amt: number): void {
    const a = Math.max(0, Math.floor(x0 / FoamField.DX));
    const b = Math.min(this.nx - 1, Math.ceil(x1 / FoamField.DX));
    const row = j * this.nx;
    for (let i = a; i <= b; i++) {
      // Streaky: modulate by a cheap hash so the trail is not uniform.
      const h = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
      const r = 0.55 + 0.45 * (h - Math.floor(h));
      const val = amt * r;
      if (this.v[row + i] < val) this.v[row + i] = val;
    }
  }
  sample(j: number, x: number): number {
    const f = x / FoamField.DX;
    const i = Math.floor(f);
    if (i < 0 || i >= this.nx - 1) return 0;
    const t = f - i;
    const row = j * this.nx;
    return this.v[row + i] * (1 - t) + this.v[row + i + 1] * t;
  }
}

interface WaveGeom {
  xc: number;
  H: number;
  Lb: number;
  Lf: number;
  Ws: number;
  B: number;
  stage: number;
  hol: number;
  foam: number;
  wave: Wave;
  /** Drawn as a plain hump: another swell's front is already here. */
  hump: boolean;
}

/** Bins of a front turned into a height field. */
const FB = 40;

export class SurfaceBuilder {
  readonly data = new Float32Array(NS * NU * STRIDE);
  readonly foam = new FoamField();
  private ctrl = new Float64Array(2 * N_CTRL);
  private res = [0, 0];
  private geoms: WaveGeom[] = [];
  private rngState = 1234567;
  private acc = new Float32Array(NU);
  private sum = new Float32Array(NU);
  private owner = new Int8Array(NU);
  private tab = new Float32Array(FB + 1);

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private geom(wave: Wave, j: number): WaveGeom | null {
    if (wave.dead[j] || wave.reflected) return null;
    // A bore has already spent most of the added height.
    const H = wave.H[j] + wave.boost[j] * (wave.st[j] < 2 ? 1 : Math.max(0.35, 1 - 1.1 * (wave.st[j] - 2)));
    if (H < 0.02) return null;
    const st = wave.st[j];
    const hol = wave.hol[j];
    const Lloc = Math.max(8, wave.Lloc[j]);
    const Lb = Math.min(0.42 * Lloc, 70);
    // Front length: wide swell front -> short steep break front.
    const LfBreak = H * (2.3 - 1.05 * hol);
    const LfBore = H * 1.9;
    let Lf: number;
    let stage: number;
    if (st < 1) {
      const q = wave.q[j];
      stage = 0.97 * q;
      const LfSwell = 0.25 * Lloc;
      Lf = LfSwell + (LfBreak - LfSwell) * Math.pow(q, 1.6);
    } else if (st < 2) {
      stage = st;
      Lf = LfBreak * (1 + 0.18 * hol * (st - 1));
    } else {
      stage = st;
      const w = smoothstep(2, 2.6, st);
      Lf = LfBreak * (1 + 0.18 * hol) * (1 - w) + LfBore * w;
    }
    const front = FRONT_END_X * Lf;
    const Ws = Math.max(front, Math.min(4 + 4.5 * H, 0.3 * Lloc));
    const B = Math.min(12, 0.2 * Lloc);
    return { xc: wave.xc[j], H, Lb, Lf, Ws, B, stage, hol, foam: wave.foam[j], wave, hump: false };
  }

  /** Where the fronts of two swells meet, one keeps its curve (it may curl), the other becomes a hump. */
  private pickFronts(geoms: WaveGeom[]): void {
    const rank = (g: WaveGeom) => (g.stage >= 1 && g.stage < 2.6 ? 3 : g.stage >= 2.6 ? 2 : 1) + Math.min(0.9, 0.3 * g.H);
    const order = [...geoms].sort((a, b) => rank(b) - rank(a));
    const kept: WaveGeom[] = [];
    for (const g of order) {
      g.hump = kept.some((k) => g.xc < k.xc + k.Ws + k.B && k.xc < g.xc + g.Ws + g.B);
      if (!g.hump) kept.push(g);
    }
  }

  /** Several swells: their heights add up, except that a wave does not add to its own front. */
  private addSwells(geoms: WaveGeom[], base: number): void {
    const { data: d, acc, sum, owner, tab, ctrl, res } = this;
    sum.fill(0);
    const trains = new Set(geoms.map((g) => g.wave.train));
    for (const p of trains) {
      acc.fill(0);
      for (const g of geoms) {
        if (g.wave.train !== p) continue;
        frontControls(g.stage, g.hol, ctrl);
        tab.fill(0);
        for (let q = 0; q <= 2 * FB; q++) {
          evalFront(ctrl, (q / (2 * FB)) * (N_CTRL - 1), res);
          const b = Math.min(FB, Math.max(0, Math.round((res[0] / FRONT_END_X) * FB)));
          tab[b] = Math.max(tab[b], res[1]);
        }
        for (let b = 1; b < FB; b++) if (tab[b] === 0) tab[b] = Math.min(tab[b - 1], tab[b + 1] || tab[b - 1]);
        const front = FRONT_END_X * g.Lf;
        const peak = 1 + 0.9 * Math.min(1, g.stage);
        const white = smoothstep(1.9, 2.15, g.stage) * g.foam;
        const spill = (1 - g.hol) * smoothstep(1, 1.4, g.stage);
        const i0 = Math.max(0, Math.floor((g.xc - g.Lb - 8 - U0) / DU));
        const i1 = Math.min(NU - 1, Math.ceil((g.xc + front + 10 - U0) / DU));
        for (let i = i0; i <= i1; i++) {
          if (owner[i] === p) continue;
          const o = base + i * STRIDE;
          const s = d[o] - g.xc;
          if (s < -g.Lb || s > front) continue;
          let y: number;
          if (s <= 0) y = backShape(s / g.Lb, peak);
          else {
            const f = (s / front) * FB;
            const b = Math.min(FB - 1, Math.floor(f));
            y = tab[b] + (tab[b + 1] - tab[b]) * (f - b);
            const foam = Math.max(white * (1 - s / front), spill * Math.max(0, 1 - s / g.Lf));
            if (foam > d[o + 6]) d[o + 6] = foam;
          }
          if (g.H * y > acc[i]) acc[i] = g.H * y;
        }
      }
      for (let i = 0; i < NU; i++) sum[i] += acc[i];
    }
    for (let i = 0; i < NU; i++) d[base + i * STRIDE + 1] = (owner[i] >= 0 ? d[base + i * STRIDE + 1] : 0) + sum[i];
  }

  /**
   * Rebuild positions/attributes for every slice, then normals.
   * bed(j, x) returns seabed elevation for slice j.
   */
  build(model: WaveModel, dt: number, spray: SprayEmitter | null): void {
    const d = this.data;
    const foamF = this.foam;
    foamF.decay(dt);
    const res = this.res;
    const ctrl = this.ctrl;
    const mixed = model.mixed();
    const wind = model.swell.wind;
    for (let j = 0; j < NS; j++) {
      const z = sliceZ(j);
      const base = j * NU * STRIDE;
      // Undisturbed water.
      for (let i = 0; i < NU; i++) {
        const o = base + i * STRIDE;
        d[o] = U0 + i * DU;
        d[o + 1] = 0;
        d[o + 2] = z;
        d[o + 6] = 0;
        d[o + 7] = 0;
      }
      const geoms = this.geoms;
      geoms.length = 0;
      for (const w of model.waves) {
        if (!w.alive) continue;
        const g = this.geom(w, j);
        if (g) geoms.push(g);
      }
      if (mixed) {
        this.owner.fill(-1);
        this.pickFronts(geoms);
      }
      // Backs first (max-combine), then fronts overwrite.
      for (const g of geoms) {
        const peak = 1 + 0.9 * Math.min(1, g.stage);
        const i0 = Math.max(0, Math.floor((g.xc - g.Lb - U0) / DU));
        const i1 = Math.min(NU - 1, Math.ceil((g.xc - U0) / DU));
        const backFoam = g.stage >= 1.9 ? g.foam : 0;
        for (let i = i0; i <= i1; i++) {
          const s = U0 + i * DU - g.xc;
          if (s < -g.Lb || s > 0) continue;
          const y = g.H * backShape(s / g.Lb, peak);
          const o = base + i * STRIDE;
          if (y > d[o + 1]) d[o + 1] = y;
          // Foam trailing over the back of a bore (the roller's wake).
          const bf = backFoam * smoothstep(-0.45 * g.Lb, -0.02 * g.Lb, s);
          if (bf > d[o + 6]) d[o + 6] = bf;
        }
      }
      for (const g of geoms) {
        frontControls(g.stage, g.hol, ctrl);
        const i0 = Math.max(0, Math.ceil((g.xc - U0) / DU));
        const i1 = Math.min(NU - 1, Math.floor((g.xc + g.Ws + g.B - U0) / DU));
        const front = FRONT_END_X * g.Lf;
        const st = g.stage;
        const lipOn = g.hol * smoothstep(1.05, 1.35, st) * (1 - smoothstep(2.05, 2.5, st));
        // Foam on the face: spilling roller near the crest, whitewater after impact.
        const spillFoam = (1 - g.hol) * smoothstep(1.0, 1.4, st);
        const impact = smoothstep(1.9, 2.15, st);
        const lipFoam = g.hol * smoothstep(1.55, 2.0, st);
        for (let i = i0; i <= i1 && !g.hump; i++) {
          const s = U0 + i * DU - g.xc;
          const o = base + i * STRIDE;
          if (s <= g.Ws) {
            if (mixed) this.owner[i] = g.wave.train;
            const t = (s / g.Ws) * (N_CTRL - 1);
            evalFront(ctrl, t, res);
            d[o] = g.xc + g.Lf * res[0];
            d[o + 1] = g.H * res[1];
            const lw = lipWeight(t);
            // Face under the thrown lip (control points ~7..11) sits in the
            // tube's shadow: encoded as a negative lip value.
            const occ = t > 6.5 && t < 12 ? Math.min(1, (t - 6.5) * 1.5) * Math.min(1, (12 - t) * 0.8) : 0;
            d[o + 7] = lw > 0 ? lipOn * lw : -lipOn * occ;
            let f = 0;
            if (t < 7) f = Math.max(f, spillFoam * (1 - t / 7));
            f = Math.max(f, lipFoam * lw * smoothstep(2, 4.5, t) * 0.9);
            f = Math.max(f, impact * g.foam * (t < 11 ? 1 : (13 - t) / 2));
            if (st < 1 && g.wave.q[j] > 0.85) f = Math.max(f, 0.25 * (g.wave.q[j] - 0.85) / 0.15 * (t < 3 ? 1 : 0));
            if (f > d[o + 6]) d[o + 6] = f;
          } else {
            // Blend region: stretch the flat water back to x = u.
            const w = smoothstep(g.Ws, g.Ws + g.B, s);
            const xEnd = g.xc + front;
            const xEndId = g.xc + g.Ws;
            const shift = (xEnd - xEndId) * (1 - w);
            d[o] = U0 + i * DU + shift;
            // keep whatever back of the next wave already set
          }
        }
        // Whitewater deposits a foam trail and throws spray.
        if (st >= 1.95 && g.foam > 0.1) {
          foamF.deposit(j, g.xc - 4, g.xc + front * 0.8, g.foam * 0.85);
        } else if (st >= 1.2 && g.hol < 0.5) {
          foamF.deposit(j, g.xc - 1, g.xc + front * 0.5, 0.6 * spillFoam);
        }
        if (spray) {
          const c = g.wave.c[j];
          if (g.wave.justLanded[j] && g.hol > 0.4) {
            // Lip impact: a burst thrown forward and up from where the lip lands.
            const tipX = g.xc + g.Lf * 1.1;
            const n = Math.round(10 + 14 * g.H * g.hol);
            for (let k = 0; k < n; k++) {
              spray.emit(
                tipX + (this.rand() - 0.5) * 1.2,
                0.2 * g.H,
                z + (this.rand() - 0.5) * SLICE_DZ,
                c * (0.5 + 0.6 * this.rand()),
                (2.5 + 4.5 * this.rand()) * Math.sqrt(g.H),
                (this.rand() - 0.5) * 2,
                1
              );
            }
          }
          if (wind && wind.x < -3 && st > 0.8 && st < 2.4 && g.H > 0.7 && this.rand() < -wind.x * dt * 0.8) {
            // Offshore wind tears a plume off the crest and blows it back out to sea.
            spray.emit(g.xc + 0.1 * g.Lf, g.H * 1.02, z + (this.rand() - 0.5) * SLICE_DZ, c * 0.5 + wind.x * 0.4, 1.2 + this.rand() * 1.6, wind.z * 0.4, 1);
          }
          if (st > 1.7 && st < 2.0 && g.hol > 0.5 && this.rand() < 0.35) {
            // Mist streaming off the lip edge.
            spray.emit(g.xc + g.Lf * 0.9, g.H * 0.75, z + (this.rand() - 0.5) * SLICE_DZ, c * 0.9, 1 + this.rand() * 1.5, 0, 1);
          }
          if (st >= 2 && g.foam > 0.4 && this.rand() < 0.5 * g.foam * dt * 30) {
            spray.emit(g.xc + g.Lf * 0.45, g.H * 0.55, z + (this.rand() - 0.5) * SLICE_DZ, c * 0.8, 0.8 + 1.5 * this.rand() * Math.sqrt(g.H), (this.rand() - 0.5), 1);
          }
        }
      }
      if (mixed) this.addSwells(geoms, base);
      // Reflected waves: humps riding on whatever is there. Where one sits on
      // an incoming crest its height is already in that crest (boost).
      for (const w of model.waves) {
        if (!w.alive || !w.reflected || w.dead[j] || w.H[j] < 0.02) continue;
        let own = 1;
        for (const g of geoms) own = Math.min(own, 1 - pulse(g.xc - w.xc[j], w.Lloc[j]));
        const foam = w.st[j] >= 1.2 ? w.foam[j] : 0;
        const i0 = Math.max(0, Math.floor((w.xc[j] - 32 - U0) / DU));
        const i1 = Math.min(NU - 1, Math.ceil((w.xc[j] + 32 - U0) / DU));
        for (let i = i0; i <= i1; i++) {
          const o = base + i * STRIDE;
          const p = pulse(d[o] - w.xc[j], w.Lloc[j]) * own;
          d[o + 1] += w.H[j] * p;
          const f = foam * smoothstep(0.5, 0.9, p);
          if (f > d[o + 6]) d[o + 6] = f;
        }
        if (foam > 0.2) foamF.deposit(j, w.xc[j] - 2, w.xc[j] + 1, 0.6 * foam);
      }
      if (wind) {
        // Chop: small waves the wind makes on top. Little of it when it blows off the land.
        const W = Math.hypot(wind.x, wind.z);
        const chop = 0.008 * Math.max(0, W - 2) * (wind.x < 0 ? 1 - (0.8 * -wind.x) / W : 1);
        if (chop > 0.002) {
          const amp = Math.min(0.09, chop);
          const [cx, cz] = [wind.x / W, wind.z / W];
          const tt = model.t;
          for (let i = 0; i < NU; i++) {
            const o = base + i * STRIDE;
            const x = d[o];
            const a = (x * cx + z * cz) * 0.95 - tt * 3;
            const b = (x * (cx - 0.6 * cz) + z * (cz + 0.6 * cx)) * 0.62 - tt * 2.3;
            d[o + 1] += amp * (Math.sin(a + 0.8 * Math.sin(z * 0.31)) + 0.8 * Math.sin(b + 1.3));
          }
        }
      }
      // Taper waves to flat water at the alongshore ends of the domain so
      // there is no visible wall where the simulated strip stops.
      const edge = Math.min(1, z / 14, (LZ - z) / 14);
      if (edge < 1) {
        const e = edge * edge * (3 - 2 * edge);
        for (let i = 0; i < NU; i++) {
          const o = base + i * STRIDE;
          d[o + 1] *= e;
          d[o] = U0 + i * DU + (d[o] - (U0 + i * DU)) * e;
          d[o + 7] *= e;
        }
      }
      // Lumpy whitewater: the roller/bore surface churns.
      const tt = model.t;
      for (let i = 0; i < NU; i++) {
        const o = base + i * STRIDE;
        const f = d[o + 6];
        if (f > 0.2 && d[o + 1] > 0.05) {
          const x = d[o];
          const n =
            Math.sin(x * 1.31 + tt * 3.1 + z * 0.37) * Math.sin(z * 1.73 - tt * 2.3 + x * 0.21) +
            0.5 * Math.sin(x * 2.9 - tt * 4.7) * Math.sin(z * 3.1 + tt * 3.9);
          d[o + 1] += (f - 0.2) * 0.22 * (0.6 + n) * Math.min(1, d[o + 1]);
        }
      }
      // Lingering foam field + water-column depth.
      for (let i = 0; i < NU; i++) {
        const o = base + i * STRIDE;
        const ff = foamF.sample(j, d[o]);
        if (ff > d[o + 6]) d[o + 6] = ff;
        d[o + 8] = d[o + 1] - model.table.bed(j, d[o]);
      }
    }
    // Water thrown up where a crest hits the rocks or a pile.
    const sp = model.splashes;
    if (spray) {
      for (let k = 0; k < sp.length; k += 3) {
        const H = sp[k + 2];
        const n = Math.round(6 + 22 * H);
        for (let q = 0; q < n; q++) {
          spray.emit(
            sp[k] + (this.rand() - 0.7) * 2 * H,
            0.3 * H,
            sp[k + 1] + (this.rand() - 0.5) * 2.5,
            (this.rand() - 0.75) * 3,
            (3 + 5.5 * this.rand()) * Math.sqrt(H),
            (this.rand() - 0.5) * 3,
            1
          );
        }
      }
    }
    sp.length = 0;
    this.computeNormals();
  }

  private computeNormals(): void {
    const d = this.data;
    for (let j = 0; j < NS; j++) {
      const jl = j > 0 ? j - 1 : j;
      const jr = j < NS - 1 ? j + 1 : j;
      for (let i = 0; i < NU; i++) {
        const il = i > 0 ? i - 1 : i;
        const ir = i < NU - 1 ? i + 1 : i;
        const a = (j * NU + il) * STRIDE;
        const b = (j * NU + ir) * STRIDE;
        const c = (jl * NU + i) * STRIDE;
        const e = (jr * NU + i) * STRIDE;
        // Tu along the profile, Tz across slices; n = Tz x Tu.
        const ux = d[b] - d[a];
        const uy = d[b + 1] - d[a + 1];
        const uz = d[b + 2] - d[a + 2];
        const zx = d[e] - d[c];
        const zy = d[e + 1] - d[c + 1];
        const zz = d[e + 2] - d[c + 2];
        let nx = zy * uz - zz * uy;
        let ny = zz * ux - zx * uz;
        let nz = zx * uy - zy * ux;
        const inv = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        nx *= inv;
        ny *= inv;
        nz *= inv;
        const o = (j * NU + i) * STRIDE;
        d[o + 3] = nx;
        d[o + 4] = ny;
        d[o + 5] = nz;
      }
    }
  }

  /** Surface polyline of slice j as [x0,y0,x1,y1,...] (for the cut-plane cap). */
  slicePolyline(j: number, out: number[]): number[] {
    out.length = 0;
    const d = this.data;
    for (let i = 0; i < NU; i++) {
      const o = (j * NU + i) * STRIDE;
      out.push(d[o], d[o + 1]);
    }
    return out;
  }
}

export { SLICE_DZ };
