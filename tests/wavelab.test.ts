/**
 * Wave Lab v1 verification (measured_fix_claims: definitions, seeds and
 * thresholds are stated up front; numbers are printed for the report).
 *
 * (a) Same swell over beach vs reef: max |grad eta| over the run, mean
 *     breaking-centroid z, and mean break-onset z (offshore-most breaking
 *     cell per column) must differ measurably.
 * (b) Two crossing swells produce interference: alongshore eta variance
 *     at a fixed offshore row is ~0 for one straight swell and clearly
 *     positive for two crossing swells.
 * (c) Plunging on the reef: in the mid-domain side section there are
 *     airborne lip particles ahead of the crest with an air gap
 *     > 0.45 m (the emergent barrel void), sustained for a measured run
 *     of steps; changing the depth changes the void statistics.
 * (d) Determinism: same seed + params -> identical state hash after 300
 *     steps; different seed -> different hash.
 * Plus: variant B (coarse grid) eta error vs A, and step-cost bounds.
 *
 * (e) v1.1 nonlinear shape (the "broken sine wave" fix): the shaped
 *     field must show Stokes-style asymmetry the linear field does not:
 *     - S2 flat shallow station series (D=2.2, H=1.0, T=10, unbroken):
 *       crest/trough ratio = (max-mean)/(mean-min) is 1.00 for the
 *       linear field (params.linearOnly) and >= 1.5 shaped; series
 *       skewness ~0 linear, clearly positive shaped.
 *     - S2 face asymmetry: max |dEta/dz| within L/2 shoreward of the
 *       section crest vs L/2 seaward: ~1.0 linear, >= 1.4 shaped.
 *     - S1 reef pooled eta skewness (wet cells, 2 full periods):
 *       negative for linear (dissipation clips crests), clearly
 *       positive shaped.
 */
import { describe, expect, it } from 'vitest';
import { ParticleKind, WaveLabSim } from '../src/lab/wavelab/sim.ts';
import { GRID_A, GRID_B, WL_LX_M, WL_LZ_M } from '../src/lab/wavelab/types.ts';
import type { WaveLabParams } from '../src/lab/wavelab/types.ts';
import { etaError } from '../src/lab/wavelab/variants.ts';

