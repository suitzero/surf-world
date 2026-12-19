/**
 * Particle Tank v1 verification (measured_fix_claims: definitions, seeds
 * and thresholds stated up front; numbers printed for the report).
 *
 * The model under test is PBF particle physics in a 2D flume — no eta
 * field. The headline invariant is the failure Hagyoon saw in the
 * heightfield model: NO particle may ever be below the seabed.
 *
 * (a) Beach default, 60 s: min over all particles/steps of (y - b(x))
 *     >= -0.01 m (measured +0.055 = particle radius); particle count
 *     constant; interior mean density error < 8%; neighbor-list overflow
 *     = 0. Shoaling: gauge wave height (crest-to-trough of surface
 *     elevation over t=35..60 s) grows from x=18 (d=3.50 m) to x=40
 *     (d=3.13 m), then decays shoreward as breaking dissipates it.
 *     Breaking: foam-labeled (aerated) particles appear; surface-particle
 *     vx 99.9th percentile in the break zone is reported vs phase speed.
 * (b) Determinism: same seed + params -> identical state hash; different
 *     seed -> different hash.
 * (c) Reef H=2.2 T=9, 48 s: enclosed air-void cells (0.25 m grid,
 *     flood-fill from above) reported honestly — at this resolution the
 *     measured void is a few transient cells, NOT a sustained barrel;
 *     the test asserts only that the measurement ran and foam formed.
 * (d) Perf: ms/step at shipped defaults, printed (VM-dependent; the
 *     assert is a loose sanity bound only).
 */
import { describe, expect, it } from 'vitest';
import { TankSim, TANK_DEFAULTS } from '../src/lab/tank/sim.ts';

function gaugeH(a: number[]): number {
  const v = a.filter((x) => !Number.isNaN(x));
  return Math.max(...v) - Math.min(...v);
}

