/**
 * Particle Tank renderer — retro dots on canvas. Particles are drawn as
 * chunky squares, colored by state: deep water / face / foam-white.
 * Foam is a label computed in the sim (aeration/splash), not physics.
 * Vertical exaggeration is explicit (view.vex) and labeled in the UI —
 * a true-aspect 85 m flume would be ~100 px tall and unreadable.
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

// Color buckets, deep -> face -> foam. Batching fillRect by bucket keeps
// 15-30k dots per frame cheap.
const BUCKETS = [
  '#0b4a73', // deep
  '#0e5d8f',
  '#1280b8', // mid
  '#1b9cd4',
  '#4fc3e8', // face / shallow
  '#a8e2f5', // aerated
  '#ffffff', // foam
];

export function drawTank(ctx: CanvasRenderingContext2D, sim: TankSim, view: TankView): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const yRange = TANK_Y_MAX_M - TANK_Y_MIN_M;
  const scaleX = W / (view.x1 - view.x0);
  const scaleY = (H / yRange) * view.vex;
  // Center vertically: map y=0 (SWL) to 38% from top.
  const yZeroPx = H * 0.38;
  const toPxX = (x: number) => (x - view.x0) * scaleX;
  const toPxY = (y: number) => yZeroPx - y * scaleY;

  // Sky / air.
  ctx.fillStyle = '#06263d';
  ctx.fillRect(0, 0, W, H);

  // Bed (solid) polygon.
  ctx.beginPath();
  ctx.moveTo(toPxX(view.x0), H);
  const bedSteps = 220;
  for (let s = 0; s <= bedSteps; s++) {
    const x = view.x0 + ((view.x1 - view.x0) * s) / bedSteps;
    ctx.lineTo(toPxX(x), toPxY(sim.bed.bedY(x)));
  }
  ctx.lineTo(toPxX(view.x1), H);
  ctx.closePath();
  ctx.fillStyle = '#8a6d3b';
  ctx.fill();
  ctx.strokeStyle = '#c9a45c';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Still-water line.
  ctx.strokeStyle = 'rgba(143,216,255,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, toPxY(0));
  ctx.lineTo(W, toPxY(0));
  ctx.stroke();

  // Paddle.
  const paddlePx = toPxX(sim.paddleX(sim.timeS));
  if (paddlePx > -10 && paddlePx < W + 10) {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(paddlePx - 2, toPxY(1.6), 4, toPxY(-sim.params.depthM) - toPxY(1.6));
  }

  // Particles, bucketed by color.
  const dot = Math.max(2, Math.round(sim.params.spacingM * scaleX * 1.9));
  const half = dot / 2;
  const bucketPts: number[][] = BUCKETS.map(() => []);
  for (let i = 0; i < sim.count; i++) {
    const x = sim.px[i];
    if (x < view.x0 - 0.3 || x > view.x1 + 0.3) continue;
    const y = sim.py[i];
    let bucket: number;
    if (sim.foam[i] > 0.45) bucket = 6;
    else if (sim.foam[i] > 0.18 || sim.densityRatio[i] < 0.72) bucket = 5;
    else if (y > -0.55) bucket = 4;
    else if (y > -1.3) bucket = 3;
    else if (y > -2.2) bucket = 2;
    else if (y > -3.1) bucket = 1;
    else bucket = 0;
    bucketPts[bucket].push(toPxX(x) - half, toPxY(y) - half);
  }
  for (let b = 0; b < BUCKETS.length; b++) {
    ctx.fillStyle = BUCKETS[b];
    const pts = bucketPts[b];
    for (let k = 0; k < pts.length; k += 2) {
      ctx.fillRect(pts[k], pts[k + 1], dot, dot);
    }
  }
}
