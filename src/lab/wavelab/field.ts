/**
 * Wave Lab swell field: for each expanded swell component, precompute the
 * static per-cell fields the step loop needs:
 *
 * - tau(x,z): travel-time field from the eikonal equation |grad tau| = 1/c
 *   with the LOCAL finite-depth phase speed c(x,z), seeded on the boundary
 *   by the incoming plane wave. Phase fronts bend where c varies, so
 *   refraction (direction turning toward the depth-gradient normal) is an
 *   emergent property of grad(tau) — "refraction-lite": no ray tracing,
 *   no Snell bookkeeping, the eikonal does it. This mirrors the game
 *   ocean's solver (src/sim/ocean.ts) but is self-contained here.
 * - k(x,z), c(x,z): finite-depth dispersion omega^2 = g k tanh(k d).
 * - amp(x,z): (H/2) * shoaling coefficient sqrt(cg_deep / cg_local),
 *   clamped — Green's-law style shoaling: as depth drops the wave slows,
 *   its wavelength shortens (k grows) and its height grows.
 * - dir(x,z): unit propagation direction = grad(tau) / |grad(tau)|.
 *
 * Directional spread: a swell with spread s expands to three components
 * at dir - s/2, dir, dir + s/2 with weights 0.3 / 1 / 0.3 (documented
 * approximation; weights are not renormalized).
 *
 * Nonlinear shape (v1.1): each component also carries a phase-locked
 * second harmonic plus a phase warp, so the surface is no longer a
 * pure sine:
 *   theta_w = theta - mu (1 - cos theta)     (forward-lean warp)
 *   eta_c   = A cos(theta_w) + B cos(2 theta_w)
 * B is the Stokes-style amplitude (k A^2 / 2) boosted by an Ursell-like
 * shoaling factor, capped at NL_HARM_CAP * A for stability: crests
 * sharpen and troughs flatten by exactly (A+B)/(A-B). The warp
 * compresses the front (shoreward) face by up to (1+mu)/(1-mu) and
 * stretches the back face, without moving the crest/trough extrema.
 * mu and the B boost share the same Ursell weight w (0 deep -> 1
 * shallow). B and mu are static per cell (functions of the
 * un-dissipated amp and depth); the step loop scales B by diss^2,
 * matching B ~ A^2 as the wave breaks.
 */
import { dispersionK, GRAVITY, groupSpeed } from '../../sim/ocean.ts';
import { buildDepth, buildSlopeBeta } from './bathymetry.ts';
import { GRID_A } from './types.ts';
import type { GridSpec, SwellSpec, WaveLabParams } from './types.ts';

const INF = 1e9;

export interface ComponentField {
  omega: number;
  phase0: number;
  /** Deep-water wavelength of this component (m). */
  L0: number;
  tau: Float32Array;
  amp: Float32Array;
  k: Float32Array;
  c: Float32Array;
  dirX: Float32Array;
  dirZ: Float32Array;
  /** v1.1: second-harmonic amplitude B at full (un-dissipated) amp. */
  harm2: Float32Array;
  /** v1.1: forward-lean phase-warp strength mu in [0, NL_MU_MAX). */
  leanMu: Float32Array;
}

/** Ursell number at which the shoaling nonlinearity weight reaches 1/2. */
const NL_URSELL_REF = 20;
/** Extra harmonic boost at full nonlinearity weight (on top of Stokes). */
const NL_BOOST = 5;
/** Stability cap on the harmonic amplitude, as a fraction of A. */
const NL_HARM_CAP = 0.45;
/** Max forward-lean warp mu at full nonlinearity weight. */
const NL_MU_MAX = 0.35;

export interface WaveField {
  depth: Float32Array;
  slopeBeta: Float32Array;
  components: ComponentField[];
  /** Sum of component amplitudes per cell (envelope upper bound). */
  ampEnv: Float32Array;
  /** Phase speed of the locally dominant (largest-amp) component. */
  domC: Float32Array;
  /** Deep wavelength of the locally dominant component. */
  domL0: Float32Array;
  /** Propagation direction of the locally dominant component. */
  domDirX: Float32Array;
  domDirZ: Float32Array;
}

