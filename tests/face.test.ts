import { describe, expect, it } from 'vitest';
import { NO_INPUT, SurferState } from '../src/contracts/types.ts';
import type { BathymetryKind, SurferInput, SwellParams, WorldState } from '../src/contracts/types.ts';
import { RuleAgent } from '../src/policies/ruleAgent.ts';
import {
  createWorld,
  findTakeoffSpot,
  stepWorld,
  takeoffQuality,
} from '../src/sim/world.ts';

const SWELL: SwellParams = { heightM: 1.8, periodS: 9, directionDeg: 8 };
const TAKEOFF_INPUT: SurferInput = { moveX: 0, moveY: 0.8, takeoff: true };

describe('Wave face field (F1)', () => {
  it('face stays in [0, 1], is finite, appears on every terrain, and is zero under whitewater', () => {
    for (const kind of ['beach', 'sandbar', 'point', 'reef'] as BathymetryKind[]) {
      const world = createWorld({ bathymetry: kind, swell: SWELL, aiCount: 0 }, 7);
      let maxFace = 0;
      let foamViolations = 0;
      for (let s = 0; s < 600; s++) {
        stepWorld(world, [NO_INPUT]);
        const { face, foam } = world.ocean;
        for (let i = 0; i < face.length; i++) {
          const f = face[i];
          if (!Number.isFinite(f) || f < 0 || f > 1) {
            throw new Error(`face out of range on ${kind}: ${f}`);
          }
          if (f > maxFace) maxFace = f;
          // By construction the face is fully suppressed once whitewater
          // takes over (foam weight reaches 0 at foam = 0.7).
          if (foam[i] >= 0.7 && f !== 0) foamViolations++;
        }
      }
      expect(maxFace).toBeGreaterThan(0.4);
      expect(foamViolations).toBe(0);
    }
  });

  it('face forms a coherent band, not scattered cells (sandbar)', () => {
    const world = createWorld({ bathymetry: 'sandbar', swell: SWELL, aiCount: 0 }, 7);
    const w = world.config.gridW;
    let bestCount = 0;
    let bestRowRun = 0;
    for (let s = 0; s < 900; s++) {
      stepWorld(world, [NO_INPUT]);
      if (s % 5 !== 0) continue;
      const { face } = world.ocean;
      let count = 0;
      for (let i = 0; i < face.length; i++) if (face[i] > 0.4) count++;
      if (count > bestCount) bestCount = count;
      // Longest alongshore run of face > 0.4 cells in any row.
      for (let y = 0; y < world.config.gridH; y++) {
        let run = 0;
        for (let x = 0; x < w; x++) {
          run = face[y * w + x] > 0.4 ? run + 1 : 0;
          if (run > bestRowRun) bestRowRun = run;
        }
      }
    }
    console.log(`[F1 face coherence] bestCount=${bestCount} bestRowRun=${bestRowRun}`);
    expect(bestCount).toBeGreaterThanOrEqual(40);
    expect(bestRowRun).toBeGreaterThanOrEqual(10);
  });

  it('face appears before the foam: breaking cells had a face upwave in the preceding second', () => {
    const world = createWorld({ bathymetry: 'sandbar', swell: SWELL, aiCount: 0 }, 7);
    const { gridW: w, gridH: h } = world.config;
    const theta = (SWELL.directionDeg * Math.PI) / 180;
    const backX = Math.round(Math.sin(theta) * 3);
    const backY = Math.round(Math.cos(theta) * 3);
    // Ring buffer of recent face snapshots (20 steps = 1 s).
    const history: Float32Array[] = [];
    const prevBreaking = new Uint8Array(w * h);
    let events = 0;
    let withFace = 0;
    for (let s = 0; s < 1200; s++) {
      stepWorld(world, [NO_INPUT]);
      history.push(world.ocean.face.slice());
      if (history.length > 20) history.shift();
      const breaking = world.ocean.breaking;
      if (s > 30) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (breaking[i] === 1 && prevBreaking[i] === 0) {
              events++;
              let best = 0;
              for (const snap of history) {
                for (const k of [0, 1, 2]) {
                  const ux = x - backX * k;
                  const uy = y - backY * k;
                  if (ux < 0 || ux >= w || uy < 0 || uy >= h) continue;
                  const f = snap[uy * w + ux];
                  if (f > best) best = f;
                }
              }
              if (best >= 0.25) withFace++;
            }
          }
        }
      }
      prevBreaking.set(breaking);
    }
    const frac = events > 0 ? withFace / events : 0;
    console.log(`[F1 face-before-foam] events=${events} withFace=${withFace} frac=${frac.toFixed(2)}`);
    expect(events).toBeGreaterThan(50);
    expect(frac).toBeGreaterThanOrEqual(0.5);
  });
});

