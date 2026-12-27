/**
 * Wave Studio overlays:
 *  - 3D current arrows (surface layer, bottom layer, and a vertical
 *    profile of arrows on the side-view cut plane) + the section marker,
 *    built as flat triangles for the renderer's always-on-top pass;
 *  - the 2D section panel: seabed profile (vertically exaggerated), still
 *    water, the live water surface, where waves broke on this section, and
 *    the cross-shore current at the bed and at the surface.
 */
import { LX } from './bathy.ts';
import type { CurrentField } from './currents.ts';
import type { OrbitalField } from './orbital.ts';
import type { Lane } from './rips.ts';
import { DU, NU, STRIDE, U0 } from './surface.ts';
import type { SurfaceBuilder } from './surface.ts';
import { NS, SLICE_DZ, sliceZ } from './waves.ts';
import type { WaveModel } from './waves.ts';

export const ARROW_M_PER_MS = 6; // arrow length (m) per 1 m/s

const SURF_RGB = [0.45, 0.95, 1.0];
const BED_RGB = [1.0, 0.55, 0.2];
const RIP_RGB = [0.45, 1.0, 0.4];
const RISE_RGB = [1.0, 0.95, 0.25];
export const NOW_M_PER_MS = 2.6; // same, for the instantaneous flow (much faster)

/** cyan = shoreward, orange = seaward, yellow = rising. */
function flowColor(u: number, w: number): number[] {
  const base = u >= 0 ? SURF_RGB : BED_RGB;
  const r = Math.min(1, Math.max(0, (w - 0.3 * Math.abs(u)) / 0.5));
  return base.map((q, i) => q + (RISE_RGB[i] - q) * r);
}

/** Ground velocity of surface water on a wave moving at c; rel = height / H, (tx, ty) = up-face tangent. */
export function faceVelocity(c: number, rel: number, tx: number, ty: number, out: number[]): void {
  const q = c * Math.sqrt(1 - Math.min(1, Math.max(0, rel)));
  out[0] = c + q * tx;
  out[1] = q * ty;
}

/** Yellow while climbing, white once it is thrown forward with the lip. */
function faceColor(v: number[]): number[] {
  const r = Math.min(1, Math.max(0, v[1]) / (0.35 * Math.abs(v[0]) + 0.01));
  return RISE_RGB.map((q) => 1 + (q - 1) * r);
}

/** Unit vector across an arrow so that its flat side faces the eye. */
function facing(d: number[], p: number[], eye: number[]): number[] {
  const e = [eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]];
  const c = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
  const l = Math.hypot(c[0], c[1], c[2]);
  return l < 1e-6 ? [-d[2], 0, d[0]] : [c[0] / l, c[1] / l, c[2] / l];
}

export class OverlayBuilder {
  data = new Float32Array(7 * 3 * 3 * 6000);
  n = 0;
  private tmp = [0, 0];

  reset(): void {
    this.n = 0;
  }

  private grow(): void {
    const d = new Float32Array(this.data.length * 2);
    d.set(this.data);
    this.data = d;
  }

  private v(x: number, y: number, z: number, c: number[], a: number): void {
    if ((this.n + 1) * 7 > this.data.length) this.grow();
    const o = this.n * 7;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = c[0];
    d[o + 4] = c[1];
    d[o + 5] = c[2];
    d[o + 6] = a;
    this.n++;
  }

