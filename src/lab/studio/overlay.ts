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
import { NS, SLICE_DZ, sliceZ } from './waves.ts';
import type { WaveModel } from './waves.ts';

export const ARROW_M_PER_MS = 6; // arrow length (m) per 1 m/s

const SURF_RGB = [0.45, 0.95, 1.0];
const BED_RGB = [1.0, 0.55, 0.2];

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
    cur: CurrentField | null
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
      g.fillText(`breaks here · ${d.toFixed(1)} m deep`, Math.min(sx(mean) + 4, w - 150), sy(-d) - 2);
    }
    // Cross-shore current: bed (orange) and surface (cyan) arrows.
    if (cur) {
      const o = [0, 0];
      for (let x = 0; x < LX; x += 10) {
        const bed = model.table.bed(j, x);
        if (bed > -0.4) continue;
        for (const s of [0.05, 0.95]) {
          if (!cur.sample(x, j, s, o)) continue;
          const u = o[0];
          const len = Math.max(-26, Math.min(26, u * 22));
          if (Math.abs(len) < 2) continue;
          const y = sy(bed + s * -bed);
          const X = sx(x);
          g.strokeStyle = s < 0.5 ? '#ff8c33' : '#73f2ff';
          g.fillStyle = g.strokeStyle;
          g.lineWidth = 1.6;
          g.beginPath();
          g.moveTo(X - len / 2, y);
          g.lineTo(X + len / 2, y);
          g.stroke();
          const d = Math.sign(len);
          g.beginPath();
          g.moveTo(X + len / 2 + d * 4, y);
          g.lineTo(X + len / 2 - d * 1, y - 3);
          g.lineTo(X + len / 2 - d * 1, y + 3);
          g.closePath();
          g.fill();
        }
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