/**
 * AI catch bars (F1). Measured before the fix (same harness, seed 7):
 * point avg 31.5, reef avg 23.8, sandbar avg 24.3, beach avg 27.3 rides
 * per AI per 3 min. The fix must lift point/reef and must not regress
 * sandbar/beach by more than ~10%. Assertions sit below the measured
 * after-values (point 37.8, reef 23.0, sandbar 24.5, beach 29.0) with
 * margin; the sim is deterministic, so these are stable.
 *
 * Recalibrated 2026-12-14 (ride-quality fix): those counts were inflated
 * by one-step "blip" rides — the median ride lasted 0.05 s, so the bars
 * counted pops, not surfing. The ride-exit grace (sim) plus the rule
 * agent's face-continuity gate trade raw count for sustained rides:
 * re-measured on this harness: point 17.8, reef 15.8, sandbar 10.3,
 * beach 15.0 rides per AI per 3 min, with median ride ~4-5 s and ride
 * time share up (see tests/catch_quality.test.ts, which guards duration
 * so this bar cannot be re-inflated by blips). Bars sit ~10-15% below
 * the re-measured values, same margin style as before.
 *
 * Beach bar recalibrated again 2026-12-14 (speed rebalance): paddling
 * was 4.0 m/s — as fast as riding — and the playtest demanded a real
 * gap. Under the new model (paddle 2.8 m/s, ride ~6 m/s with a takeoff
 * ramp; stamina drain/factor rescaled to match) every bar was
 * re-measured on this harness: point 19.5, reef 18.0, sandbar 10.0,
 * beach 12.5. Point/reef/sandbar bars pass unmodified; the beach cycle
 * is the most paddle-dominated (short repositioning hops between close-
 * out sets), so its count fell 15.0 -> 12.5 (~17%). Beach bar 13 -> 11
 * restores the ~12% margin under the measured value. This is a speed-
 * regime change, not a quality regression: ride duration is guarded
 * separately by catch_quality (median ride ~4.5 s).
 */
function aiRides(kind: BathymetryKind, seed: number): number[] {
  const aiCount = 4;
  const world = createWorld({ bathymetry: kind, swell: SWELL, aiCount }, seed);
  const agents: RuleAgent[] = [];
  for (let k = 1; k <= aiCount; k++) agents.push(new RuleAgent(k - 1, aiCount));
  const inputs: SurferInput[] = new Array(world.numSurfers);
  inputs[0] = NO_INPUT;
  const rides = new Array(aiCount + 1).fill(0);
  const prev = Array.from(world.surferState);
  for (let s = 0; s < 3600; s++) {
    for (let k = 1; k <= aiCount; k++) inputs[k] = agents[k - 1].decide(world, k);
    stepWorld(world, inputs);
    for (let k = 1; k <= aiCount; k++) {
      if (world.surferState[k] === SurferState.RIDE && prev[k] !== SurferState.RIDE) rides[k]++;
      prev[k] = world.surferState[k];
    }
  }
  return rides.slice(1);
}

describe('AI catch rates after the face fix (F1 bars)', () => {
  const bars: { kind: BathymetryKind; minAvg: number }[] = [
    { kind: 'point', minAvg: 15 },
    { kind: 'reef', minAvg: 14 },
    { kind: 'sandbar', minAvg: 9 },
    { kind: 'beach', minAvg: 11 }, // 13 -> 11 in the 2026-12-14 speed rebalance (see header)
  ];
  for (const { kind, minAvg } of bars) {
    it(
      `AI rides per 3 min on ${kind} average >= ${minAvg} (seed 7)`,
      () => {
        const rides = aiRides(kind, 7);
        const avg = rides.reduce((a, b) => a + b, 0) / rides.length;
        console.log(`[F1 bar ${kind}] ridesPerAI=${rides.join(',')} avg=${avg.toFixed(1)}`);
        expect(avg).toBeGreaterThanOrEqual(minAvg);
      },
      180000
    );
  }
});

describe('Player-like paddler on the point (F1)', () => {
  it(
    'catches a wave in at least 3 of 4 seeds by paddling straight at the face band',
    () => {
      let successes = 0;
      for (const seed of [3, 7, 21, 42]) {
        const world: WorldState = createWorld({ bathymetry: 'point', swell: SWELL, aiCount: 0 }, seed);
        let spot = findTakeoffSpot(world, 0.62);
        let caught = false;
        for (let s = 0; s < 3600 && !caught; s++) {
          if (s % 40 === 0) spot = findTakeoffSpot(world, 0.62);
          const st = world.surferState[0] as SurferState;
          let input: SurferInput = NO_INPUT;
          if (st === SurferState.PADDLE || st === SurferState.WAIT || st === SurferState.RETURN) {
            if (takeoffQuality(world, world.surferX[0], world.surferY[0])) {
              input = TAKEOFF_INPUT;
            } else {
              const dx = spot.x - world.surferX[0];
              const dy = spot.y - world.surferY[0];
              const d = Math.hypot(dx, dy);
              if (d > 5) input = { moveX: dx / d, moveY: dy / d, takeoff: false };
            }
          }
          stepWorld(world, [input]);
          if (world.surferCatches[0] >= 1) caught = true;
        }
        console.log(`[F1 paddler point seed${seed}] caught=${caught}`);
        if (caught) successes++;
      }
      expect(successes).toBeGreaterThanOrEqual(3);
    },
    300000
  );
});