interface SubComponent {
  heightM: number;
  periodS: number;
  directionDeg: number;
  phase0: number;
}

function expandSwell(spec: SwellSpec): SubComponent[] {
  const phase0 = (spec.phaseDeg * Math.PI) / 180;
  if (spec.spreadDeg <= 0.01) {
    return [
      { heightM: spec.heightM, periodS: spec.periodS, directionDeg: spec.directionDeg, phase0 },
    ];
  }
  const subs: SubComponent[] = [];
  for (const [off, w] of [
    [-0.5, 0.3],
    [0, 1],
    [0.5, 0.3],
  ] as const) {
    subs.push({
      heightM: spec.heightM * w,
      periodS: spec.periodS,
      directionDeg: spec.directionDeg + off * spec.spreadDeg,
      phase0,
    });
  }
  return subs;
}

/** Eikonal travel-time solve (relaxed Gauss-Seidel, alternating sweeps). */
function solveTravelTime(
  speed: Float32Array,
  thetaRad: number,
  boundarySpeed: number,
  grid: GridSpec
): Float32Array {
  const { nx: w, nz: h, cellM } = grid;
  const tau = new Float32Array(w * h).fill(INF);
  const sinT = Math.sin(thetaRad);
  const cosT = Math.cos(thetaRad);
  for (let x = 0; x < w; x++) {
    const xm = x * cellM;
    tau[x] = (xm * sinT) / boundarySpeed;
    tau[(h - 1) * w + x] = (xm * sinT + (h - 1) * cellM * cosT) / boundarySpeed;
  }
  for (let y = 0; y < h; y++) {
    const ym = y * cellM;
    tau[y * w] = (ym * cosT) / boundarySpeed;
    tau[y * w + (w - 1)] = ((w - 1) * cellM * sinT + ym * cosT) / boundarySpeed;
  }
  const isBoundary = (x: number, y: number): boolean =>
    x === 0 || y === 0 || x === w - 1 || y === h - 1;
  for (let iter = 0; iter < 400; iter++) {
    let maxDelta = 0;
    const forward = iter % 2 === 0;
    const yStart = forward ? 0 : h - 1;
    const yEnd = forward ? h : -1;
    const yStep = forward ? 1 : -1;
    const xStart = forward ? 0 : w - 1;
    const xEnd = forward ? w : -1;
    const xStep = forward ? 1 : -1;
    for (let y = yStart; y !== yEnd; y += yStep) {
      for (let x = xStart; x !== xEnd; x += xStep) {
        if (isBoundary(x, y)) continue;
        const i = y * w + x;
        const stepCost = cellM / speed[i];
        let best = tau[i];
        const l = tau[i - 1] + stepCost;
        if (l < best) best = l;
        const r = tau[i + 1] + stepCost;
        if (r < best) best = r;
        const u = tau[i - w] + stepCost;
        if (u < best) best = u;
        const d = tau[i + w] + stepCost;
        if (d < best) best = d;
        if (best < tau[i]) {
          const delta = tau[i] - best;
          if (delta > maxDelta) maxDelta = delta;
          tau[i] = best;
        }
      }
    }
    if (maxDelta < 1e-5) break;
  }
  return tau;
}

