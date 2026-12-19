/**
 * Particle Tank renderers — Side / Front / Top as pure PROJECTIONS of
 * the one unified particle state (x, y, z) + bed field b(x,z).
 * No per-view state exists anywhere: each function reads sim.px/py/pz,
 * sim.foam and sim.bed and draws dots. Retro chunky squares, colored
 * by depth / air fraction (foam-white).
 */
import { TANK_LENGTH_M, TANK_Y_MAX_M, TANK_Y_MIN_M } from './bathymetry.ts';
import type { TankSim } from './sim.ts';

export interface TankView {
  x0: number;
  x1: number;
  /** Vertical exaggeration factor (1 = true aspect). */
  vex: number;
}

export const VIEW_FULL: TankView = { x0: 0, x1: TANK_LENGTH_M, vex: 2 };
export const VIEW_BREAK: TankView = { x0: 26, x1: 74, vex: 1.6 };

// Color buckets, deep -> face -> aerated -> foam-white.
const BUCKETS = ['#0b4a73', '#0e5d8f', '#1280b8', '#1b9cd4', '#4fc3e8', '#a8e2f5', '#ffffff'];
const BUCKET_DIM = ['#07334f', '#0a4266', '#0c5a82', '#12719c', '#2f8fb5', '#6fb8d4', '#cfe8f2'];

function bucketOf(sim: TankSim, i: number): number {
  const a = sim.foam[i];
  if (a > 0.35) return 6;
  if (a > 0.18 || sim.densityRatio[i] < 0.72) return 5;
  const y = sim.py[i];
  if (y > -0.55) return 4;
  if (y > -1.3) return 3;
  if (y > -2.2) return 2;
  if (y > -3.1) return 1;
  return 0;
}

function drawBuckets(
  ctx: CanvasRenderingContext2D,
  pts: number[][],
  dot: number,
  palette: string[],
): void {
  for (let b = 0; b < palette.length; b++) {
    ctx.fillStyle = palette[b];
    const arr = pts[b];
    for (let k = 0; k < arr.length; k += 2) ctx.fillRect(arr[k], arr[k + 1], dot, dot);
  }
}

/** SIDE: x–y projection of the whole state. Non-center slabs are drawn
 *  dimmed behind the center slab so peeling reads as ghosting; the
 *  center row of b(x,z) is the bed profile, other rows faint. */