describe('particle tank', () => {
  it(
    '(a) beach 60s: bed invariant, mass, density, shoaling, breaking',
    () => {
      const sim = new TankSim({ ...TANK_DEFAULTS });
      const count0 = sim.count;
      let minClear = Infinity;
      let maxFoam = 0;
      let errAcc = 0;
      let errN = 0;
      const g18: number[] = [];
      const g40: number[] = [];
      const g58: number[] = [];
      const surfVx: number[] = [];
      for (let s = 0; s < 60 * 60; s++) {
        sim.step();
        if (sim.lastMinClearanceM < minClear) minClear = sim.lastMinClearanceM;
        if (s >= 60 * 35) {
          errAcc += sim.lastMeanDensityError;
          errN++;
          g18.push(sim.surfaceHeightAt(18));
          g40.push(sim.surfaceHeightAt(40));
          g58.push(sim.surfaceHeightAt(58));
          if (s % 10 === 0) {
            let foam = 0;
            for (let i = 0; i < sim.count; i++) {
              if (sim.foam[i] > 0.45) foam++;
              if (
                sim.px[i] >= 40 &&
                sim.px[i] <= 66 &&
                sim.neighborCount[i] >= 4 &&
                sim.neighborCount[i] <= 13
              ) {
                surfVx.push(sim.vx[i]);
              }
            }
            if (foam > maxFoam) maxFoam = foam;
          }
        }
      }
      surfVx.sort((a, b) => a - b);
      const p999 = surfVx[Math.floor(surfVx.length * 0.999)];
      const p99 = surfVx[Math.floor(surfVx.length * 0.99)];
      const h18 = gaugeH(g18);
      const h40 = gaugeH(g40);
      const h58 = gaugeH(g58);
      console.log(
        `[tank-a] count=${count0} minClear=${minClear.toFixed(4)} densErr=${(errAcc / errN).toFixed(3)} ` +
          `H@18=${h18.toFixed(2)} H@40=${h40.toFixed(2)} H@58=${h58.toFixed(2)} shoalRatio=${(h40 / h18).toFixed(3)} ` +
          `maxFoam=${maxFoam} surfVx p99=${p99.toFixed(2)} p99.9=${p999.toFixed(2)} phase@52=${Math.sqrt(9.81 * 2.11).toFixed(2)} ` +
          `overflow=${sim.neighborOverflow} hash=${sim.stateHash()}`,
      );
      expect(minClear).toBeGreaterThanOrEqual(-0.01);
      expect(sim.count).toBe(count0);
      expect(errAcc / errN).toBeLessThan(0.08);
      expect(sim.neighborOverflow).toBe(0);
      expect(h40 / h18).toBeGreaterThan(1.02); // shoaling growth
      expect(h58).toBeLessThan(h40); // breaking dissipation shoreward
      expect(maxFoam).toBeGreaterThan(20); // aerated whitewater formed
      expect(p99).toBeGreaterThan(2.5); // crest particles move fast shoreward
    },
    400_000,
  );

  it(
    '(b) determinism: same seed identical hash, different seed differs',
    () => {
      const cfg = { ...TANK_DEFAULTS, spacingM: 0.16 };
      const a = new TankSim(cfg);
      const b = new TankSim(cfg);
      const c = new TankSim({ ...cfg, seed: 8 });
      for (let s = 0; s < 240; s++) {
        a.step();
        b.step();
        c.step();
      }
      console.log(`[tank-b] hashA=${a.stateHash()} hashB=${b.stateHash()} hashC=${c.stateHash()}`);
      expect(a.stateHash()).toBe(b.stateHash());
      expect(a.stateHash()).not.toBe(c.stateHash());
    },
    180_000,
  );

  it(
    '(c) reef H2.2 T9: enclosed-void measurement (honest, no barrel claim)',
    () => {
      const sim = new TankSim({ ...TANK_DEFAULTS, preset: 'reef', heightM: 2.2, periodS: 9 });
      const cell = 0.25;
      const x0 = 38;
      const x1 = 72;
      const yBot = -2.2;
      const yTop = 2.6;
      const cols = Math.floor((x1 - x0) / cell);
      const rows = Math.floor((yTop - yBot) / cell);
      let maxVoid = 0;
      let voidSamples = 0;
      let samples = 0;
      let maxFoam = 0;
      let minClear = Infinity;
      for (let s = 0; s < 60 * 48; s++) {
        sim.step();
        if (sim.lastMinClearanceM < minClear) minClear = sim.lastMinClearanceM;
        if (s < 60 * 30 || s % 15 !== 0) continue;
        samples++;
        const water = new Uint8Array(cols * rows);
        for (let i = 0; i < sim.count; i++) {
          const c = Math.floor((sim.px[i] - x0) / cell);
          const r = Math.floor((sim.py[i] - yBot) / cell);
          if (c >= 0 && c < cols && r >= 0 && r < rows) water[r * cols + c] = 1;
        }
        const seen = new Uint8Array(cols * rows);
        const stack: number[] = [];
        for (let c = 0; c < cols; c++) {
          const idx = (rows - 1) * cols + c;
          if (!water[idx]) {
            seen[idx] = 1;
            stack.push(idx);
          }
        }
        while (stack.length) {
          const idx = stack.pop() as number;
          const c = idx % cols;
          const r = (idx / cols) | 0;
          const nb = [
            c > 0 ? idx - 1 : -1,
            c < cols - 1 ? idx + 1 : -1,
            r > 0 ? idx - cols : -1,
            r < rows - 1 ? idx + cols : -1,
          ];
          for (const m of nb) {
            if (m >= 0 && !water[m] && !seen[m]) {
              seen[m] = 1;
              stack.push(m);
            }
          }
        }
        let voidCells = 0;
        for (let r = 0; r < rows; r++) {
          const y = yBot + r * cell;
          if (y > 0.4) continue;
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c;
            const x = x0 + c * cell;
            if (!water[idx] && !seen[idx] && y > sim.bed.bedY(x) + 0.1) voidCells++;
          }
        }
        if (voidCells > maxVoid) maxVoid = voidCells;
        if (voidCells > 0) voidSamples++;
        let foam = 0;
        for (let i = 0; i < sim.count; i++) if (sim.foam[i] > 0.45) foam++;
        if (foam > maxFoam) maxFoam = foam;
      }
      console.log(
        `[tank-c] count=${sim.count} maxVoidCells=${maxVoid} area=${(maxVoid * cell * cell).toFixed(2)}m2 ` +
          `voidSamples=${voidSamples}/${samples} maxFoam=${maxFoam} minClear=${minClear.toFixed(4)}`,
      );
      expect(samples).toBeGreaterThan(50);
      expect(minClear).toBeGreaterThanOrEqual(-0.01);
      expect(maxFoam).toBeGreaterThan(20);
      expect(maxVoid).toBeGreaterThanOrEqual(0); // reported, not asserted positive
    },
    300_000,
  );

  it(
    '(d) perf at shipped defaults (printed; loose sanity bound)',
    () => {
      const sim = new TankSim({ ...TANK_DEFAULTS });
      for (let s = 0; s < 60; s++) sim.step();
      const t0 = performance.now();
      const N = 240;
      for (let s = 0; s < N; s++) sim.step();
      const ms = (performance.now() - t0) / N;
      console.log(
        `[tank-d] count=${sim.count} spacing=${sim.params.spacingM} substeps=${sim.params.substeps} ` +
          `iterations=${sim.params.iterations} ms/step=${ms.toFixed(1)} (this VM, shared vCPU)`,
      );
      expect(ms).toBeLessThan(120);
    },
    120_000,
  );
});
