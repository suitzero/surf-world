/**
 * Wave Lab retro pixel renderer: THREE views of the SAME sim state at the
 * SAME t (WAVE-LAB-DESIGN-2026-12-18.md):
 * - Side: cross-section along z at a chosen x — eta profile, seabed, lip
 *   particles, and whatever air gap (barrel void) their arcs leave.
 * - Top: plan view — eta shading from the surface gradient (the same
 *   grad(eta) the physics uses), foam density, breaking tint, particles.
 * - Front: cross-section along x at the row with the most breaking.
 *
 * Chunky dots: the top view is painted into a grid-sized ImageData and
 * blitted with smoothing off; side/front draw one fat dot per cell step.
 */
import { BreakerType } from './types.ts';
import type { WaveLabSim } from './sim.ts';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function depthColor(d: number, out: Rgb): void {
  // Compact ramp: sand -> turquoise -> blue -> deep.
  const stops: { d: number; c: Rgb }[] = [
    { d: -0.5, c: { r: 226, g: 198, b: 140 } },
    { d: 0.6, c: { r: 96, g: 205, b: 198 } },
    { d: 2.5, c: { r: 38, g: 156, b: 205 } },
    { d: 6, c: { r: 20, g: 96, b: 178 } },
    { d: 12, c: { r: 9, g: 42, b: 110 } },
  ];
  if (d <= stops[0].d) {
    out.r = stops[0].c.r;
    out.g = stops[0].c.g;
    out.b = stops[0].c.b;
    return;
  }
  for (let s = 1; s < stops.length; s++) {
    if (d <= stops[s].d) {
      const a = stops[s - 1];
      const b = stops[s];
      const t = (d - a.d) / (b.d - a.d);
      out.r = a.c.r + (b.c.r - a.c.r) * t;
      out.g = a.c.g + (b.c.g - a.c.g) * t;
      out.b = a.c.b + (b.c.b - a.c.b) * t;
      return;
    }
  }
  const last = stops[stops.length - 1].c;
  out.r = last.r;
  out.g = last.g;
  out.b = last.b;
}

const col: Rgb = { r: 0, g: 0, b: 0 };

export class WaveLabRenderer {
  private topImage: ImageData | null = null;
  private topKey = '';

  /** Plan view into ctx (canvas sized nx*k x nz*k by the caller). */
  drawTop(ctx: CanvasRenderingContext2D, sim: WaveLabSim): void {
    const { nx, nz } = sim.grid;
    const key = `${nx}x${nz}`;
    if (!this.topImage || this.topKey !== key) {
      this.topImage = ctx.createImageData(nx, nz);
      this.topKey = key;
    }
    const img = this.topImage;
    const data = img.data;
    const o = sim.field;
    for (let i = 0; i < nx * nz; i++) {
      depthColor(o.depth[i], col);
      let r = col.r;
      let g = col.g;
      let b = col.b;
      // Normal-based shading from grad(eta): faces tilted toward the
      // offshore light brighten; the trough behind the face darkens. The
      // gradient steepens before breaking, so the shading does too —
      // same math surface as the physics.
      const shade = (-sim.gradX[i] * 0.45 - sim.gradZ[i] * 0.8) * 90 + sim.eta[i] * 9;
      r += shade;
      g += shade;
      b += shade * 0.9;
      if (sim.breaking[i] === 1) {
        // Fresh break line: bright foam-white with a type tint.
        const t = sim.breakType[i];
        const boost = t === BreakerType.PLUNGING ? 0.85 : 0.65;
        r += (255 - r) * boost;
        g += (255 - g) * boost;
        b += (250 - b) * boost;
        if (t === BreakerType.PLUNGING) {
          r += 30;
          g -= 25;
        }
      } else if (sim.foam[i] > 0.02) {
        const f = Math.min(1, sim.foam[i]) * 0.8;
        r += (250 - r) * f;
        g += (252 - g) * f;
        b += (248 - b) * f;
      }
      const p = i * 4;
      data[p] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      data[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      data[p + 3] = 255;
    }
    // Blit through a scratch canvas at native grid size, scaled chunky.
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    const scratch = WaveLabRenderer.scratch(nx, nz);
    const sctx = scratch.getContext('2d');
    if (!sctx) return;
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(scratch, 0, 0, cw, ch);
    // Particles as chunky white dots (top projection).
    const pxPerCellX = cw / nx;
    const pxPerCellZ = ch / nz;
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < sim.waterCount; i++) {
      const cx = (sim.wpx[i] / sim.grid.cellM) * pxPerCellX;
      const cz = (sim.wpz[i] / sim.grid.cellM) * pxPerCellZ;
      ctx.fillRect(cx - 1, cz - 1, 2.5, 2.5);
    }
  }