export function drawSide(ctx: CanvasRenderingContext2D, sim: TankSim, view: TankView): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const yRange = TANK_Y_MAX_M - TANK_Y_MIN_M;
  const scaleX = W / (view.x1 - view.x0);
  const scaleY = (H / yRange) * view.vex;
  const yZeroPx = H * 0.38;
  const toPxX = (x: number) => (x - view.x0) * scaleX;
  const toPxY = (y: number) => yZeroPx - y * scaleY;
  const center = Math.floor(sim.params.slices / 2);

  ctx.fillStyle = '#06263d';
  ctx.fillRect(0, 0, W, H);

  // Bed: all rows faint, center row solid.
  for (let k = 0; k < sim.params.slices; k++) {
    if (k === center) continue;
    ctx.beginPath();
    for (let s = 0; s <= 110; s++) {
      const x = view.x0 + ((view.x1 - view.x0) * s) / 110;
      const px = toPxX(x);
      const py = toPxY(sim.bed.bedY(x, k));
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(201,164,92,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(toPxX(view.x0), H);
  for (let s = 0; s <= 220; s++) {
    const x = view.x0 + ((view.x1 - view.x0) * s) / 220;
    ctx.lineTo(toPxX(x), toPxY(sim.bed.bedY(x, center)));
  }
  ctx.lineTo(toPxX(view.x1), H);
  ctx.closePath();
  ctx.fillStyle = '#8a6d3b';
  ctx.fill();
  ctx.strokeStyle = '#c9a45c';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(143,216,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, toPxY(0));
  ctx.lineTo(W, toPxY(0));
  ctx.stroke();

  // Paddle at center z.
  const paddlePx = toPxX(sim.paddleX(sim.timeS, 0));
  if (paddlePx > -10 && paddlePx < W + 10) {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(paddlePx - 2, toPxY(1.6), 4, toPxY(-sim.params.depthM) - toPxY(1.6));
  }

  const dot = Math.max(2, Math.round(sim.params.spacingM * scaleX * 1.15));
  const half = dot / 2;
  const dim: number[][] = BUCKETS.map(() => []);
  const bright: number[][] = BUCKETS.map(() => []);
  for (let i = 0; i < sim.count; i++) {
    const x = sim.px[i];
    if (x < view.x0 - 0.3 || x > view.x1 + 0.3) continue;
    const target = sim.slabOf[i] === center ? bright : dim;
    target[bucketOf(sim, i)].push(toPxX(x) - half, toPxY(sim.py[i]) - half);
  }
  drawBuckets(ctx, dim, Math.max(2, dot - 1), BUCKET_DIM);
  drawBuckets(ctx, bright, dot + 1, BUCKETS);
}

/** FRONT: z–y projection looking shoreward. Surface particles of every
 *  slab: the wave face, peel progression alongshore and the foam line
 *  are visible as the crest arrives at different z at different times. */
export function drawFront(ctx: CanvasRenderingContext2D, sim: TankSim): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const zMax = Math.abs(sim.bed.rowZ[sim.params.slices - 1]) + sim.params.sliceSpacingM * 0.7;
  const scaleZ = W / (2 * zMax);
  const yRange = 6.4; // y in [-3.8, 2.6]
  const scaleY = H / yRange;
  const toPxZ = (z: number) => W / 2 + z * scaleZ;
  const toPxY = (y: number) => H * 0.42 - y * scaleY;

  ctx.fillStyle = '#06263d';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(143,216,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, toPxY(0));
  ctx.lineTo(W, toPxY(0));
  ctx.stroke();

  const dot = Math.max(2, Math.round(sim.params.spacingM * scaleZ * 2.2));
  const half = dot / 2;
  const pts: number[][] = BUCKETS.map(() => []);
  for (let i = 0; i < sim.count; i++) {
    // Surface-ish particles only, or the projection is a solid block.
    if (sim.neighborCount[i] > 14 && sim.foam[i] <= 0.35) continue;
    if (sim.py[i] < -3.8) continue;
    pts[bucketOf(sim, i)].push(toPxZ(sim.pz[i]) - half, toPxY(sim.py[i]) - half);
  }
  drawBuckets(ctx, pts, dot, BUCKETS);
}

/** TOP: x–z map. Per (slab row, 1 m x-bin): surface height shading,
 *  white where foam density is high; bed crest line per row in sand. */
export function drawTop(ctx: CanvasRenderingContext2D, sim: TankSim): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const rows = sim.params.slices;
  const bins = Math.ceil(TANK_LENGTH_M);
  const cellW = W / bins;
  const cellH = H / rows;
  const topY = new Float32Array(rows * bins).fill(NaN);
  const foamN = new Int32Array(rows * bins);
  const totN = new Int32Array(rows * bins);
  for (let i = 0; i < sim.count; i++) {
    const b = Math.floor(sim.px[i]);
    if (b < 0 || b >= bins) continue;
    const idx = sim.slabOf[i] * bins + b;
    totN[idx]++;
    if (sim.foam[i] > 0.35) foamN[idx]++;
    if (sim.neighborCount[i] >= 4 && (Number.isNaN(topY[idx]) || sim.py[i] > topY[idx])) {
      topY[idx] = sim.py[i];
    }
  }
  ctx.fillStyle = '#04182b';
  ctx.fillRect(0, 0, W, H);
  for (let k = 0; k < rows; k++) {
    // Row 0 (z negative) at bottom.
    const py = H - (k + 1) * cellH;
    for (let b = 0; b < bins; b++) {
      const idx = k * bins + b;
      const bedY = sim.bed.bedY(b + 0.5, k);
      let color: string;
      if (bedY > 0.15 && totN[idx] === 0) {
        color = '#8a6d3b'; // dry sand
      } else if (foamN[idx] >= 3) {
        color = '#ffffff'; // whitewater
      } else if (foamN[idx] >= 1) {
        color = '#a8e2f5';
      } else if (Number.isNaN(topY[idx])) {
        color = bedY > -0.6 ? '#c9a45c' : '#0a4266';
      } else {
        const h = topY[idx];
        color = h > 0.7 ? '#4fc3e8' : h > 0.25 ? '#1b9cd4' : h > -0.25 ? '#1280b8' : '#0e5d8f';
      }
      ctx.fillStyle = color;
      ctx.fillRect(b * cellW, py, Math.ceil(cellW), Math.ceil(cellH));
    }
  }
}
