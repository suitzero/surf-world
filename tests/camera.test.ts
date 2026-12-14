import { describe, expect, it } from 'vitest';
import { SurferState, WORLD_H_M, WORLD_W_M } from '../src/contracts/types.ts';
import {
  clampZoom,
  createCamera,
  FOLLOW_VIEW_H_M,
  pickSpectatorTarget,
  screenToWorld,
  setZoom,
  SpectatorDirector,
  SPECTATOR_IDLE_ZOOM,
  SPECTATOR_IDLE_SWITCH_SEC,
  SPECTATOR_MIN_DWELL_SEC,
  SPECTATOR_RIDE_ZOOM,
  SPECTATOR_SETTLE_SEC,
  updateCamera,
  viewHeightM,
  viewRect,
  worldToScreen,
  ZOOM_MAX,
  ZOOM_MIN,
  zoomBy,
} from '../src/render/camera.ts';
import type { CameraState } from '../src/render/camera.ts';
import { createWorld } from '../src/sim/world.ts';

describe('P2 camera', () => {
  it('round-trips worldToScreen and screenToWorld across camera modes and corners', () => {
    const canvasW = 768;
    const canvasH = 576;
    const cameras: CameraState[] = [
      createCamera('full'),
      { mode: 'follow', cx: 256, cy: 192, zoom: 1, zoomTarget: 1 },
      { mode: 'follow', cx: 20, cy: 370, zoom: 1, zoomTarget: 1 },
    ];
    const points: [number, number][] = [
      [0, 0],
      [256, 192],
      [511, 383],
      [100.5, 40.25],
    ];

    for (const cam of cameras) {
      for (const [wx, wy] of points) {
        const s = worldToScreen(cam, canvasW, canvasH, wx, wy);
        const w = screenToWorld(cam, canvasW, canvasH, s.x, s.y);
        expect(Math.abs(w.x - wx)).toBeLessThan(1e-6);
        expect(Math.abs(w.y - wy)).toBeLessThan(1e-6);
      }
    }
  });

  it('returns the full world rectangle in full mode at 768x576 aspect', () => {
    const cam = createCamera('full');
    expect(viewRect(cam, 768 / 576)).toEqual({
      x: 0,
      y: 0,
      w: 512,
      h: 384,
    });
  });

  it('clamps follow camera viewRect inside world bounds when tracking corner target', () => {
    const aspect = 768 / 576;
    const cam = createCamera('follow');
    for (let i = 0; i < 600; i++) {
      updateCamera(cam, 0, 0, 0, 0, 1 / 60, aspect);
      const rect = viewRect(cam, aspect);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(WORLD_W_M);
      expect(rect.y + rect.h).toBeLessThanOrEqual(WORLD_H_M);
    }
  });

  it('zoom: defaults to 1, setZoom clamps to [ZOOM_MIN, ZOOM_MAX], view shrinks as zoom grows', () => {
    const cam = createCamera('follow');
    expect(cam.zoom).toBe(1);
    expect(cam.zoomTarget).toBe(1);
    expect(viewHeightM(cam)).toBe(FOLLOW_VIEW_H_M);

    setZoom(cam, 2);
    expect(cam.zoomTarget).toBe(2);
    updateCamera(cam, 256, 192, 0, 0, 0, 768 / 576); // dt = 0 snaps
    expect(cam.zoom).toBe(2);
    expect(viewHeightM(cam)).toBe(FOLLOW_VIEW_H_M / 2);
    const rect = viewRect(cam, 768 / 576);
    expect(rect.h).toBeCloseTo(FOLLOW_VIEW_H_M / 2, 6);

    expect(clampZoom(100)).toBe(ZOOM_MAX);
    expect(clampZoom(0.01)).toBe(ZOOM_MIN);
    zoomBy(cam, 100);
    expect(cam.zoomTarget).toBe(ZOOM_MAX);
    zoomBy(cam, 0.0001);
    expect(cam.zoomTarget).toBe(ZOOM_MIN);
  });

  it('zoom: eases smoothly toward the target instead of jumping', () => {
    const cam = createCamera('follow');
    setZoom(cam, 2.5);
    let prev = cam.zoom;
    for (let i = 0; i < 600; i++) {
      updateCamera(cam, 256, 192, 0, 0, 1 / 60, 768 / 576);
      expect(cam.zoom).toBeGreaterThanOrEqual(prev);
      expect(cam.zoom).toBeLessThanOrEqual(2.5);
      prev = cam.zoom;
    }
    expect(Math.abs(cam.zoom - 2.5)).toBeLessThan(0.01);
  });

  it('spectator target: sticks with the current rider, else longest ride, else a takeoff', () => {
    const world = createWorld({ aiCount: 3 }, 7);
    // Nobody active: falls back to the player when there is no current target.
    expect(pickSpectatorTarget(world, -1)).toBe(0);
    expect(pickSpectatorTarget(world, 2)).toBe(2);

    // A takeoff beats idle surfers.
    world.surferState[3] = SurferState.TAKEOFF;
    expect(pickSpectatorTarget(world, -1)).toBe(3);

    // The longest current ride wins over a takeoff.
    world.surferState[1] = SurferState.RIDE;
    world.surferRideTime[1] = 2;
    world.surferState[2] = SurferState.RIDE;
    world.surferRideTime[2] = 5;
    expect(pickSpectatorTarget(world, -1)).toBe(2);

    // Stickiness: the current target keeps the camera while still riding,
    // even when another ride is longer.
    expect(pickSpectatorTarget(world, 1)).toBe(1);
    expect(SPECTATOR_RIDE_ZOOM).toBeGreaterThan(SPECTATOR_IDLE_ZOOM);
  });

  it('spectator director: never switches mid-ride, settles + dwells before switching', () => {
    const world = createWorld({ aiCount: 3 }, 7);
    const director = new SpectatorDirector();
    const step = (seconds: number): void => {
      const n = Math.round(seconds / 0.1);
      for (let s = 0; s < n; s++) director.update(world, 0.1);
    };

    // First pick lands on the only active surfer immediately.
    world.surferState[1] = SurferState.RIDE;
    world.surferRideTime[1] = 1;
    expect(director.update(world, 0.1)).toBe(1);

    // A longer ride elsewhere never steals the camera mid-ride.
    world.surferState[2] = SurferState.RIDE;
    world.surferRideTime[2] = 9;
    step(10);
    expect(director.target).toBe(1);

    // Ride 1 ends. Inside the settle window the camera stays put...
    world.surferState[1] = SurferState.PADDLE;
    step(SPECTATOR_SETTLE_SEC - 0.2);
    expect(director.target).toBe(1);
    // ...and once settle AND dwell are satisfied it moves to the rider.
    step(SPECTATOR_MIN_DWELL_SEC);
    expect(director.target).toBe(2);

    // Ride 2 ends too and nobody else is active: no switch, ever.
    world.surferState[2] = SurferState.PADDLE;
    step(30);
    expect(director.target).toBe(2);
  });

  it('spectator director: a long-idle target yields to a new rider', () => {
    const world = createWorld({ aiCount: 3 }, 7);
    const director = new SpectatorDirector();
    // Nobody active: initial pick is the player, who just paddles.
    expect(director.update(world, 0.1)).toBe(0);
    // A rider appears well past the idle threshold: switch promptly.
    for (let s = 0; s < SPECTATOR_IDLE_SWITCH_SEC * 10; s++) director.update(world, 0.1);
    world.surferState[3] = SurferState.TAKEOFF;
    expect(director.update(world, 0.1)).toBe(3);
  });

  it('spectator director: re-picks when the target falls out of range (world rebuilt smaller)', () => {
    const big = createWorld({ aiCount: 3 }, 7);
    const director = new SpectatorDirector();
    big.surferState[3] = SurferState.RIDE;
    big.surferRideTime[3] = 2;
    expect(director.update(big, 0.1)).toBe(3);
    const small = createWorld({ aiCount: 0 }, 7);
    expect(director.update(small, 0.1)).toBe(0);
  });

  it('converges within 0.5 m of clamped goal under exponential damping', () => {
    const aspect = 768 / 576;
    const cam = createCamera('follow');
    const targetX = 400;
    const targetY = 100;

    for (let i = 0; i < 600; i++) {
      updateCamera(cam, targetX, targetY, 0, 0, 1 / 60, aspect);
    }

    const rect = viewRect(cam, aspect);
    const clampedGoalX = Math.max(rect.w / 2, Math.min(WORLD_W_M - rect.w / 2, targetX));
    const clampedGoalY = Math.max(rect.h / 2, Math.min(WORLD_H_M - rect.h / 2, targetY));

    expect(Math.hypot(cam.cx - clampedGoalX, cam.cy - clampedGoalY)).toBeLessThan(0.5);
  });
});
