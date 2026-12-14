import { describe, expect, it } from 'vitest';
import { NO_INPUT } from '../src/contracts/types.ts';
import type { SurferInput } from '../src/contracts/types.ts';
import { SeededRng } from '../src/sim/prng.ts';
import { hashWorldState, replayRecording, startRecording } from '../src/sim/replay.ts';
import { createWorld, stepWorld } from '../src/sim/world.ts';
import type { CreateWorldOptions } from '../src/sim/world.ts';

describe('P0 deterministic replay', () => {
  it('replays a 600-step recorded session with bit-identical state hashes', () => {
    const options: CreateWorldOptions = {
      bathymetry: 'sandbar',
      swell: { heightM: 1.8, periodS: 9, directionDeg: 8 },
      aiCount: 2,
    };
    const seed = 1234;
    const checkpoints = new Set([100, 300, 600]);

    const world = createWorld(options, seed);
    const recorder = startRecording(world, options);
    const rng = new SeededRng(777);
    const liveHashes: number[] = [];

    for (let step = 0; step < 600; step++) {
      const playerInput: SurferInput = {
        moveX: rng.range(-1, 1),
        moveY: rng.range(-1, 1),
        takeoff: rng.next() < 0.05,
      };
      const inputs: SurferInput[] = [playerInput, NO_INPUT, NO_INPUT];
      recorder.record(inputs);
      stepWorld(world, inputs);
      if (checkpoints.has(world.stepCount)) {
        liveHashes.push(hashWorldState(world));
      }
    }

    const recorded = recorder.recording;
    const replayWorld = createWorld(options, seed);
    const replayHashes: number[] = [];
    for (let step = 0; step < recorded.inputs.length; step++) {
      stepWorld(replayWorld, recorded.inputs[step]);
      if (checkpoints.has(replayWorld.stepCount)) {
        replayHashes.push(hashWorldState(replayWorld));
      }
    }

    expect(replayHashes).toEqual(liveHashes);
    expect(hashWorldState(replayRecording(recorded))).toEqual(liveHashes[liveHashes.length - 1]);
    expect(replayWorld.stepCount).toBe(600);
  });
});

describe('state hash sensitivity (full-state raw-bit hash)', () => {
  const options: CreateWorldOptions = {
    bathymetry: 'sandbar',
    swell: { heightM: 1.8, periodS: 9, directionDeg: 8 },
    aiCount: 1,
  };

  function steppedWorld() {
    const world = createWorld(options, 42);
    for (let i = 0; i < 50; i++) {
      stepWorld(world, [NO_INPUT, NO_INPUT]);
    }
    return world;
  }

  /** Next representable float32 value above v (one ULP step). */
  function nextFloat32(v: number): number {
    const f = new Float32Array(1);
    const u = new Uint32Array(f.buffer);
    f[0] = v;
    u[0] = (u[0] + 1) >>> 0;
    return f[0];
  }

  it('identical worlds hash identically', () => {
    expect(hashWorldState(steppedWorld())).toBe(hashWorldState(steppedWorld()));
  });

  it('changes when the surfer position moves by one float32 ULP', () => {
    const world = steppedWorld();
    const before = hashWorldState(world);
    world.surferX[0] = nextFloat32(world.surferX[0]);
    expect(hashWorldState(world)).not.toBe(before);
  });

  it('changes when two different foam cells are swapped', () => {
    const world = steppedWorld();
    const foam = world.ocean.foam;
    foam[10] = 0.25;
    foam[20] = 0.75;
    const before = hashWorldState(world);
    const tmp = foam[10];
    foam[10] = foam[20];
    foam[20] = tmp;
    expect(hashWorldState(world)).not.toBe(before);
  });

  it('changes when a wave/ocean parameter changes', () => {
    const world = steppedWorld();
    const before = hashWorldState(world);
    world.swell.heightM += 0.1;
    expect(hashWorldState(world)).not.toBe(before);
  });

  it('changes when the ocean phase field changes in one cell', () => {
    const world = steppedWorld();
    const before = hashWorldState(world);
    const cosPhase = world.ocean.cosPhase;
    cosPhase[100] = nextFloat32(cosPhase[100]);
    expect(hashWorldState(world)).not.toBe(before);
  });
});
