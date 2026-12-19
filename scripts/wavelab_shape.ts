/**
 * Wave Lab v1.1 nonlinear-shape measurements (measured_fix_claims:
 * definitions stated here, numbers printed for WAVE-LAB-V1-REPORT.md).
 *
 * Run BEFORE the shape change with `--label before` and AFTER with
 * `--label after`; both runs use identical scenarios/seeds/timesteps, and
 * the after run also writes a combined profile CSV.
 *
 * Scenarios:
 *  S1 reef, D=4, H=2.0, T=12, dir 0, seed 7 (mid-depth reef):
 *     - pooled eta skewness over wet cells (depth > 0.3 m), 360 warmup
 *       steps then 720 collect steps (= 24 s = 2 full periods).
 *     - face asymmetry on the mid section x = LX/2: at sample steps,
 *       find the crest (max eta) among unbroken (diss > 0.9) shoaling
 *       cells with depth in [1.5, 4.5] m; front = max |dEta/dz| within
 *       L/2 shoreward of the crest, back = max |dEta/dz| within L/2
 *       seaward (L = local wavelength 2*pi/k of component 0 at the
 *       crest cell). Report mean(front)/mean(back).
 *     - break onset: mean over samples of the offshore-most breaking
 *       cell z per column (same definition as tests/wavelab.test.ts).
 *     - ms/step (variant A grid) and the 300-step state hash.
 *     - profile: separate identical run to step 500, eta section at
 *       x = LX/2 dumped to CSV.
 *  S2 flat, D=2.2, H=1.0, T=10, dir 0, seed 7 (shallow, non-breaking:
 *     shoaled H/d ~ 0.6 < gamma, u_crest/c ~ 0.3): eta time series at
 *     station (LX/2, LZ/2), 300 warmup + 600 recorded steps (2 periods).
 *     Crest/trough asymmetry = (max - mean) / (mean - min); also series
 *     skewness and min diss at the station (proves unbroken).
 *
 * Usage: npx vite-node scripts/wavelab_shape.ts --label before|after [--linear]
 * `--linear` forces the linear field (params.linearOnly) for A/B checks.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WaveLabSim } from '../src/lab/wavelab/sim.ts';
import { GRID_A, WL_LX_M, WL_LZ_M } from '../src/lab/wavelab/types.ts';
import type { WaveLabParams } from '../src/lab/wavelab/types.ts';

const args = process.argv.slice(2);
const label = args.includes('--label') ? args[args.indexOf('--label') + 1] : 'run';
const linear = args.includes('--linear');

const outDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'goals',
  'ai-surf-world-anytime-world-engine',
  'files',
  'wavelab-shape'
);
mkdirSync(outDir, { recursive: true });

function s1Params(): WaveLabParams {
  return {
    preset: 'reef',
    depthM: 4,
    seed: 7,
    linearOnly: linear || undefined,
    swells: [{ heightM: 2.0, periodS: 12, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
  };
}

function runS1(): void {
  const sim = new WaveLabSim(s1Params(), GRID_A);
  const { nx, nz, cellM } = sim.grid;
  const ixMid = Math.floor(nx / 2);

  // Hash check at 300 steps on a twin sim (determinism reference).
  const twin = new WaveLabSim(s1Params(), GRID_A);
  for (let s = 0; s < 300; s++) twin.step();
  const hash300 = twin.hashState();

  const t0 = Date.now();
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  let sum3 = 0;
  let frontSum = 0;
  let backSum = 0;
  let faceSamples = 0;
  let onsetSum = 0;
  let onsetSamples = 0;
  const totalSteps = 360 + 720;
  for (let s = 0; s < totalSteps; s++) {
    sim.step();
    if (s < 360) continue;
    const collect = s - 360;
    for (let i = 0; i < nx * nz; i++) {
      if (sim.field.depth[i] <= 0.3) continue;
      const e = sim.eta[i];
      n++;
      sum += e;
      sum2 += e * e;
      sum3 += e * e * e;
    }
    if (collect % 10 === 0) {
      // Face asymmetry on the mid section.
      let crestIz = -1;
      let crestEta = -Infinity;
      for (let iz = 0; iz < nz; iz++) {
        const i = iz * nx + ixMid;
        const d = sim.field.depth[i];
        if (d >= 1.5 && d <= 4.5 && sim.diss[i] > 0.9 && sim.eta[i] > crestEta) {
          crestEta = sim.eta[i];
          crestIz = iz;
        }
      }
      if (crestIz > 0) {
        const kCrest = sim.field.components[0].k[crestIz * nx + ixMid];
        const halfWin = Math.max(2, Math.round(Math.PI / kCrest / cellM)); // L/2 in cells
        let front = 0;
        let back = 0;
        for (let iz = crestIz + 1; iz <= Math.min(nz - 1, crestIz + halfWin); iz++) {
          front = Math.max(front, Math.abs(sim.gradZ[iz * nx + ixMid]));
        }
        for (let iz = Math.max(0, crestIz - halfWin); iz < crestIz; iz++) {
          back = Math.max(back, Math.abs(sim.gradZ[iz * nx + ixMid]));
        }
        if (front > 0 && back > 0) {
          frontSum += front;
          backSum += back;
          faceSamples++;
        }
      }
      // Break onset (offshore-most breaking cell per column, mean z).
      let onsetStep = 0;
      let onsetCols = 0;
      for (let ix = 0; ix < nx; ix++) {
        for (let iz = 0; iz < nz; iz++) {
          if (sim.breaking[iz * nx + ix] === 1) {
            onsetStep += iz * cellM + cellM / 2;
            onsetCols++;
            break;
          }
        }
      }
      if (onsetCols > 0) {
        onsetSum += onsetStep / onsetCols;
        onsetSamples++;
      }
    }
  }
  const msPerStep = (Date.now() - t0) / totalSteps;
  const mean = sum / n;
  const m2 = sum2 / n - mean * mean;
  const m3 = sum3 / n - 3 * mean * (sum2 / n) + 2 * mean * mean * mean;
  const skew = m3 / Math.pow(m2, 1.5);
  console.log(
    `[shape:${label}${linear ? ':linear' : ''}] S1 reef D4 H2 T12: eta skewness=${skew.toFixed(3)} | ` +
      `face front=${(frontSum / faceSamples).toFixed(3)} back=${(backSum / faceSamples).toFixed(3)} ` +
      `ratio=${(frontSum / backSum).toFixed(2)} (n=${faceSamples}) | ` +
      `break onset z=${(onsetSum / onsetSamples).toFixed(1)} m | ` +
      `ms/step=${msPerStep.toFixed(2)} | hash@300=${hash300}`
  );

  // Profile at step 500 from a fresh identical run.
  const prof = new WaveLabSim(s1Params(), GRID_A);
  for (let s = 0; s < 500; s++) prof.step();
  const lines = ['z_m,depth_m,eta_m'];
  for (let iz = 0; iz < nz; iz++) {
    const i = iz * nx + ixMid;
    lines.push(
      `${(iz * cellM + cellM / 2).toFixed(1)},${prof.field.depth[i].toFixed(3)},${prof.eta[i].toFixed(4)}`
    );
  }
  writeFileSync(
    join(outDir, `profile-${label}${linear ? '-linear' : ''}.csv`),
    lines.join('\n') + '\n'
  );
  if (label === 'after' && !linear) {
    try {
      const before = readFileSync(join(outDir, 'profile-before.csv'), 'utf8')
        .trim()
        .split('\n')
        .slice(1);
      const combined = ['z_m,depth_m,eta_before_m,eta_after_m'];
      for (let iz = 0; iz < nz; iz++) {
        const b = before[iz].split(',');
        const i = iz * nx + ixMid;
        combined.push(
          `${(iz * cellM + cellM / 2).toFixed(1)},${prof.field.depth[i].toFixed(3)},${b[2]},${prof.eta[i].toFixed(4)}`
        );
      }
      writeFileSync(join(outDir, 'profile-before-after.csv'), combined.join('\n') + '\n');
    } catch {
      console.log('[shape] no profile-before.csv found; combined CSV skipped');
    }
  }
}

function runS2(): void {
  const p: WaveLabParams = {
    preset: 'flat',
    depthM: 2.2,
    seed: 7,
    linearOnly: linear || undefined,
    swells: [{ heightM: 1.0, periodS: 10, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
  };
  const sim = new WaveLabSim(p, GRID_A);
  const { nx, cellM } = sim.grid;
  const ix = Math.floor(WL_LX_M / 2 / cellM);
  const iz = Math.floor(WL_LZ_M / 2 / cellM);
  const idx = iz * nx + ix;
  const series: number[] = [];
  let minDiss = 1;
  let frontSum = 0;
  let backSum = 0;
  let faceSamples = 0;
  const ixMid = Math.floor(sim.grid.nx / 2);
  for (let s = 0; s < 900; s++) {
    sim.step();
    if (sim.diss[idx] < minDiss) minDiss = sim.diss[idx];
    if (s >= 300) series.push(sim.eta[idx]);
    // Face asymmetry on the mid section (uniform depth: a pure sine
    // gives front == back, ratio 1.00 — the clean shape baseline).
    if (s >= 300 && s % 10 === 0) {
      const { nz } = sim.grid;
      let crestIz = -1;
      let crestEta = -Infinity;
      for (let iz = 0; iz < nz; iz++) {
        const i = iz * nx + ixMid;
        if (sim.eta[i] > crestEta) {
          crestEta = sim.eta[i];
          crestIz = iz;
        }
      }
      const kCrest = sim.field.components[0].k[crestIz * nx + ixMid];
      const halfWin = Math.max(2, Math.round(Math.PI / kCrest / cellM));
      let front = 0;
      let back = 0;
      for (let iz = crestIz + 1; iz <= Math.min(nz - 1, crestIz + halfWin); iz++) {
        front = Math.max(front, Math.abs(sim.gradZ[iz * nx + ixMid]));
      }
      for (let iz = Math.max(0, crestIz - halfWin); iz < crestIz; iz++) {
        back = Math.max(back, Math.abs(sim.gradZ[iz * nx + ixMid]));
      }
      if (front > 0 && back > 0) {
        frontSum += front;
        backSum += back;
        faceSamples++;
      }
    }
  }
  let mean = 0;
  for (const e of series) mean += e;
  mean /= series.length;
  let max = -Infinity;
  let min = Infinity;
  let s2 = 0;
  let s3 = 0;
  for (const e of series) {
    if (e > max) max = e;
    if (e < min) min = e;
    s2 += (e - mean) ** 2;
    s3 += (e - mean) ** 3;
  }
  const sd = Math.sqrt(s2 / series.length);
  const skew = s3 / series.length / (sd * sd * sd);
  const ratio = (max - mean) / (mean - min);
  console.log(
    `[shape:${label}${linear ? ':linear' : ''}] S2 flat D2.2 H1.0 T10 station series: ` +
      `crest=${max.toFixed(3)} trough=${min.toFixed(3)} mean=${mean.toFixed(3)} ` +
      `crest/trough ratio=${ratio.toFixed(2)} skewness=${skew.toFixed(3)} minDiss=${minDiss.toFixed(2)} | ` +
      `face front=${(frontSum / faceSamples).toFixed(3)} back=${(backSum / faceSamples).toFixed(3)} ` +
      `ratio=${(frontSum / backSum).toFixed(2)} (n=${faceSamples})`
  );
}

runS1();
runS2();
