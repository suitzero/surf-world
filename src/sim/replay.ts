import type { SurferInput, WorldState } from '../contracts/types.ts';
import { createWorld, stepWorld } from './world.ts';
import type { CreateWorldOptions } from './world.ts';

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

function mix(h: number, v: number): number {
  return Math.imul(h ^ (v >>> 0), FNV_PRIME) >>> 0;
}

const f64Scratch = new Float64Array(1);
const f64Bits = new Uint32Array(f64Scratch.buffer);

/** Mix the exact IEEE-754 bits of a float64 value (both 32-bit halves). */
function mixFloat64(h: number, v: number): number {
  f64Scratch[0] = v;
  h = mix(h, f64Bits[0]);
  return mix(h, f64Bits[1]);
}

function mixString(h: number, s: string): number {
  h = mix(h, s.length);
  for (let i = 0; i < s.length; i++) {
    h = mix(h, s.charCodeAt(i));
  }
  return h;
}

/** Mix every element of a Float32Array as its raw 32-bit pattern, in order. */
function mixFloat32Array(h: number, arr: Float32Array): number {
  h = mix(h, arr.length);
  const bits = new Uint32Array(arr.buffer, arr.byteOffset, arr.length);
  for (let i = 0; i < bits.length; i++) {
    h = mix(h, bits[i]);
  }
  return h;
}

function mixUint8Array(h: number, arr: Uint8Array): number {
  h = mix(h, arr.length);
  for (let i = 0; i < arr.length; i++) {
    h = mix(h, arr[i]);
  }
  return h;
}

function mixUint16Array(h: number, arr: Uint16Array): number {
  h = mix(h, arr.length);
  for (let i = 0; i < arr.length; i++) {
    h = mix(h, arr[i]);
  }
  return h;
}

/**
 * Deterministic 32-bit FNV-1a hash over the FULL simulation state as raw bits:
 * step/PRNG/time, config, swell, bathymetry, every ocean field per cell
 * (including wave phase via cosPhase and the foam field per cell, not a sum),
 * and every per-surfer field. No value is rounded or quantized before hashing,
 * so any single-bit change anywhere in the state changes the hash.
 */
export function hashWorldState(world: WorldState): number {
  let h = FNV_OFFSET_BASIS;
  h = mix(h, world.seed);
  h = mix(h, world.stepCount);
  h = mix(h, world.rngState);
  h = mixFloat64(h, world.time);
  h = mix(h, world.numSurfers);

  const config = world.config;
  h = mix(h, config.gridW);
  h = mix(h, config.gridH);
  h = mixFloat64(h, config.cellM);
  h = mixFloat64(h, config.dt);
  h = mixFloat64(h, config.tideM);
  h = mixString(h, config.bathymetry);
  h = mix(h, config.aiCount);

  const swell = world.swell;
  h = mixFloat64(h, swell.heightM);
  h = mixFloat64(h, swell.periodS);
  h = mixFloat64(h, swell.directionDeg);

  const bathy = world.bathy;
  h = mixString(h, bathy.kind);
  h = mix(h, bathy.seed);
  h = mix(h, bathy.width);
  h = mix(h, bathy.height);
  h = mixFloat32Array(h, bathy.depth);

  const ocean = world.ocean;
  h = mixFloat32Array(h, ocean.tau);
  h = mixFloat32Array(h, ocean.groupTau);
  h = mixFloat32Array(h, ocean.speed);
  h = mixFloat32Array(h, ocean.amp);
  h = mixFloat32Array(h, ocean.depthEff);
  h = mixFloat32Array(h, ocean.cosPhase);
  h = mixFloat32Array(h, ocean.ratio);
  h = mixUint8Array(h, ocean.breaking);
  h = mixFloat32Array(h, ocean.foam);
  h = mixFloat32Array(h, ocean.face);

  h = mixFloat32Array(h, world.surferX);
  h = mixFloat32Array(h, world.surferY);
  h = mixFloat32Array(h, world.surferVX);
  h = mixFloat32Array(h, world.surferVY);
  h = mixFloat32Array(h, world.surferHeading);
  h = mixUint8Array(h, world.surferState);
  h = mixFloat32Array(h, world.surferStateTime);
  h = mixFloat32Array(h, world.surferStamina);
  h = mixFloat32Array(h, world.surferScore);
  h = mixUint16Array(h, world.surferCatches);
  h = mixUint16Array(h, world.surferWipeouts);
  h = mixFloat32Array(h, world.surferRideTime);
  h = mixFloat32Array(h, world.surferBestRide);
  h = mixFloat32Array(h, world.surferInsideTime);
  h = mixFloat32Array(h, world.rideDirX);
  h = mixFloat32Array(h, world.rideDirY);
  h = mixFloat32Array(h, world.surferTakeoffTime);
  h = mixFloat32Array(h, world.surferTakeoffX);
  h = mixFloat32Array(h, world.surferTakeoffY);
  h = mixFloat32Array(h, world.surferPeakDist);
  h = mixUint16Array(h, world.surferDropins);
  h = mixUint16Array(h, world.surferKnockouts);
  h = mixFloat32Array(h, world.surferKnockTime);
  h = mixFloat32Array(h, world.surferRideScoreStart);
  h = mixFloat32Array(h, world.surferBlockedTime);
  return h >>> 0;
}

/** Recorded initial config and per-step inputs for deterministic replay. */
export interface Recording {
  seed: number;
  options: CreateWorldOptions;
  inputs: SurferInput[][];
}

/** Captures per-step surfer inputs alongside the world's seed and options. */
export class Recorder {
  private readonly seed: number;
  private readonly options: CreateWorldOptions;
  private readonly inputs: SurferInput[][];

  constructor(world: WorldState, options: CreateWorldOptions) {
    this.seed = world.seed;
    this.options = options.swell
      ? { ...options, swell: { ...options.swell } }
      : { ...options };
    this.inputs = [];
  }

  record(inputs: readonly SurferInput[]): void {
    this.inputs.push(
      inputs.map((inp) => ({
        moveX: inp.moveX,
        moveY: inp.moveY,
        takeoff: inp.takeoff,
      }))
    );
  }

  get recording(): Recording {
    return {
      seed: this.seed,
      options: this.options,
      inputs: this.inputs,
    };
  }
}

export function startRecording(world: WorldState, options: CreateWorldOptions): Recorder {
  return new Recorder(world, options);
}

/** Rebuilds the world from a recording and replays every recorded step. */
export function replayRecording(recording: Recording): WorldState {
  const world = createWorld(recording.options, recording.seed);
  for (let step = 0; step < recording.inputs.length; step++) {
    stepWorld(world, recording.inputs[step]);
  }
  return world;
}
