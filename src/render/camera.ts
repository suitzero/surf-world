import { SurferState, WORLD_H_M, WORLD_W_M } from '../contracts/types.ts';
import type { WorldState } from '../contracts/types.ts';

export type CameraMode = 'follow' | 'full' | 'spectator';

export interface CameraState {
  mode: CameraMode;
  cx: number;
  cy: number;
  /** Current magnification (1 = default framing). Eased toward zoomTarget. */
  zoom: number;
  /** Magnification the camera eases toward (buttons / wheel / pinch / spectator director). */
  zoomTarget: number;
}

export const FOLLOW_VIEW_H_M = WORLD_H_M * 0.45;

/** Zoom bounds: 0.55x pulls back to a wide view, 3.2x is a tight close-up. */
export const ZOOM_MIN = 0.55;
export const ZOOM_MAX = 3.2;
/** Spectator framing: pushed in while the followed surfer rides, wider while waiting. */
export const SPECTATOR_RIDE_ZOOM = 1.9;
export const SPECTATOR_IDLE_ZOOM = 0.85;

export function createCamera(mode: CameraMode): CameraState {
  return {
    mode,
    cx: WORLD_W_M / 2,
    cy: WORLD_H_M / 2,
    zoom: 1,
    zoomTarget: 1,
  };
}

export function clampZoom(zoom: number): number {
  return zoom < ZOOM_MIN ? ZOOM_MIN : zoom > ZOOM_MAX ? ZOOM_MAX : zoom;
}

export function setZoom(cam: CameraState, zoom: number): void {
  cam.zoomTarget = clampZoom(zoom);
}

export function zoomBy(cam: CameraState, factor: number): void {
  setZoom(cam, cam.zoomTarget * factor);
}

/** Ease the current zoom toward the target (same damping as pan). */
export function updateZoom(cam: CameraState, dt: number): void {
  if (dt <= 0) {
    cam.zoom = cam.zoomTarget;
    return;
  }
  const k = 1 - Math.exp(-dt / 0.18);
  cam.zoom += (cam.zoomTarget - cam.zoom) * k;
  if (Math.abs(cam.zoomTarget - cam.zoom) < 0.001) cam.zoom = cam.zoomTarget;
}

export function viewHeightM(cam: CameraState): number {
  const base = cam.mode === 'full' ? WORLD_H_M : FOLLOW_VIEW_H_M;
  return base / cam.zoom;
}

/** The most watchable active surfer: longest current ride, else anyone taking off, else -1. */
function bestActiveSurfer(world: WorldState): number {
  let best = -1;
  let bestRide = -1;
  for (let i = 0; i < world.numSurfers; i++) {
    if (
      world.surferState[i] === SurferState.RIDE &&
      world.surferRideTime[i] > bestRide
    ) {
      bestRide = world.surferRideTime[i];
      best = i;
    }
  }
  if (best >= 0) return best;
  for (let i = 0; i < world.numSurfers; i++) {
    if (world.surferState[i] === SurferState.TAKEOFF) return i;
  }
  return -1;
}

/**
 * Spectator director: choose which surfer the spectator camera watches.
 * Stays with the current target while it is taking off or riding; otherwise
 * picks the rider with the longest current ride, then anyone taking off,
 * then keeps the previous target (or the player when there is none).
 */
export function pickSpectatorTarget(world: WorldState, current: number): number {
  const valid = current >= 0 && current < world.numSurfers;
  if (valid) {
    const s = world.surferState[current] as SurferState;
    if (s === SurferState.RIDE || s === SurferState.TAKEOFF) return current;
  }
  const best = bestActiveSurfer(world);
  if (best >= 0) return best;
  return valid ? current : 0;
}

/** After a ride ends, keep watching the same surfer this long before any switch (s). */
export const SPECTATOR_SETTLE_SEC = 1.2;
/** Minimum time between spectator target switches (s). */
export const SPECTATOR_MIN_DWELL_SEC = 4;
/** A target that has not ridden for this long yields to an active rider (s). */
export const SPECTATOR_IDLE_SWITCH_SEC = 6;