function params(partial: Partial<WaveLabParams>): WaveLabParams {
  return {
    preset: 'reef',
    depthM: 4,
    seed: 7,
    swells: [{ heightM: 2.0, periodS: 12, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
    ...partial,
  };
}

interface BreakStats {
  maxSlope: number;
  centroidZ: number;
  onsetZ: number;
}

function breakStats(sim: WaveLabSim, steps: number, sampleEvery = 10): BreakStats {
  const { nx, nz, cellM } = sim.grid;
  let maxSlope = 0;
  let centroidSum = 0;
  let onsetSum = 0;
  let samples = 0;
  for (let s = 0; s < steps; s++) {
    sim.step();
    if (s % sampleEvery !== 0) continue;
    for (let i = 0; i < nx * nz; i++) if (sim.slope[i] > maxSlope) maxSlope = sim.slope[i];
    let zSum = 0;
    let n = 0;
    let onsetSumStep = 0;
    let onsetCols = 0;
    for (let ix = 0; ix < nx; ix++) {
      let colOnset = -1;
      for (let iz = 0; iz < nz; iz++) {
        if (sim.breaking[iz * nx + ix] === 1) {
          zSum += iz * cellM + cellM / 2;
          n++;
          if (colOnset < 0) colOnset = iz * cellM + cellM / 2;
        }
      }
      if (colOnset >= 0) {
        onsetSumStep += colOnset;
        onsetCols++;
      }
    }
    if (n > 0 && onsetCols > 0) {
      centroidSum += zSum / n;
      onsetSum += onsetSumStep / onsetCols;
      samples++;
    }
  }
  return {
    maxSlope,
    centroidZ: samples ? centroidSum / samples : NaN,
    onsetZ: samples ? onsetSum / samples : NaN,
  };
}

interface VoidStats {
  longestRunSteps: number;
  stepsWithVoid: number;
  maxGapM: number;
}

/**
 * Void definition: in the side section at x = LX/2 (particles within one
 * cell in x), a step "has void" if at least one airborne LIP particle is
 * shoreward of the section's eta-maximum (the crest) with
 * py - eta(px, pz) > 0.45 m.
 */
function voidStats(sim: WaveLabSim, steps: number): VoidStats {
  const { nx, cellM } = sim.grid;
  const sliceX = WL_LX_M / 2;
  const ix = Math.floor(sliceX / cellM);
  let longest = 0;
  let run = 0;
  let stepsWithVoid = 0;
  let maxGap = 0;
  for (let s = 0; s < steps; s++) {
    sim.step();
    let crestZ = -1;
    let crestEta = -Infinity;
    for (let iz = 0; iz < sim.grid.nz; iz++) {
      const i = iz * nx + ix;
      if (sim.field.depth[i] > 0.3 && sim.eta[i] > crestEta) {
        crestEta = sim.eta[i];
        crestZ = iz * cellM + cellM / 2;
      }
    }
    let voidNow = false;
    if (crestZ >= 0) {
      for (let p = 0; p < sim.waterCount; p++) {
        if (sim.wkind[p] !== ParticleKind.LIP) continue;
        if (Math.abs(sim.wpx[p] - sliceX) > cellM) continue;
        if (sim.wpz[p] <= crestZ) continue;
        const gap = sim.wpy[p] - sim.etaAt(sim.wpx[p], sim.wpz[p]);
        if (gap > maxGap) maxGap = gap;
        if (gap > 0.45) voidNow = true;
      }
    }
    if (voidNow) {
      run++;
      stepsWithVoid++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  return { longestRunSteps: longest, stepsWithVoid, maxGapM: maxGap };
}

describe('Wave Lab v1', () => {
  it('(a) beach vs reef: same swell, measurably different eta fields', () => {
    const swell = [{ heightM: 2.0, periodS: 12, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }];
    const beach = breakStats(new WaveLabSim(params({ preset: 'beach', swells: swell })), 600);
    const reef = breakStats(new WaveLabSim(params({ preset: 'reef', swells: swell })), 600);
    console.log(
      `[wavelab] (a) beach: maxSlope=${beach.maxSlope.toFixed(3)} centroidZ=${beach.centroidZ.toFixed(1)}m onsetZ=${beach.onsetZ.toFixed(1)}m | ` +
        `reef: maxSlope=${reef.maxSlope.toFixed(3)} centroidZ=${reef.centroidZ.toFixed(1)}m onsetZ=${reef.onsetZ.toFixed(1)}m`
    );
    expect(Math.abs(beach.centroidZ - reef.centroidZ)).toBeGreaterThan(10);
    expect(Math.abs(beach.maxSlope - reef.maxSlope)).toBeGreaterThan(0.04);
    expect(Math.abs(beach.onsetZ - reef.onsetZ)).toBeGreaterThan(5);
  }, 180_000);

  it('(b) two crossing swells interfere (alongshore eta variance)', () => {
    const single = new WaveLabSim(
      params({
        swells: [{ heightM: 1.8, periodS: 10, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
      })
    );
    const crossing = new WaveLabSim(
      params({
        swells: [
          { heightM: 1.8, periodS: 10, directionDeg: -25, phaseDeg: 0, spreadDeg: 0 },
          { heightM: 1.0, periodS: 7.8, directionDeg: 25, phaseDeg: 40, spreadDeg: 0 },
        ],
      })
    );
    const rowVariance = (sim: WaveLabSim): number => {
      const { nx, nz } = sim.grid;
      const iz = Math.floor(nz * 0.3); // offshore row, full depth
      let mean = 0;
      for (let ix = 0; ix < nx; ix++) mean += sim.eta[iz * nx + ix];
      mean /= nx;
      let v = 0;
      for (let ix = 0; ix < nx; ix++) v += (sim.eta[iz * nx + ix] - mean) ** 2;
      return v / nx;
    };
    let singleVar = 0;
    let crossVar = 0;
    for (let s = 0; s < 450; s++) {
      single.step();
      crossing.step();
      if (s >= 300 && s % 15 === 0) {
        singleVar = Math.max(singleVar, rowVariance(single));
        crossVar = Math.max(crossVar, rowVariance(crossing));
      }
    }
    console.log(
      `[wavelab] (b) alongshore eta variance at row z=0.3*LZ: single=${singleVar.toExponential(2)} crossing=${crossVar.toFixed(4)} m^2`
    );
    expect(singleVar).toBeLessThan(1e-6);
    expect(crossVar).toBeGreaterThan(0.02);
  }, 180_000);

  it('(c) plunging reef: lip overhang void exists and depends on depth', () => {
    const main = voidStats(new WaveLabSim(params({})), 1200);
    console.log(
      `[wavelab] (c) reef H2 T12 D4: longest void run=${main.longestRunSteps} steps ` +
        `(${(main.longestRunSteps / 30).toFixed(2)} s), steps with void=${main.stepsWithVoid}/1200, max gap=${main.maxGapM.toFixed(2)} m`
    );
    expect(main.longestRunSteps).toBeGreaterThanOrEqual(8);
    expect(main.maxGapM).toBeGreaterThan(0.7);

    const shallow = voidStats(
      new WaveLabSim(
        params({
          depthM: 4,
          swells: [{ heightM: 2.2, periodS: 8, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
        })
      ),
      900
    );
    const deeper = voidStats(
      new WaveLabSim(
        params({
          depthM: 6,
          swells: [{ heightM: 2.2, periodS: 8, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
        })
      ),
      900
    );
    console.log(
      `[wavelab] (c) reef H2.2 T8: D4 void steps=${shallow.stepsWithVoid} longest=${shallow.longestRunSteps} | ` +
        `D6 void steps=${deeper.stepsWithVoid} longest=${deeper.longestRunSteps}`
    );
    expect(Math.abs(deeper.stepsWithVoid - shallow.stepsWithVoid)).toBeGreaterThanOrEqual(30);
  }, 300_000);

  it('(d) determinism: same seed identical hash, different seed differs', () => {
    const p = params({
      swells: [
        { heightM: 1.8, periodS: 10, directionDeg: -25, phaseDeg: 0, spreadDeg: 0 },
        { heightM: 1.0, periodS: 7.8, directionDeg: 25, phaseDeg: 40, spreadDeg: 0 },
      ],
    });
    const a = new WaveLabSim(p);
    const b = new WaveLabSim(p);
    const c = new WaveLabSim({ ...p, seed: 99 });
    for (let s = 0; s < 300; s++) {
      a.step();
      b.step();
      c.step();
    }
    console.log(
      `[wavelab] (d) hash(seed7 run1)=${a.hashState()} hash(seed7 run2)=${b.hashState()} hash(seed99)=${c.hashState()}`
    );
    expect(a.hashState()).toBe(b.hashState());
    expect(c.hashState()).not.toBe(a.hashState());
  }, 180_000);

  it('foam: breaking deposits a persistent foam field', () => {
    const sim = new WaveLabSim(params({}));
    let maxFoam = 0;
    for (let s = 0; s < 600; s++) {
      sim.step();
      if (s % 30 === 0) {
        for (let i = 0; i < sim.foam.length; i++) if (sim.foam[i] > maxFoam) maxFoam = sim.foam[i];
      }
    }
    console.log(`[wavelab] foam: max density=${maxFoam.toFixed(2)}, foam particles=${sim.foamCount}`);
    expect(maxFoam).toBeGreaterThan(0.5);
    expect(sim.foamCount).toBeGreaterThan(100);
  }, 180_000);

  it('variant B (coarse grid): eta error vs A and step cost', () => {
    const p = params({
      swells: [
        { heightM: 1.8, periodS: 10, directionDeg: -25, phaseDeg: 0, spreadDeg: 0 },
        { heightM: 1.0, periodS: 7.8, directionDeg: 25, phaseDeg: 40, spreadDeg: 0 },
      ],
    });
    const a = new WaveLabSim(p, GRID_A);
    const b = new WaveLabSim(p, GRID_B);
    let t0 = Date.now();
    for (let s = 0; s < 300; s++) a.step();
    const msA = (Date.now() - t0) / 300;
    t0 = Date.now();
    for (let s = 0; s < 300; s++) b.step();
    const msB = (Date.now() - t0) / 300;
    const err = etaError(a, b);
    console.log(
      `[wavelab] variant B vs A after 300 steps: eta RMSE=${err.rmse.toFixed(3)} m maxAbs=${err.maxAbs.toFixed(3)} m | ` +
        `step cost A=${msA.toFixed(2)} ms B=${msB.toFixed(2)} ms (${(msA / msB).toFixed(1)}x cheaper)`
    );
    expect(err.rmse).toBeGreaterThan(0.01);
    expect(err.rmse).toBeLessThan(1.0);
    expect(msA).toBeLessThan(16); // one A step must fit a 60 fps frame budget
    expect(msB).toBeLessThan(msA);
  }, 180_000);

  it('(e) v1.1 shape: crests sharpen, troughs flatten, front face steepens', () => {
    interface ShapeStats {
      crestRatio: number;
      seriesSkew: number;
      faceRatio: number;
    }
    // S2: flat D=2.2, H=1.0, T=10 — shallow, unbroken (min diss = 1).
    const s2 = (linearOnly: boolean): ShapeStats => {
      const sim = new WaveLabSim(
        params({
          preset: 'flat',
          depthM: 2.2,
          linearOnly: linearOnly || undefined,
          swells: [{ heightM: 1.0, periodS: 10, directionDeg: 0, phaseDeg: 0, spreadDeg: 0 }],
        })
      );
      const { nx, nz, cellM } = sim.grid;
      const ixMid = Math.floor(nx / 2);
      const idx =
        Math.floor(WL_LZ_M / 2 / cellM) * nx + Math.floor(WL_LX_M / 2 / cellM);
      const series: number[] = [];
      let frontSum = 0;
      let backSum = 0;
      let faceN = 0;
      for (let s = 0; s < 900; s++) {
        sim.step();
        if (s < 300) continue;
        series.push(sim.eta[idx]);
        if (s % 10 !== 0) continue;
        let crestIz = -1;
        let crestEta = -Infinity;
        for (let iz = 0; iz < nz; iz++) {
          const i = iz * nx + ixMid;
          if (sim.eta[i] > crestEta) {
            crestEta = sim.eta[i];
            crestIz = iz;
          }
        }
        const halfWin = Math.max(
          2,
          Math.round(Math.PI / sim.field.components[0].k[crestIz * nx + ixMid] / cellM)
        );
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
          faceN++;
        }
      }
      let mean = 0;
      for (const e of series) mean += e;
      mean /= series.length;
      let max = -Infinity;
      let min = Infinity;
      let s2v = 0;
      let s3v = 0;
      for (const e of series) {
        if (e > max) max = e;
        if (e < min) min = e;
        s2v += (e - mean) ** 2;
        s3v += (e - mean) ** 3;
      }
      const sd = Math.sqrt(s2v / series.length);
      return {
        crestRatio: (max - mean) / (mean - min),
        seriesSkew: s3v / series.length / (sd * sd * sd),
        faceRatio: frontSum / backSum,
      };
    };
    const lin = s2(true);
    const shp = s2(false);
    console.log(
      `[wavelab] (e) S2 shape: linear crestRatio=${lin.crestRatio.toFixed(2)} skew=${lin.seriesSkew.toFixed(3)} face=${lin.faceRatio.toFixed(2)} | ` +
        `shaped crestRatio=${shp.crestRatio.toFixed(2)} skew=${shp.seriesSkew.toFixed(3)} face=${shp.faceRatio.toFixed(2)}`
    );
    expect(lin.crestRatio).toBeGreaterThan(0.95);
    expect(lin.crestRatio).toBeLessThan(1.05);
    expect(Math.abs(lin.seriesSkew)).toBeLessThan(0.05);
    expect(lin.faceRatio).toBeGreaterThan(0.9);
    expect(lin.faceRatio).toBeLessThan(1.1);
    expect(shp.crestRatio).toBeGreaterThanOrEqual(1.5);
    expect(shp.seriesSkew).toBeGreaterThan(0.3);
    expect(shp.faceRatio).toBeGreaterThanOrEqual(1.4);

    // S1: pooled eta skewness over wet cells, reef D4 H2 T12.
    const pooledSkew = (linearOnly: boolean): number => {
      const sim = new WaveLabSim(params({ linearOnly: linearOnly || undefined }));
      const { nx, nz } = sim.grid;
      let n = 0;
      let sum = 0;
      let sum2 = 0;
      let sum3 = 0;
      for (let s = 0; s < 1080; s++) {
        sim.step();
        if (s < 360) continue;
        for (let i = 0; i < nx * nz; i++) {
          if (sim.field.depth[i] <= 0.3) continue;
          const e = sim.eta[i];
          n++;
          sum += e;
          sum2 += e * e;
          sum3 += e * e * e;
        }
      }
      const mean = sum / n;
      const m2 = sum2 / n - mean * mean;
      const m3 = sum3 / n - 3 * mean * (sum2 / n) + 2 * mean ** 3;
      return m3 / Math.pow(m2, 1.5);
    };
    const linSkew = pooledSkew(true);
    const shpSkew = pooledSkew(false);
    console.log(
      `[wavelab] (e) S1 pooled eta skewness: linear=${linSkew.toFixed(3)} shaped=${shpSkew.toFixed(3)}`
    );
    expect(linSkew).toBeLessThan(0.05);
    expect(shpSkew).toBeGreaterThan(0.25);
  }, 300_000);
});