  /**
   * Arrow from p along unit direction (ux, uy, uz) of length L, lying in the
   * plane spanned by the direction and side vector (sx, sy, sz).
   */
  private arrow(p: number[], dir: number[], side: number[], L: number, w: number, c: number[], a: number): void {
    const head = Math.min(L * 0.45, w * 3.2);
    const shaft = L - head;
    const hw = w * 0.5;
    const P = (along: number, across: number): number[] => [
      p[0] + dir[0] * along + side[0] * across,
      p[1] + dir[1] * along + side[1] * across,
      p[2] + dir[2] * along + side[2] * across,
    ];
    const q = [P(0, -hw), P(0, hw), P(shaft, -hw), P(shaft, hw)];
    const tri = (A: number[], B: number[], C: number[]) => {
      this.v(A[0], A[1], A[2], c, a);
      this.v(B[0], B[1], B[2], c, a);
      this.v(C[0], C[1], C[2], c, a);
    };
    if (shaft > 0) {
      tri(q[0], q[1], q[2]);
      tri(q[2], q[1], q[3]);
    }
    tri(P(shaft, -w * 1.4), P(shaft, w * 1.4), P(L, 0));
  }

  /** Horizontal arrows of one layer (s = 1 surface, s = 0 bed) over the domain. */
  layer(cur: CurrentField, model: WaveModel, s: number, scale: number, offset: boolean): void {
    const rgb = s > 0.5 ? SURF_RGB : BED_RGB;
    const dxs = 10;
    const dj = 6;
    const o = this.tmp;
    for (let j = offset ? 3 : 1; j < NS; j += dj) {
      const z = sliceZ(j);
      for (let x = offset ? 5 : 0; x < LX; x += dxs) {
        if (!cur.sample(x, j, s, o)) continue;
        const sp = Math.hypot(o[0], o[1]);
        if (sp < 0.03) continue;
        const bed = model.table.bed(j, x);
        if (bed > -0.2) continue;
        const L = Math.min(8.5, Math.max(0.8, sp * ARROW_M_PER_MS));
        const ux = o[0] / sp;
        const uz = o[1] / sp;
        const y = s > 0.5 ? 0.25 : bed + 0.3;
        const k = Math.min(1, sp / 1.2);
        const c = [rgb[0] * (0.6 + 0.4 * k) + 0.4 * k * (1 - rgb[0]), rgb[1] * (0.6 + 0.4 * k), rgb[2] * (0.6 + 0.4 * k)];
        this.arrow([x - ux * L * 0.5, y, z - uz * L * 0.5], [ux, 0, uz], [-uz, 0, ux], L, 0.45 * scale, c, 0.55 + 0.4 * k);
      }
    }
  }

  /** Rip lanes: arrows that drift out to sea at the speed of the water. */
  rips(lanes: Lane[], t: number, scale: number): void {
    const every = 24; // seconds between arrows
    for (const { pts } of lanes) {
      const end = pts[pts.length - 1][2];
      const step = pts[1][2];
      for (let s = t % every; s < end; s += every) {
        const i = Math.min(pts.length - 2, Math.floor(s / step));
        const f = s / step - i;
        const [p, q] = [pts[i], pts[i + 1]];
        const dx = q[0] - p[0];
        const dz = q[1] - p[1];
        const l = Math.hypot(dx, dz);
        if (l < 1e-6) continue;
        const d = [dx / l, 0, dz / l];
        const L = Math.min(11, Math.max(3.5, p[3] * every * 0.75));
        const fade = Math.min(1, s / 10, (end - s) / 10);
        const at = [p[0] + dx * f - (d[0] * L) / 2, 0.5, p[1] + dz * f - (d[2] * L) / 2];
        this.arrow(at, d, [-d[2], 0, d[0]], L, Math.min(1.1 * scale, L * 0.24), RIP_RGB, 0.95 * fade);
      }
    }
  }

