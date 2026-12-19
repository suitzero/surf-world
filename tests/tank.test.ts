/**
 * Particle Tank v2 verification — ONE unified particle state (x,y,z),
 * one bed field b(x,z), Side/Front/Top are projections (render.ts).
 * Hagyoon's three orders: far more white foam, front view, sandbar
 * shape evolving with the swell.
 *
 * (a) Defaults (sandbar, H1.6 T7 dir20, 9 slabs, dx0.30), 60 s:
 *     bed invariant vs the EVOLVING bed min(y-b(x,z)) >= -0.01;
 *     foam (air fraction > 0.35) peak/mean over t=30..60 s an order of
 *     magnitude above v1's 67-particle peak; whitewater extent > 5 m;
 *     sandbar crest (center row) migrates measurably; sediment volume
 *     drift < 0.5%.
 * (b) Determinism: same seed+params identical hash (state incl. bed),
 *     different seed differs. Coarse config for speed.
 * (c) Morphodynamics responds to swell: same coarse tank, H=0.8 vs
 *     H=2.2, bed outcome differs (crest height/position or volume-
 *     weighted bed change), both conserve sediment, invariant holds.
 * (d) Perf at shipped defaults, printed; loose sanity bound.
 */
import { describe, expect, it } from 'vitest';
import { TankSim, TANK_DEFAULTS } from '../src/lab/tank/sim.ts';

describe('particle tank v2 (one state, projections)', () => {
  it(
    '(a) defaults 60s: invariant vs moving bed, foam >> v1, crest migrates, sediment conserved',
    () => {
      const sim = new TankSim({ ...TANK_DEFAULTS });
      const center = Math.floor(sim.params.slices / 2);
      const crest0 = sim.bed.crestIn(35, 62, center);
      let minClear = Infinity;
      let maxFoam = 0;
      let foamAcc = 0;
      let foamN = 0;
      let maxExtent = 0;
      for (let s = 0; s < 60 * 60; s++) {
        sim.step();
        if (sim.lastMinClearanceM < minClear) minClear = sim.lastMinClearanceM;
        if (s >= 30 * 60 && s % 30 === 0) {
          const f = sim.foamCount();
          foamAcc += f;
          foamN++;
          if (f > maxFoam) maxFoam = f;
          const e = sim.foamExtentM();
          if (e.length > maxExtent) maxExtent = e.length;
        }
      }
      const crest1 = sim.bed.crestIn(35, 62, center);
      const driftPct = (sim.bed.volume() / sim.initialBedVolume - 1) * 100;
      console.log(
        `[tank2-a] count=${sim.count} minClear=${minClear.toFixed(4)} foamPeak=${maxFoam} ` +
          `foamMean=${(foamAcc / foamN).toFixed(0)} extentMax=${maxExtent}m ` +
          `crest ${crest0.x.toFixed(1)}m/${crest0.y.toFixed(2)} -> ${crest1.x.toFixed(1)}m/${crest1.y.toFixed(2)} ` +
          `drift=${driftPct.toFixed(4)}% densErr=${sim.lastMeanDensityError.toFixed(3)} overflow=${sim.neighborOverflow}`,
      );
      expect(minClear).toBeGreaterThanOrEqual(-0.01);
      expect(maxFoam).toBeGreaterThan(670); // 10x v1 peak of 67
      expect(foamAcc / foamN).toBeGreaterThan(300);
      expect(maxExtent).toBeGreaterThan(5);
      expect(Math.abs(crest1.x - crest0.x) + Math.abs(crest1.y - crest0.y)).toBeGreaterThan(0.05);
      expect(Math.abs(driftPct)).toBeLessThan(0.5);
      expect(sim.neighborOverflow).toBe(0);
    },
    600_000,
  );

  it(
    '(b) determinism incl. bed: same seed identical, different seed differs',
    () => {
      const cfg = { ...TANK_DEFAULTS, slices: 3, spacingM: 0.38 };
      const a = new TankSim(cfg);
      const b = new TankSim(cfg);
      const c = new TankSim({ ...cfg, seed: 8 });
      for (let s = 0; s < 360; s++) {
        a.step();
        b.step();
        c.step();
      }
      console.log(`[tank2-b] hashA=${a.stateHash()} hashB=${b.stateHash()} hashC=${c.stateHash()}`);
      expect(a.stateHash()).toBe(b.stateHash());
      expect(a.stateHash()).not.toBe(c.stateHash());
    },
    180_000,
  );

  it(
    '(c) morphodynamics: swell height changes bed outcome, sediment conserved',
    () => {
      const base = { ...TANK_DEFAULTS, slices: 3, spacingM: 0.38, morphoFactor: 800 };
      const lo = new TankSim({ ...base, heightM: 0.8 });
      const hi = new TankSim({ ...base, heightM: 2.2 });
      const bed0 = Float32Array.from(lo.bed.ys);
      let minClear = Infinity;
      for (let s = 0; s < 45 * 60; s++) {
        lo.step();
        hi.step();
        minClear = Math.min(minClear, lo.lastMinClearanceM, hi.lastMinClearanceM);
      }
      const bedChange = (sim: TankSim) => {
        let acc = 0;
        for (let i = 0; i < bed0.length; i += 7) acc += Math.abs(sim.bed.ys[i] - bed0[i]);
        return acc / Math.ceil(bed0.length / 7);
      };
      const chLo = bedChange(lo);
      const chHi = bedChange(hi);
      const driftLo = Math.abs(lo.bed.volume() / lo.initialBedVolume - 1) * 100;
      const driftHi = Math.abs(hi.bed.volume() / hi.initialBedVolume - 1) * 100;
      console.log(
        `[tank2-c] meanBedChange lo=${chLo.toFixed(4)}m hi=${chHi.toFixed(4)}m ` +
          `drift lo=${driftLo.toFixed(4)}% hi=${driftHi.toFixed(4)}% minClear=${minClear.toFixed(4)}`,
      );
      expect(minClear).toBeGreaterThanOrEqual(-0.01);
      expect(chHi).toBeGreaterThan(0.01); // bed actually evolves
      expect(Math.abs(chHi - chLo)).toBeGreaterThan(0.005); // swell matters
      expect(driftLo).toBeLessThan(0.5);
      expect(driftHi).toBeLessThan(0.5);
    },
    400_000,
  );

  it(
    '(d) perf at shipped defaults (printed; loose sanity bound)',
    () => {
      const sim = new TankSim({ ...TANK_DEFAULTS });
      for (let s = 0; s < 60; s++) sim.step();
      const t0 = performance.now();
      const N = 180;
      for (let s = 0; s < N; s++) sim.step();
      const ms = (performance.now() - t0) / N;
      console.log(
        `[tank2-d] count=${sim.count} slices=${sim.params.slices} dx=${sim.params.spacingM} ` +
          `ms/step=${ms.toFixed(1)} (this VM; v1 was 15,121 particles / 42.2 ms)`,
      );
      expect(ms).toBeLessThan(150);
    },
    180_000,
  );
});
