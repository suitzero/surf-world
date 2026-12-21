/**
 * Wave Studio — breaking-wave cross-section shapes.
 *
 * A heightfield cannot curl, so the front of each wave is a parametric
 * curve morphed through keyframes by a single scalar "stage":
 *
 *   stage 0      SWELL   symmetric, gentle front
 *   stage 1      STEEP   break onset: upper face near vertical
 *   stage 1.35   PITCH   lip leaves the crest (overhang starts)
 *   stage 1.7    BARREL  lip thrown forward, open tube under it
 *   stage 2.0    LAND    lip tip hits the water in front of the trough
 *   stage 2.6+   BORE    whitewater roller (turbulent step)
 *
 * Two key sets exist: PLUNGE (hollow, high Iribarren number) and SPILL
 * (low Iribarren number: the crest crumbles into a small roller and never
 * throws a lip). A wave's hollowness h in [0,1] blends the sets, so the
 * breaker type is a continuum chosen by the bathymetry, not a switch.
 *
 * Keyframe coordinates: x in units of the front length Lf (measured from
 * the crest toward the shore), y in units of the wave height H (trough
 * y = 0, crest y = 1). Every key has the same number of control points and
 * starts at (0, 1) and ends at (FRONT_END_X, 0), so the front joins the
 * back curve at the crest and the undisturbed water after it continuously.
 */

export type Pt = readonly [number, number];

/** x (in Lf units) of the last control point; the front spans s in [0, FRONT_END_X*Lf]. */
export const FRONT_END_X = 1.6;

const SWELL: Pt[] = [
  [0, 1], [0.1, 0.976], [0.2, 0.905], [0.3, 0.794], [0.4, 0.655], [0.5, 0.5],
  [0.6, 0.345], [0.7, 0.206], [0.8, 0.095], [0.9, 0.024], [1.0, 0],
  [1.18, 0], [1.38, 0], [FRONT_END_X, 0],
];

const STEEP: Pt[] = [
  [0, 1], [0.14, 0.99], [0.26, 0.94], [0.34, 0.84], [0.38, 0.71], [0.4, 0.57],
  [0.42, 0.44], [0.46, 0.31], [0.52, 0.2], [0.61, 0.11], [0.73, 0.05],
  [0.9, 0.015], [1.15, 0], [FRONT_END_X, 0],
];

const PITCH: Pt[] = [
  [0, 1], [0.2, 1.03], [0.38, 1.0], [0.52, 0.88], [0.57, 0.73], [0.5, 0.7],
  [0.4, 0.66], [0.33, 0.54], [0.31, 0.39], [0.34, 0.25], [0.42, 0.13],
  [0.58, 0.05], [0.9, 0.01], [FRONT_END_X, 0],
];

const BARREL: Pt[] = [
  [0, 1], [0.3, 1.04], [0.62, 0.97], [0.88, 0.76], [1.0, 0.44], [0.9, 0.46],
  [0.76, 0.69], [0.52, 0.8], [0.28, 0.72], [0.12, 0.54], [0.09, 0.31],
  [0.18, 0.12], [0.42, 0.03], [FRONT_END_X, 0],
];

const LAND: Pt[] = [
  [0, 1], [0.34, 1.02], [0.72, 0.92], [1.02, 0.64], [1.16, 0.16], [1.06, 0.22],
  [0.92, 0.52], [0.64, 0.68], [0.36, 0.63], [0.16, 0.47], [0.1, 0.27],
  [0.2, 0.1], [0.46, 0.03], [FRONT_END_X, 0],
];

const BORE: Pt[] = [
  [0, 1], [0.16, 0.97], [0.3, 0.88], [0.42, 0.72], [0.5, 0.54], [0.52, 0.42],
  [0.5, 0.36], [0.53, 0.3], [0.58, 0.22], [0.66, 0.14], [0.77, 0.07],
  [0.92, 0.03], [1.15, 0.005], [FRONT_END_X, 0],
];

const SPILL_ONSET: Pt[] = [
  [0, 1], [0.14, 0.99], [0.27, 0.93], [0.37, 0.83], [0.44, 0.71], [0.5, 0.58],
  [0.56, 0.46], [0.63, 0.34], [0.71, 0.23], [0.8, 0.13], [0.9, 0.06],
  [1.02, 0.02], [1.2, 0], [FRONT_END_X, 0],
];

const SPILL_ROLL: Pt[] = [
  [0, 1], [0.13, 1.0], [0.24, 0.96], [0.32, 0.88], [0.36, 0.8], [0.34, 0.75],
  [0.37, 0.67], [0.44, 0.56], [0.52, 0.44], [0.62, 0.31], [0.74, 0.18],
  [0.88, 0.08], [1.08, 0.02], [FRONT_END_X, 0],
];