  /**
   * The same layer with the wave's own back-and-forth added, right now.
   * Arrows sit on the moving surface and tilt with it (up the face); each
   * is turned toward the eye so it also reads from a low camera.
   */
  layerNow(cur: CurrentField, orb: OrbitalField, surface: SurfaceBuilder, model: WaveModel, s: number, scale: number, offset: boolean, eye: number[]): void {
    const rgb = s > 0.5 ? SURF_RGB : BED_RGB;
    const o = this.tmp;
    const v = [0, 0, 0];
    for (let j = offset ? 4 : 1; j < NS; j += 6) {
      const z = sliceZ(j);
      orb.compute(surface, j);
      for (let x = offset ? 4 : 0; x < LX; x += 8) {
        const bed = model.table.bed(j, x);
        if (bed > -0.3 || !cur.sample(x, j, s, o)) continue;
        orb.sample(x, s, v);
        const ux = v[0] + o[0];
        const uy = v[1];
        const uz = v[2] + o[1];
        const sp = Math.hypot(ux, uy, uz);
        if (sp < 0.12) continue;
        const L = Math.min(7.5, Math.max(1, sp * NOW_M_PER_MS));
        const d = [ux / sp, uy / sp, uz / sp];
        const p = [x, s > 0.5 ? orb.top(x) + 0.3 : bed + 0.3, z];
        const rise = Math.min(1, Math.max(0, uy) / 0.8);
        const c = rgb.map((q, i) => q + (RISE_RGB[i] - q) * rise);
        this.arrow([p[0] - (d[0] * L) / 2, p[1] - (d[1] * L) / 2, p[2] - (d[2] * L) / 2], d, facing(d, p, eye), L, 0.42 * scale, c, 0.6 + 0.35 * Math.min(1, sp / 2));
      }
    }
  }

  /**
   * Water running up the wave face and out with the lip. Seen from the wave
   * the surface water streams along the face at q = c sqrt(1 - y/H)
   * (Bernoulli for a wave at the breaking limit: q = 0 at the crest), so on
   * the ground it moves at c forward + q along the face.
   */
  private faceArrows(surface: SurfaceBuilder, model: WaveModel, j: number, zPlane: number, scale: number): void {
    const v = [0, 0];
    for (const w of model.waves) {
      if (w.dead[j] || w.reflected || w.H[j] < 0.4 || w.st[j] > 2.1 || (w.st[j] < 1 && w.q[j] < 0.35)) continue;
      const H = w.H[j] + w.boost[j];
      const gap = Math.max(0.55, 0.28 * H);
      let run = gap * 0.5;
      const i0 = Math.max(1, Math.ceil((w.xc[j] - U0) / DU));
      for (let i = i0; i < NU - 1 && i < i0 + 90; i++) {
        const o = (j * NU + i) * STRIDE;
        const d = surface.data;
        const [x, y] = [d[o], d[o + 1]];
        // Up-face tangent: from the toe back toward the crest.
        const tx = d[o - STRIDE] - d[o + STRIDE];
        const ty = d[o - STRIDE + 1] - d[o + STRIDE + 1];
        const l = Math.hypot(tx, ty);
        if (l < 1e-5) continue;
        run += l / 2;
        if (run < gap || y < 0.04 * H) continue;
        run = 0;
        faceVelocity(w.c[j], y / H, tx / l, ty / l, v);
        const sp = Math.hypot(v[0], v[1]);
        if (sp < 0.3) continue;
        const L = Math.min(2.2, Math.max(0.5, sp * 0.3)) * Math.min(1.2, 0.5 + 0.25 * H);
        const u = [v[0] / sp, v[1] / sp, 0];
        this.arrow([x - u[0] * L * 0.5, y - u[1] * L * 0.5, zPlane + 0.05], u, [-u[1], u[0], 0], L, 0.15 * scale, faceColor(v), 1);
      }
    }
  }