function buildComponent(
  sub: SubComponent,
  depth: Float32Array,
  maxDepth: number,
  grid: GridSpec,
  nonlinear: boolean
): ComponentField {
  const { nx, nz, cellM } = grid;
  const n = nx * nz;
  const omega = (2 * Math.PI) / sub.periodS;
  const kDeep = (omega * omega) / GRAVITY;
  const L0 = (2 * Math.PI) / kDeep;
  const cgDeep = groupSpeed(omega, 60); // ~deep-water group speed
  const k = new Float32Array(n);
  const c = new Float32Array(n);
  const amp = new Float32Array(n);
  const harm2 = new Float32Array(n);
  const leanMu = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.max(depth[i], 0.05);
    const ki = dispersionK(omega, d);
    k[i] = ki;
    c[i] = omega / ki;
    const cg = groupSpeed(omega, d);
    let ks = Math.sqrt(cgDeep / Math.max(cg, 0.05));
    ks = ks < 0.7 ? 0.7 : ks > 2.6 ? 2.6 : ks;
    amp[i] = depth[i] > 0.25 ? (sub.heightM / 2) * ks : 0;
    if (nonlinear && amp[i] > 0) {
      // Ursell-like shoaling weight: Ur = H L^2 / h^3 with the LOCAL
      // (shoaled) height and wavelength. w -> 0 in deep water (pure
      // Stokes, no lean), w -> 1 in shallow water (strong peaking +
      // forward lean).
      const A = amp[i];
      const L = (2 * Math.PI) / ki;
      const h = Math.max(depth[i], 0.3);
      const ur = (2 * A * L * L) / (h * h * h);
      const w = ur / (ur + NL_URSELL_REF);
      let b2 = 0.5 * ki * A * A * (1 + NL_BOOST * w);
      const cap = NL_HARM_CAP * A;
      if (b2 > cap) b2 = cap;
      harm2[i] = b2;
      leanMu[i] = NL_MU_MAX * w;
    }
  }
  const theta = (sub.directionDeg * Math.PI) / 180;
  const cBoundary = omega / dispersionK(omega, Math.max(maxDepth, 0.05));
  const tau = solveTravelTime(c, theta, cBoundary, grid);
  const dirX = new Float32Array(n);
  const dirZ = new Float32Array(n);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix;
      const gx =
        (tau[iz * nx + Math.min(nx - 1, ix + 1)] - tau[iz * nx + Math.max(0, ix - 1)]) /
        (2 * cellM);
      const gz =
        (tau[Math.min(nz - 1, iz + 1) * nx + ix] - tau[Math.max(0, iz - 1) * nx + ix]) /
        (2 * cellM);
      const m = Math.hypot(gx, gz) || 1;
      dirX[i] = gx / m;
      dirZ[i] = gz / m;
    }
  }
  return { omega, phase0: sub.phase0, L0, tau, amp, k, c, dirX, dirZ, harm2, leanMu };
}

export function buildWaveField(params: WaveLabParams, grid: GridSpec = GRID_A): WaveField {
  const depth = buildDepth(params.preset, params.depthM, grid);
  const slopeBeta = buildSlopeBeta(depth, grid);
  let maxDepth = 0.1;
  for (let i = 0; i < depth.length; i++) if (depth[i] > maxDepth) maxDepth = depth[i];
  const components: ComponentField[] = [];
  for (const spec of params.swells) {
    for (const sub of expandSwell(spec)) {
      components.push(buildComponent(sub, depth, maxDepth, grid, !params.linearOnly));
    }
  }
  const n = grid.nx * grid.nz;
  const ampEnv = new Float32Array(n);
  const domC = new Float32Array(n);
  const domL0 = new Float32Array(n);
  const domDirX = new Float32Array(n);
  const domDirZ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let best = -1;
    let bestAmp = -1;
    for (let j = 0; j < components.length; j++) {
      ampEnv[i] += components[j].amp[i];
      if (components[j].amp[i] > bestAmp) {
        bestAmp = components[j].amp[i];
        best = j;
      }
    }
    if (best >= 0) {
      domC[i] = components[best].c[i];
      domL0[i] = components[best].L0;
      domDirX[i] = components[best].dirX[i];
      domDirZ[i] = components[best].dirZ[i];
    }
  }
  return { depth, slopeBeta, components, ampEnv, domC, domL0, domDirX, domDirZ };
}
