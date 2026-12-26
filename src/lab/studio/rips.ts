/**
 * Wave Studio — where the water runs out to sea.
 *
 * The averaged surface current is a fraction of a wave's own back-and-forth,
 * so it drowns among the other arrows. These lanes pick the strongest outflow
 * out of the averaged field and follow it, as a surfer drifting on it would.
 */
import type { CurrentField } from './currents.ts';
import { NS, SLICE_DZ, sliceZ } from './waves.ts';

export interface Lane {
  /** [x, z, seconds along the lane, speed], evenly spaced in time. */
  pts: number[][];
  /** Fastest surface speed on the lane (m/s). */
  peak: number;
}

const DT = 0.5;
const SEEK_X0 = 110;
const SEEK_X1 = 226;
/** Mean outflow (m/s) that counts as a rip, and the pace at which one ends. */
const MIN_OUT = 0.18;
const END = 0.1;
/** Lanes stand at least this far apart (m). */
const APART = 28;

export function findRips(cur: CurrentField): Lane[] {
  const o = [0, 0];
  // Strongest 30 m stretch of surface outflow on every slice.
  const best = new Float64Array(NS);
  const at = new Float64Array(NS);
  for (let j = 2; j < NS - 2; j++)
    for (let x0 = SEEK_X0; x0 + 30 <= SEEK_X1; x0 += 6) {
      let u = 0;
      let wet = true;
      for (let x = x0; x <= x0 + 30 && wet; x += 6) {
        wet = cur.depth(x, j) > 0.6 && cur.sample(x, j, 1, o);
        u += o[0] / 6;
      }
      if (wet && -u > best[j]) {
        best[j] = -u;
        at[j] = x0 + 15;
      }
    }
  const order = Array.from({ length: NS }, (_, j) => j).filter((j) => best[j] > MIN_OUT).sort((a, b) => best[b] - best[a]);
  const lanes: Lane[] = [];
  const taken: number[] = [];
  for (const j of order) {
    if (lanes.length >= 4) break;
    if (taken.some((t) => Math.abs(t - j) * SLICE_DZ < APART)) continue;
    taken.push(j);
    const back = trace(cur, at[j], sliceZ(j), -1).reverse();
    const pts = [...back, ...trace(cur, at[j], sliceZ(j), 1).slice(1)];
    if (pts.length < 8 || pts[0][0] - pts[pts.length - 1][0] < 20) continue;
    pts.forEach((p, i) => (p[2] = i * DT));
    lanes.push({ pts, peak: Math.max(...pts.map((p) => p[3])) });
  }
  return lanes;
}

/** Follow the averaged surface current from (x, z), with it (1) or against it (-1). */
function trace(cur: CurrentField, x: number, z: number, sign: number): number[][] {
  const o = [0, 0];
  const out: number[][] = [];
  for (let i = 0; i < 700; i++) {
    if (z < 2 || z > NS * SLICE_DZ - 2 || x < 20 || !flowAt(cur, x, z, o)) break;
    const sp = Math.hypot(o[0], o[1]);
    // Stop where it fades, or turns back to the beach.
    if (sp < END || o[0] > 0.5 * sp) break;
    out.push([x, z, 0, sp]);
    x += sign * o[0] * DT;
    z += sign * o[1] * DT;
  }
  return out;
}

/** Surface current, interpolated between slices. */
function flowAt(cur: CurrentField, x: number, z: number, out: number[]): boolean {
  const f = z / SLICE_DZ - 0.5;
  const j = Math.max(0, Math.min(NS - 2, Math.floor(f)));
  const t = Math.max(0, Math.min(1, f - j));
  if (cur.depth(x, j) < 0.4 || cur.depth(x, j + 1) < 0.4) return false;
  if (!cur.sample(x, j, 1, out)) return false;
  const [u, v] = out;
  if (!cur.sample(x, j + 1, 1, out)) return false;
  out[0] = u + (out[0] - u) * t;
  out[1] = v + (out[1] - v) * t;
  return true;
}