  /**
   * Velocity in the cut plane, right now. Colour = where the water is going:
   * cyan toward the beach, orange drawn back to sea, yellow up the face.
   */
  sectionNow(cur: CurrentField, orb: OrbitalField, surface: SurfaceBuilder, model: WaveModel, j: number, zPlane: number, scale: number): void {
    const o = this.tmp;
    const v = [0, 0, 0];
    for (let x = 0; x < LX; x += 2.5) {
      const bed = model.table.bed(j, x);
      if (bed > -0.4) continue;
      const depth = orb.top(x) - bed;
      const levels = Math.max(2, Math.min(6, Math.round(depth / 0.8)));
      for (let q = 0; q < levels; q++) {
        const s = (q + 0.5) / levels;
        if (!cur.sample(x, j, s, o)) continue;
        orb.sample(x, s, v);
        const ux = v[0] + o[0];
        const sp = Math.hypot(ux, v[1]);
        if (sp < 0.08) continue;
        const L = Math.min(3.2, Math.max(0.35, sp * 0.75));
        const d = [ux / sp, v[1] / sp, 0];
        this.arrow([x - (d[0] * L) / 2, bed + s * depth - (d[1] * L) / 2, zPlane], d, [-d[1], d[0], 0], L, 0.14 * scale, flowColor(ux, v[1]), 0.95);
      }
    }
    this.faceArrows(surface, model, j, zPlane, scale);
  }

  /** Vertical profile of cross-shore arrows on the cut plane (side view). */
  sectionProfile(cur: CurrentField, model: WaveModel, j: number, zPlane: number, scale: number): void {
    const o = this.tmp;
    for (let x = 0; x < LX; x += 6) {
      const bed = model.table.bed(j, x);
      if (bed > -0.4) continue;
      const depth = -bed;
      for (const s of [0.08, 0.38, 0.68, 0.95]) {
        if (!cur.sample(x, j, s, o)) continue;
        const u = o[0];
        const sp = Math.abs(u);
        if (sp < 0.02) continue;
        const L = Math.min(8, Math.max(0.35, sp * ARROW_M_PER_MS * 0.6));
        const y = bed + s * depth;
        const c = [
          BED_RGB[0] + (SURF_RGB[0] - BED_RGB[0]) * s,
          BED_RGB[1] + (SURF_RGB[1] - BED_RGB[1]) * s,
          BED_RGB[2] + (SURF_RGB[2] - BED_RGB[2]) * s,
        ];
        const dir = u >= 0 ? 1 : -1;
        this.arrow([x - (dir * L) / 2, y, zPlane], [dir, 0, 0], [0, 1, 0], L, 0.2 * scale, c, 0.95);
      }
    }
  }

  /** Thin marker across the domain at the selected section. */
  sectionMarker(j: number, scale: number): void {
    const z = sliceZ(j);
    const c = [1.0, 0.85, 0.2];
    this.arrow([-5, 0.05, z], [1, 0, 0], [0, 0, 1], LX + 5, 0.3 * scale, c, 0.75);
  }
}

// ---------------------------------------------------------------- 2D panel

export interface SectionOnset {
  x: number;
  hol: number;
  t: number;
}

export class SectionPanel {
  private ctx: CanvasRenderingContext2D;
  /** Another bed to compare with (dashed), e.g. the beach before the swell. */
  ghost: ((x: number, z: number) => number) | null = null;
  constructor(public canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2d context');
    this.ctx = c;
  }