const SPILL_ROLL2: Pt[] = [
  [0, 1], [0.14, 0.99], [0.27, 0.93], [0.37, 0.83], [0.42, 0.72], [0.41, 0.64],
  [0.44, 0.55], [0.5, 0.45], [0.58, 0.34], [0.67, 0.23], [0.78, 0.13],
  [0.9, 0.06], [1.1, 0.01], [FRONT_END_X, 0],
];

export const N_CTRL = SWELL.length;

interface KeySet {
  stages: number[];
  keys: Pt[][];
}

const PLUNGE_SET: KeySet = {
  stages: [0, 1, 1.35, 1.7, 2.0, 2.6],
  keys: [SWELL, STEEP, PITCH, BARREL, LAND, BORE],
};

const SPILL_SET: KeySet = {
  stages: [0, 1, 1.35, 1.7, 2.0, 2.6],
  keys: [SWELL, SPILL_ONSET, SPILL_ROLL, SPILL_ROLL2, BORE, BORE],
};

// Sanity: every key must have the same control-point count.
for (const set of [PLUNGE_SET, SPILL_SET]) {
  for (const k of set.keys) {
    if (k.length !== N_CTRL) throw new Error('profile key length mismatch');
  }
}

function smooth01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function sampleSet(set: KeySet, stage: number, out: Float64Array): void {
  const { stages, keys } = set;
  let i = 0;
  while (i < stages.length - 2 && stage > stages[i + 1]) i++;
  const span = stages[i + 1] - stages[i];
  const w = smooth01((stage - stages[i]) / span);
  const a = keys[i];
  const b = keys[i + 1];
  for (let k = 0; k < N_CTRL; k++) {
    out[2 * k] = a[k][0] + (b[k][0] - a[k][0]) * w;
    out[2 * k + 1] = a[k][1] + (b[k][1] - a[k][1]) * w;
  }
}

const tmpA = new Float64Array(2 * N_CTRL);
const tmpB = new Float64Array(2 * N_CTRL);

/**
 * Control points of the front for (stage, hollowness), written to `out`
 * as interleaved x,y (length 2*N_CTRL).
 */
export function frontControls(stage: number, hollow: number, out: Float64Array): Float64Array {
  sampleSet(PLUNGE_SET, stage, tmpA);
  sampleSet(SPILL_SET, stage, tmpB);
  const h = hollow < 0 ? 0 : hollow > 1 ? 1 : hollow;
  for (let k = 0; k < 2 * N_CTRL; k++) out[k] = tmpB[k] + (tmpA[k] - tmpB[k]) * h;
  return out;
}

/**
 * Centripetal-free uniform Catmull-Rom evaluation through the control
 * polygon at parameter t in [0, N_CTRL-1]. Writes [x, y] into res.
 */
export function evalFront(ctrl: Float64Array, t: number, res: number[]): void {
  const n = N_CTRL;
  let i = Math.floor(t);
  if (i < 0) i = 0;
  if (i > n - 2) i = n - 2;
  const u = t - i;
  const i0 = i > 0 ? i - 1 : 0;
  const i3 = i + 2 < n ? i + 2 : n - 1;
  const u2 = u * u;
  const u3 = u2 * u;
  for (let c = 0; c < 2; c++) {
    const p0 = ctrl[2 * i0 + c];
    const p1 = ctrl[2 * i + c];
    const p2 = ctrl[2 * (i + 1) + c];
    const p3 = ctrl[2 * i3 + c];
    res[c] =
      0.5 *
      (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  }
}

/**
 * Lip weight of a control-point parameter t for the plunging set: 1 on the
 * thrown lip (outer + tip + underside), 0 on the face and back. Used for
 * the translucent-lip shading and for spray emission.
 */
export function lipWeight(t: number): number {
  // Control points 1..6 form the lip in PITCH/BARREL/LAND.
  if (t <= 0.5 || t >= 7) return 0;
  if (t < 1.5) return (t - 0.5);
  if (t > 6) return 7 - t;
  return 1;
}

/** Back of the wave: s in [-Lb, 0] -> y/H (0 at the back trough, 1 at the crest). */
export function backShape(sOverLb: number, peak: number): number {
  // sOverLb in [-1, 0]. peak > 1 sharpens the crest (nonlinear shoaling).
  const c = 0.5 * (1 + Math.cos(Math.PI * sOverLb));
  return Math.pow(c, peak);
}
