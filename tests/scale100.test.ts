import { describe, expect, it } from 'vitest';
import { CELL_M, MAX_AI_COUNT, NO_INPUT } from '../src/contracts/types.ts';
import type { SurferInput, WorldState } from '../src/contracts/types.ts';
import { RuleAgent } from '../src/policies/ruleAgent.ts';
import { createWorld, distanceToPeak, stepWorld } from '../src/sim/world.ts';

/**
 * 100-AI scale (2026-12-14 playtest round 3: "AI surfers must scale to
 * 100, not 8"). Pins the raised cap, the exactness of the ring-search
 * distanceToPeak that replaced the full-grid scan, and steady-state
 * behaviour + step cost at 101 surfers.
 */
const SWELL = { heightM: 1.8, periodS: 9, directionDeg: 8 };

function bruteForceDistanceToPeak(world: WorldState, x: number, y: number): number {
  const { gridW: w, gridH: h } = world.config;
  const breaking = world.ocean.breaking;
  let bestSq = Infinity;
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      if (breaking[cy * w + cx] !== 1) continue;
      const dx = cx * CELL_M + CELL_M / 2 - x;
      const dy = cy * CELL_M + CELL_M / 2 - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) bestSq = dSq;
    }
  }
  return bestSq === Infinity ? Infinity : Math.sqrt(bestSq);
}

describe('100-AI scale', () => {
  it('createWorld supports 100 AI and clamps above MAX_AI_COUNT', () => {
    const world = createWorld({ aiCount: 100 }, 7);
    expect(world.config.aiCount).toBe(100);
    expect(world.numSurfers).toBe(101);
    const clamped = createWorld({ aiCount: 500 }, 7);
    expect(clamped.config.aiCount).toBe(MAX_AI_COUNT);
    expect(clamped.numSurfers).toBe(1 + MAX_AI_COUNT);
  });

  it('distanceToPeak ring search matches the brute-force full scan exactly', () => {
    const world = createWorld({ bathymetry: 'sandbar', aiCount: 0 }, 7);
    const breaking = world.ocean.breaking;
    // Deterministic pseudo-random breaking masks, sparse to dense.
    let s = 123456789;
    const rand = (): number => {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      return s / 0x7fffffff;
    };
    for (const density of [0.002, 0.02, 0.2]) {
      breaking.fill(0);
      for (let i = 0; i < breaking.length; i++) {
        if (rand() < density) breaking[i] = 1;
      }
      for (let q = 0; q < 40; q++) {
        const x = rand() * 512;
        const y = rand() * 384;
        expect(distanceToPeak(world, x, y)).toBe(bruteForceDistanceToPeak(world, x, y));
      }
    }
    // Nothing breaking anywhere: both are Infinity.
    breaking.fill(0);
    expect(distanceToPeak(world, 100, 100)).toBe(Infinity);
  });

  it(
    '100 AI on sandbar: steady state stays finite, catches happen, step cost within budget',
    { timeout: 180000 },
    () => {
      const aiCount = 100;
      const world = createWorld({ bathymetry: 'sandbar', swell: SWELL, aiCount }, 7);
      const agents = Array.from({ length: aiCount }, (_, k) => new RuleAgent(k, aiCount));
      const inputs: SurferInput[] = new Array(world.numSurfers);
      inputs[0] = NO_INPUT;
      const run = (steps: number): number => {
        const t0 = performance.now();
        for (let s = 0; s < steps; s++) {
          for (let k = 1; k <= aiCount; k++) inputs[k] = agents[k - 1].decide(world, k);
          stepWorld(world, inputs);
        }
        return (performance.now() - t0) / steps;
      };
      run(400); // warm-up: lineup forms, rides happen
      const msPerStep = run(600);
      let catches = 0;
      for (let k = 1; k <= aiCount; k++) {
        catches += world.surferCatches[k];
        expect(Number.isFinite(world.surferX[k])).toBe(true);
        expect(Number.isFinite(world.surferY[k])).toBe(true);
      }
      console.log(
        `[scale100] sandbar ai=100 total step cost ${msPerStep.toFixed(3)} ms/step, catches=${catches}`
      );
      expect(catches).toBeGreaterThan(0);
      // Measured 2026-12-14 on the dev box: ~1.5 ms/step total after the
      // ring-search + lineup-cache optimizations (was ~2.0 before, and
      // ~4.9 on the point break). Budget bound is generous for slow CI.
      expect(msPerStep).toBeLessThan(8);
    }
  );

  it(
    '100 AI on the point break: lineup forms and catches happen',
    { timeout: 180000 },
    () => {
      const aiCount = 100;
      const world = createWorld({ bathymetry: 'point', swell: SWELL, aiCount }, 7);
      const agents = Array.from({ length: aiCount }, (_, k) => new RuleAgent(k, aiCount));
      const inputs: SurferInput[] = new Array(world.numSurfers);
      inputs[0] = NO_INPUT;
      for (let s = 0; s < 1000; s++) {
        for (let k = 1; k <= aiCount; k++) inputs[k] = agents[k - 1].decide(world, k);
        stepWorld(world, inputs);
      }
      let catches = 0;
      for (let k = 1; k <= aiCount; k++) {
        catches += world.surferCatches[k];
        expect(Number.isFinite(world.surferX[k])).toBe(true);
        expect(Number.isFinite(world.surferY[k])).toBe(true);
      }
      console.log(`[scale100] point ai=100 catches=${catches} after 50 sim-s`);
      expect(catches).toBeGreaterThan(0);
    }
  );
});