  draw(
    model: WaveModel,
    j: number,
    surface: number[],
    onsets: SectionOnset[],
    cur: CurrentField | null,
    orb: OrbitalField | null
  ): void {
    const cv = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.floor(cv.clientWidth * dpr);
    const H = Math.floor(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.scale(dpr, dpr);
    const w = W / dpr;
    const h = H / dpr;
    const padL = 34;
    const padR = 8;
    const padT = 18;
    const padB = 16;
    const x0 = -10;
    const x1 = LX + 5;
    // Vertical range: deepest bed on this section to +4 m.
    let minBed = 0;
    for (let x = x0; x <= x1; x += 2) minBed = Math.min(minBed, model.table.bed(j, x));
    const yTop = 4;
    const yBot = Math.floor(minBed - 0.5);
    const sx = (x: number) => padL + ((x - x0) / (x1 - x0)) * (w - padL - padR);
    const sy = (y: number) => padT + ((yTop - y) / (yTop - yBot)) * (h - padT - padB);
    const exag = ((h - padT - padB) / (yTop - yBot)) / ((w - padL - padR) / (x1 - x0));

    g.fillStyle = 'rgba(4, 24, 43, 0.82)';
    g.fillRect(0, 0, w, h);
    // Depth grid.
    g.font = '10px ui-monospace, Menlo, monospace';
    g.textBaseline = 'middle';
    const step = yTop - yBot > 12 ? 4 : 2;
    for (let y = Math.ceil(yBot / step) * step; y <= yTop; y += step) {
      g.strokeStyle = y === 0 ? 'rgba(143,216,255,0.0)' : 'rgba(143,216,255,0.12)';
      g.beginPath();
      g.moveTo(padL, sy(y));
      g.lineTo(w - padR, sy(y));
      g.stroke();
      g.fillStyle = '#7fa9bd';
      g.fillText(`${y > 0 ? '+' : ''}${y}`, 4, sy(y));
    }
    // Water body (still water down to the bed), then the seabed.
    g.beginPath();
    g.moveTo(sx(x0), sy(0));
    for (let x = x0; x <= x1; x += 1) g.lineTo(sx(x), sy(Math.min(0, model.table.bed(j, x))));
    g.lineTo(sx(x1), sy(0));
    g.closePath();
    g.fillStyle = 'rgba(30, 140, 170, 0.35)';
    g.fill();
    g.beginPath();
    g.moveTo(sx(x0), sy(yBot));
    for (let x = x0; x <= x1; x += 1) g.lineTo(sx(x), sy(model.table.bed(j, x)));
    g.lineTo(sx(x1), sy(yBot));
    g.closePath();
    const rockAt = (x: number) => model.bathy.rock(Math.max(0, x), sliceZ(j));
    const grad = g.createLinearGradient(0, sy(0), 0, sy(yBot));
    grad.addColorStop(0, '#d9c08a');
    grad.addColorStop(1, '#8a7148');
    g.fillStyle = grad;
    g.fill();
    // Rock on top of the sand line where the bed is reef.
    g.lineWidth = 2.5;
    for (let x = x0; x < x1; x += 1) {
      const r = rockAt(x);
      if (r < 0.3) continue;
      g.strokeStyle = `rgba(80, 76, 62, ${Math.min(1, r)})`;
      g.beginPath();
      g.moveTo(sx(x), sy(model.table.bed(j, x)));
      g.lineTo(sx(x + 1), sy(model.table.bed(j, x + 1)));
      g.stroke();
    }
    if (this.ghost) {
      g.setLineDash([3, 3]);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.2;
      g.beginPath();
      for (let x = x0; x <= x1; x += 2) g.lineTo(sx(x), sy(this.ghost(Math.max(0, x), sliceZ(j))));
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillText('- - day 0', w - padR - 62, h - padB - 8);
    }
    // Still water line.
    g.setLineDash([4, 4]);
    g.strokeStyle = 'rgba(143, 216, 255, 0.6)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(padL, sy(0));
    g.lineTo(w - padR, sy(0));
    g.stroke();
    g.setLineDash([]);
    // Live surface (with curls: the polyline overhangs where the lip is thrown).
    g.strokeStyle = '#e6f6ff';
    g.lineWidth = 1.6;
    g.beginPath();
    let started = false;
    for (let i = 0; i < surface.length; i += 2) {
      const x = surface[i];
      const y = surface[i + 1];
      if (x < x0 || x > x1 || y < model.table.bed(j, x)) {
        started = false;
        continue;
      }
      if (!started) g.moveTo(sx(x), sy(y));
      else g.lineTo(sx(x), sy(y));
      started = true;
    }
    g.stroke();
    // Where waves broke on this section (recent first, fading).
    const now = model.t;
    for (const o of onsets) {
      const age = now - o.t;
      const a = Math.max(0.25, 1 - age / 120);
      const r = 255;
      const gg = Math.round(215 - 165 * o.hol);
      g.fillStyle = `rgba(${r}, ${gg}, ${Math.round(60 - 10 * o.hol)}, ${a})`;
      const X = sx(o.x);
      const Y = sy(0) - 3;
      g.beginPath();
      g.moveTo(X, Y);
      g.lineTo(X - 4, Y - 7);
      g.lineTo(X + 4, Y - 7);
      g.closePath();
      g.fill();
    }
    if (onsets.length) {
      const mean = onsets.reduce((s, o) => s + o.x, 0) / onsets.length;
      const d = -model.table.bed(j, mean);
      g.strokeStyle = 'rgba(255, 140, 60, 0.6)';
      g.setLineDash([2, 3]);
      g.beginPath();
      g.moveTo(sx(mean), sy(0));
      g.lineTo(sx(mean), sy(-d));
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#ffd166';
      g.textBaseline = 'bottom';
      g.fillText(`breaks here · ${d.toFixed(1)} m deep`, Math.min(sx(mean) + 4, w - 160), padT + 28);
    }
    // Water velocity: near the bed and near the surface.
    if (cur) {
      const o = [0, 0];
      const v = [0, 0, 0];
      for (let x = 0; x < LX; x += orb ? 6 : 10) {
        const bed = model.table.bed(j, x);
        if (bed > -0.4) continue;
        const top = orb ? orb.top(x) : 0;
        for (const s of [0.05, 0.95]) {
          if (!cur.sample(x, j, s, o)) continue;
          let u = o[0];
          let up = 0;
          if (orb) {
            orb.sample(x, s, v);
            u += v[0];
            up = v[1];
          }
          const sp = Math.hypot(u, up);
          const len = Math.min(orb ? 18 : 26, sp * (orb ? 9 : 22));
          if (len < 2) continue;
          const [r, gg, bb] = orb ? flowColor(u, up) : s < 0.5 ? BED_RGB : SURF_RGB;
          g.strokeStyle = g.fillStyle = `rgb(${r * 255}, ${gg * 255}, ${bb * 255})`;
          g.lineWidth = 1.6;
          g.save();
          g.translate(sx(x), sy(bed + s * (top - bed)));
          g.rotate(Math.atan2(-up, u));
          g.beginPath();
          g.moveTo(-len / 2, 0);
          g.lineTo(len / 2, 0);
          g.stroke();
          g.beginPath();
          g.moveTo(len / 2 + 4, 0);
          g.lineTo(len / 2 - 1, -3);
          g.lineTo(len / 2 - 1, 3);
          g.closePath();
          g.fill();
          g.restore();
        }
      }
    }
    // Pier deck and piles, when the section runs along it.
    const st = model.bathy.structure;
    if (st?.kind === 'pier' && Math.abs(sliceZ(j) - st.z) < st.halfWidth + 1) {
      g.strokeStyle = g.fillStyle = '#b08a5c';
      g.lineWidth = 1.5;
      const yd = sy(Math.min(yTop - 0.4, st.deckY));
      g.fillRect(sx(st.tipX), yd - 2, sx(st.endX) - sx(st.tipX), 4);
      for (const p of st.piles) {
        if (p.z > st.z) continue;
        g.beginPath();
        g.moveTo(sx(p.x), yd);
        g.lineTo(sx(p.x), sy(model.table.bed(j, p.x)));
        g.stroke();
      }
    }
    // Title.
    g.fillStyle = '#8fd8ff';
    g.font = 'bold 11px ui-monospace, Menlo, monospace';
    g.textBaseline = 'top';
    const zm = (j * SLICE_DZ + SLICE_DZ / 2).toFixed(0);
    g.fillText(
      w < 460
        ? `SECTION z=${zm} m · ←sea beach→ · ×${exag.toFixed(1)}`
        : `SECTION z = ${zm} m   ← offshore · beach →   vertical ×${exag.toFixed(1)}`,
      padL,
      3
    );
  }
}