/**
 * Stateful spectator director — the sticky version of pickSpectatorTarget.
 *
 * The stateless picker jumped to whoever caught a wave whenever the
 * current target was not mid-ride, so with several AI the camera hopped
 * every few seconds (2026-12-14 playtest: "follow cam keeps switching to
 * whichever AI catches — chaos"). This director locks on:
 *
 * - While the target is in TAKEOFF or RIDE the target NEVER changes.
 * - After the target's ride ends, a switch needs BOTH the settle time
 *   (SPECTATOR_SETTLE_SEC since the ride ended) and the minimum dwell
 *   (SPECTATOR_MIN_DWELL_SEC since the last switch) — or the idle
 *   threshold (target not riding for SPECTATOR_IDLE_SWITCH_SEC).
 * - A switch only ever lands on an active surfer (riding, else taking
 *   off), chosen by bestActiveSurfer; with nobody active the camera
 *   simply stays where it is.
 */
export class SpectatorDirector {
  /** Surfer index being watched (-1 = none picked yet). */
  target = -1;
  /** Seconds since the last target switch (starts ready: first pick is immediate). */
  private dwell = Number.POSITIVE_INFINITY;
  /** Seconds the current target has spent continuously NOT taking off / riding. */
  private idle = 0;

  reset(): void {
    this.target = -1;
    this.dwell = Number.POSITIVE_INFINITY;
    this.idle = 0;
  }

  /** Advance the director by dt seconds of world time; returns the target index. */
  update(world: WorldState, dt: number): number {
    this.dwell += dt;
    const valid = this.target >= 0 && this.target < world.numSurfers;
    if (!valid) {
      const best = bestActiveSurfer(world);
      this.target = best >= 0 ? best : 0;
      this.dwell = 0;
      this.idle = 0;
      return this.target;
    }
    const s = world.surferState[this.target] as SurferState;
    if (s === SurferState.RIDE || s === SurferState.TAKEOFF) {
      this.idle = 0;
      return this.target;
    }
    this.idle += dt;
    const settled = this.idle >= SPECTATOR_SETTLE_SEC && this.dwell >= SPECTATOR_MIN_DWELL_SEC;
    const longIdle = this.idle >= SPECTATOR_IDLE_SWITCH_SEC;
    if (settled || longIdle) {
      const best = bestActiveSurfer(world);
      if (best >= 0 && best !== this.target) {
        this.target = best;
        this.dwell = 0;
        this.idle = 0;
      }
    }
    return this.target;
  }
}

export function viewRect(
  cam: CameraState,
  aspect: number
): { x: number; y: number; w: number; h: number } {
  let h = viewHeightM(cam);
  let w = h * aspect;
  if (w > WORLD_W_M) {
    w = WORLD_W_M;
    h = w / aspect;
  }
  let x = cam.cx - w / 2;
  let y = cam.cy - h / 2;
  if (x < 0) x = 0;
  else if (x + w > WORLD_W_M) x = WORLD_W_M - w;
  if (y < 0) y = 0;
  else if (y + h > WORLD_H_M) y = WORLD_H_M - h;
  return { x, y, w, h };
}

export function worldToScreen(
  cam: CameraState,
  canvasW: number,
  canvasH: number,
  wx: number,
  wy: number
): { x: number; y: number } {
  const rect = viewRect(cam, canvasW / canvasH);
  return {
    x: ((wx - rect.x) / rect.w) * canvasW,
    y: ((wy - rect.y) / rect.h) * canvasH,
  };
}

export function screenToWorld(
  cam: CameraState,
  canvasW: number,
  canvasH: number,
  sx: number,
  sy: number
): { x: number; y: number } {
  const rect = viewRect(cam, canvasW / canvasH);
  return {
    x: rect.x + (sx / canvasW) * rect.w,
    y: rect.y + (sy / canvasH) * rect.h,
  };
}

export function updateCamera(
  cam: CameraState,
  targetX: number,
  targetY: number,
  lookX: number,
  lookY: number,
  dt: number,
  aspect: number
): void {
  const goalX = targetX + lookX;
  const goalY = targetY + lookY;
  if (dt <= 0) {
    cam.cx = goalX;
    cam.cy = goalY;
  } else {
    const k = 1 - Math.exp(-dt / 0.18);
    cam.cx += (goalX - cam.cx) * k;
    cam.cy += (goalY - cam.cy) * k;
  }
  updateZoom(cam, dt);

  const rect = viewRect(cam, aspect);
  const halfW = rect.w / 2;
  const halfH = rect.h / 2;

  if (rect.w >= WORLD_W_M) {
    cam.cx = WORLD_W_M / 2;
  } else {
    cam.cx = Math.max(halfW, Math.min(WORLD_W_M - halfW, cam.cx));
  }

  if (rect.h >= WORLD_H_M) {
    cam.cy = WORLD_H_M / 2;
  } else {
    cam.cy = Math.max(halfH, Math.min(WORLD_H_M - halfH, cam.cy));
  }
}
