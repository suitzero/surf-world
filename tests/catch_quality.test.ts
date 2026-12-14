import { describe, expect, it } from 'vitest';
import { NO_INPUT, SurferState } from '../src/contracts/types.ts';
import type { SurferInput, WorldState } from '../src/contracts/types.ts';
import { RuleAgent } from '../src/policies/ruleAgent.ts';
import { createWorld, stepWorld } from '../src/sim/world.ts';

/**
 * Regression guard for the 2026-12-14 playtest complaint "the AI never
 * seem to catch waves". Measurement that day (default world: sandbar,
 * seed 7, 3 AI, 10 sim-minutes) showed the opposite problem: 251 catches
 * but the MEDIAN ride lasted 0.05 s — one step — because the ride-exit
 * check sampled the wave face 7 m ahead on the ride's first step, and
 * the rule agent popped up on faces that died immediately. Catches were
 * constant but invisible. This test pins the fixed behaviour: regular
 * catches AND sustained rides (median ride, blip fraction).
 */
describe('AI catch quality (playtest regression)', () => {
  it(
    'rule agents catch regularly and most rides are sustained, not one-step blips',
    { timeout: 180000 },
    () => {
      const aiCount = 3;
      const world: WorldState = createWorld(
        {
          bathymetry: 'sandbar',
          swell: { heightM: 1.8, periodS: 9, directionDeg: 8 },
          aiCount,
        },
        7
      );
      const agents = Array.from({ length: aiCount }, (_, k) => new RuleAgent(k, aiCount));
      const inputs: SurferInput[] = new Array(world.numSurfers);
      const prev = new Uint8Array(world.numSurfers);
      prev.set(world.surferState);
      const rides: number[] = [];
      const STEPS = 6000; // 5 sim-minutes at dt = 0.05
      for (let s = 0; s < STEPS; s++) {
        inputs[0] = NO_INPUT;
        for (let k = 1; k <= aiCount; k++) {
          inputs[k] = agents[k - 1].decide(world, k);
        }
        stepWorld(world, inputs);
        for (let k = 1; k <= aiCount; k++) {
          if (prev[k] === SurferState.RIDE && world.surferState[k] !== SurferState.RIDE) {
            rides.push(world.surferRideTime[k]);
          }
          prev[k] = world.surferState[k];
        }
      }
      let catches = 0;
      for (let k = 1; k <= aiCount; k++) catches += world.surferCatches[k];
      rides.sort((a, b) => a - b);
      const median = rides.length > 0 ? rides[Math.floor(rides.length / 2)] : 0;
      const blipFrac =
        rides.length > 0 ? rides.filter((r) => r < 1).length / rides.length : 1;
      console.log(
        `[catch-quality] catches=${catches} rides=${rides.length} medianRide=${median.toFixed(2)}s blipFrac=${blipFrac.toFixed(2)}`
      );
      expect(catches).toBeGreaterThanOrEqual(25);
      expect(rides.length).toBeGreaterThanOrEqual(20);
      expect(median).toBeGreaterThanOrEqual(1.5);
      expect(blipFrac).toBeLessThanOrEqual(0.45);
    }
  );
});