  private static scratchCanvas: HTMLCanvasElement | null = null;
  private static scratch(w: number, h: number): HTMLCanvasElement {
    if (!WaveLabRenderer.scratchCanvas) {
      WaveLabRenderer.scratchCanvas = document.createElement('canvas');
    }
    const c = WaveLabRenderer.scratchCanvas;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  }

  /**
   * Side view: section along z at world x = sliceX. Vertical axis is
   * world y (eta / particle altitude / -depth for the seabed).
   */
  drawSide(ctx: CanvasRenderingContext2D, sim: WaveLabSim, sliceX: number): void {
    const { nx, nz, cellM } = sim.grid;
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    const ix = Math.max(0, Math.min(nx - 1, Math.floor(sliceX / cellM)));
    this.drawSection(ctx, sim, cw, ch, (k) => izOf(k, nz), (k) => ({
      eta: sim.eta[k * nx + ix],
      depth: sim.field.depth[k * nx + ix],
      foam: sim.foam[k * nx + ix],
      grad: sim.gradZ[k * nx + ix],
      breaking: sim.breaking[k * nx + ix],
    }), nz, (p) => Math.abs(p.x - sliceX) <= cellM, (p) => p.z);
  }

  /** Front view: section along x at the row with the most breaking. */
  drawFront(ctx: CanvasRenderingContext2D, sim: WaveLabSim): void {
    const { nx, nz, cellM } = sim.grid;
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    let bestRow = Math.floor(nz / 2);
    let bestCount = -1;
    for (let iz = 0; iz < nz; iz++) {
      let c = 0;
      for (let ix = 0; ix < nx; ix++) if (sim.breaking[iz * nx + ix] === 1) c++;
      if (c > bestCount) {
        bestCount = c;
        bestRow = iz;
      }
    }
    const rowZ = bestRow * cellM + cellM / 2;
    this.drawSection(ctx, sim, cw, ch, (k) => k, (k) => ({
      eta: sim.eta[bestRow * nx + k],
      depth: sim.field.depth[bestRow * nx + k],
      foam: sim.foam[bestRow * nx + k],
      grad: sim.gradX[bestRow * nx + k],
      breaking: sim.breaking[bestRow * nx + k],
    }), nx, (p) => Math.abs(p.z - rowZ) <= cellM, (p) => p.x);
  }

  private drawSection(
    ctx: CanvasRenderingContext2D,
    sim: WaveLabSim,
    cw: number,
    ch: number,
    _indexOf: (k: number) => number,
    cellAt: (k: number) => { eta: number; depth: number; foam: number; grad: number; breaking: number },
    count: number,
    inSlice: (p: { x: number; z: number }) => boolean,
    alongOf: (p: { x: number; y: number; z: number }) => number
  ): void {
    ctx.fillStyle = '#06263d';
    ctx.fillRect(0, 0, cw, ch);
    const vMin = -(sim.params.depthM + 2);
    const vMax = 5.5;
    const yOf = (y: number): number => ch - ((y - vMin) / (vMax - vMin)) * ch;
    const dotW = cw / count;
    const dotH = Math.max(2, ch / (vMax - vMin) / 1.5);
    for (let k = 0; k < count; k++) {
      const cell = cellAt(k);
      const x0 = k * dotW;
      const surfY = yOf(cell.eta);
      const bedY = yOf(-cell.depth);
      // Water column: dots from seabed to surface; shading from the
      // section gradient (steep face = brighter glassy band).
      const shade = Math.max(-50, Math.min(70, -cell.grad * 120));
      ctx.fillStyle = `rgb(${30 + shade}, ${120 + shade}, ${165 + shade * 0.8})`;
      for (let y = surfY; y < bedY; y += dotH) {
        ctx.fillRect(x0, y, dotW - 0.6, dotH - 0.6);
      }
      // Seabed.
      ctx.fillStyle = '#c9a86a';
      ctx.fillRect(x0, bedY, dotW - 0.6, Math.max(2, ch - bedY));
      // Surface dot.
      ctx.fillStyle = cell.breaking === 1 ? '#ffffff' : '#bfeaf2';
      ctx.fillRect(x0, surfY - 1.5, dotW - 0.6, 3);
      // Foam sitting on the surface.
      if (cell.foam > 0.25) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillRect(x0, surfY - 4.5, dotW - 0.6, 3);
      }
    }
    // Particles in the slice: white dots at their true altitude — the
    // barrel void is the empty space under their arcs, drawn by absence.
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < sim.waterCount; i++) {
      const p = { x: sim.wpx[i], y: sim.wpy[i], z: sim.wpz[i] };
      if (!inSlice(p)) continue;
      const sx = (alongOf(p) / sim.grid.cellM) * dotW;
      ctx.fillRect(sx - 1.2, yOf(p.y) - 1.2, 2.6, 2.6);
    }
    // Still-water line.
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(0, yOf(0), cw, 1);
  }
}

function izOf(k: number, _nz: number): number {
  return k;
}
