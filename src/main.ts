import './style.css';
import { initAudio, isMuted, playSfx, setMuted, startBgm } from './audio/audioEngine.ts';
import { NO_INPUT, SurferState, WORLD_H_M, WORLD_W_M } from './contracts/types.ts';
import type { Bathymetry, BathymetryKind, SurferInput, WorldState } from './contracts/types.ts';
import { initTerrainStudio } from './editor/terrainStudio.ts';
import { initOceanLab } from './lab/oceanLab.ts';
import { RuleAgent } from './policies/ruleAgent.ts';
import type { CameraMode } from './render/camera.ts';
import { SurfRenderer, surferColor, surferLabel } from './render/canvasRenderer.ts';
import { createWorld, stepWorld } from './sim/world.ts';

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element #${id}`);
  return el as T;
}

// --- Settings (mirrors the HUD controls) ---
let seed = 7;
let bathyKind: BathymetryKind = 'sandbar';
let customBathy: Bathymetry | null = null;
let swellHeight = 1.8;
let swellPeriod = 9;
let swellDirection = 8;
let tide = 0;
let aiCount = 3;

const CAMERA_KEY = 'surf-world-camera-mode';

function loadCameraMode(): CameraMode {
  try {
    const saved = localStorage.getItem(CAMERA_KEY);
    return saved === 'full' || saved === 'spectator' ? saved : 'follow';
  } catch {
    return 'follow';
  }
}

function saveCameraMode(mode: CameraMode): void {
  try {
    localStorage.setItem(CAMERA_KEY, mode);
  } catch {
    // Ignore storage errors (e.g. private browsing).
  }
}

let world!: WorldState; // assigned by buildWorld() before any use
let agents: RuleAgent[] = [];
let renderer: SurfRenderer | undefined;

function buildWorld(): void {
  world = createWorld(
    {
      bathymetry: bathyKind,
      bathymetryField: customBathy ?? undefined,
      swell: { heightM: swellHeight, periodS: swellPeriod, directionDeg: swellDirection },
      tideM: tide,
      aiCount,
    },
    seed
  );
  agents = [];
  for (let i = 1; i < world.numSurfers; i++) {
    agents.push(new RuleAgent(i - 1, aiCount));
  }
  renderer?.snapToPlayer(world);
  seedLabel.textContent = `seed ${seed}`;
  setStatus('Paddle out. WASD / arrows / drag.');
}

// --- DOM ---
const canvas = getEl<HTMLCanvasElement>('surf-canvas');
const statusMsg = getEl<HTMLElement>('status-msg');
const hudScore = getEl<HTMLElement>('hud-score');
const hudCatches = getEl<HTMLElement>('hud-catches');
const hudBest = getEl<HTMLElement>('hud-best');
const hudStaminaFill = getEl<HTMLElement>('hud-stamina-fill');
const hudFps = getEl<HTMLElement>('hud-fps');
const hudSimMs = getEl<HTMLElement>('hud-simms');
const seedLabel = getEl<HTMLElement>('seed-label');
const btnCamera = getEl<HTMLButtonElement>('btn-camera');
const btnSound = getEl<HTMLButtonElement>('btn-sound');
const rideBanner = getEl<HTMLElement>('ride-banner');
const catchBanner = getEl<HTMLElement>('catch-banner');
const eventFeed = getEl<HTMLElement>('event-feed');
const startOverlay = getEl<HTMLElement>('start-overlay');
const btnStart = getEl<HTMLButtonElement>('btn-start');
const btnStartBig = getEl<HTMLButtonElement>('btn-start-big');
const btnZoomIn = getEl<HTMLButtonElement>('btn-zoom-in');
const btnZoomOut = getEl<HTMLButtonElement>('btn-zoom-out');

function setStatus(msg: string): void {
  statusMsg.textContent = msg;
}

function syncCameraButton(): void {
  if (!renderer) return;
  btnCamera.textContent =
    renderer.cameraMode === 'follow'
      ? '📷 CAMERA: FOLLOW'
      : renderer.cameraMode === 'spectator'
        ? '📷 CAMERA: SPECTATOR'
        : '📷 CAMERA: FULL';
}

function toggleCamera(): void {
  if (!renderer) return;
  const mode = renderer.toggleCameraMode();
  saveCameraMode(mode);
  syncCameraButton();
  if (mode === 'follow') {
    renderer.snapToPlayer(world);
  }
  playSfx('click');
}

function syncSoundButton(): void {
  btnSound.textContent = isMuted() ? '🔇 SOUND: OFF' : '🔊 SOUND: ON';
}

const unlockAudio = (): void => {
  initAudio();
  startBgm();
};
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

buildWorld();
renderer = new SurfRenderer(canvas, world.config.gridW, world.config.gridH, loadCameraMode());
renderer.snapToPlayer(world);
syncCameraButton();
btnCamera.addEventListener('click', toggleCamera);
syncSoundButton();
btnSound.addEventListener('click', () => {
  setMuted(!isMuted());
  syncSoundButton();
});
btnZoomIn.addEventListener('click', () => {
  renderer?.zoomBy(1.3);
  playSfx('click');
});
btnZoomOut.addEventListener('click', () => {
  renderer?.zoomBy(1 / 1.3);
  playSfx('click');
});

// --- Human play session ---
// Until START is pressed the human surfer idles and the spectator camera
// watches the AI (attract mode). START rebuilds the world and hands over
// control with the follow camera.
let started = false;

function startPlay(): void {
  started = true;
  startOverlay.hidden = true;
  buildWorld();
  renderer?.setCameraMode('follow');
  saveCameraMode('follow');
  syncCameraButton();
  renderer?.snapToPlayer(world);
  setStatus('🏄 You are in! Paddle with WASD / arrows / drag — SPACE (or paddle ↓) on a face to take off.');
  playSfx('click');
}

btnStart.addEventListener('click', startPlay);
btnStartBig.addEventListener('click', startPlay);

// Attract mode on load: spectator camera until the human starts.
renderer.setCameraMode('spectator');
syncCameraButton();

// --- Player input: keyboard + pointer drag ---
const heldKeys = new Set<string>();
let pointerActive = false;
let pointerX = 0;
let pointerY = 0;
let takeoffQueued = false;

function canvasToWorld(clientX: number, clientY: number): { x: number; y: number } {
  if (renderer) return renderer.clientToWorld(clientX, clientY);
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * WORLD_W_M,
    y: ((clientY - rect.top) / rect.height) * WORLD_H_M,
  };
}

// Multi-pointer tracking: one pointer = paddle drag, two = pinch zoom.
const activePointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;

function currentPinchDist(): number {
  const pts = [...activePointers.values()];
  return pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) {
    pinchDist = currentPinchDist();
    pointerActive = false; // pinch replaces the paddle drag
  } else if (activePointers.size === 1) {
    pointerActive = true;
    const p = canvasToWorld(e.clientX, e.clientY);
    pointerX = p.x;
    pointerY = p.y;
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) {
    const d = currentPinchDist();
    if (pinchDist > 0 && d > 0) renderer?.zoomBy(d / pinchDist);
    pinchDist = d;
    return;
  }
  if (!pointerActive) return;
  const p = canvasToWorld(e.clientX, e.clientY);
  pointerX = p.x;
  pointerY = p.y;
});
const endPointer = (e: PointerEvent): void => {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchDist = 0;
  if (activePointers.size === 0) pointerActive = false;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    renderer?.zoomBy(Math.exp(-e.deltaY * 0.0012));
  },
  { passive: false }
);

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    takeoffQueued = true;
    return;
  }
  if (e.code === 'KeyC') {
    toggleCamera();
    return;
  }
  if (
    ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)
  ) {
    e.preventDefault();
    heldKeys.add(e.code);
  }
});
window.addEventListener('keyup', (e) => {
  heldKeys.delete(e.code);
});

function playerInput(): SurferInput {
  let moveX = 0;
  let moveY = 0;
  if (heldKeys.has('ArrowLeft') || heldKeys.has('KeyA')) moveX -= 1;
  if (heldKeys.has('ArrowRight') || heldKeys.has('KeyD')) moveX += 1;
  if (heldKeys.has('ArrowUp') || heldKeys.has('KeyW')) moveY -= 1;
  if (heldKeys.has('ArrowDown') || heldKeys.has('KeyS')) moveY += 1;
  if (moveX === 0 && moveY === 0 && pointerActive) {
    const dx = pointerX - world.surferX[0];
    const dy = pointerY - world.surferY[0];
    const dist = Math.hypot(dx, dy);
    if (dist > 6) {
      moveX = dx / dist;
      moveY = dy / dist;
    }
  }
  const input: SurferInput = { moveX, moveY, takeoff: takeoffQueued };
  takeoffQueued = false;
  return input;
}

// --- Controls wiring ---
const selBathy = getEl<HTMLSelectElement>('sel-bathy');
selBathy.addEventListener('change', () => {
  if (selBathy.value === 'custom') {
    buildWorld();
    return;
  }
  customBathy = null;
  bathyKind = selBathy.value as BathymetryKind;
  buildWorld();
});

function bindSlider(
  id: string,
  valId: string,
  fmt: (v: number) => string,
  apply: (v: number) => void
): void {
  const el = getEl<HTMLInputElement>(id);
  const val = getEl<HTMLElement>(valId);
  el.addEventListener('input', () => {
    val.textContent = fmt(parseFloat(el.value));
  });
  el.addEventListener('change', () => {
    apply(parseFloat(el.value));
    buildWorld();
  });
}

bindSlider('rng-height', 'val-height', (v) => `${v.toFixed(1)} m`, (v) => (swellHeight = v));
bindSlider('rng-period', 'val-period', (v) => `${v.toFixed(1)} s`, (v) => (swellPeriod = v));
bindSlider('rng-direction', 'val-direction', (v) => `${v.toFixed(0)}°`, (v) => (swellDirection = v));
bindSlider('rng-tide', 'val-tide', (v) => `${v.toFixed(2)} m`, (v) => (tide = v));
bindSlider('rng-ai', 'val-ai', (v) => `${v.toFixed(0)}`, (v) => (aiCount = Math.round(v)));

getEl<HTMLButtonElement>('btn-restart').addEventListener('click', () => {
  playSfx('click');
  seed = (seed + 1) >>> 0;
  buildWorld();
});

// --- Fixed-step loop with measured FPS / sim ms ---
let lastFrame = performance.now();
let accumulator = 0;
let fpsFrames = 0;
let fpsTime = 0;
let simMsAvg = 0;
let lastPlayerState: SurferState = SurferState.PADDLE;
let bannerWorld: WorldState | null = null;
let bannerPrevState: SurferState = SurferState.PADDLE;
let rideScoreStart = 0;
let bannerFlashUntil = 0;
let bannerFlashText = '';
let bannerFlashClass = '';

function updateRideBanner(): void {
  if (world !== bannerWorld) {
    bannerWorld = world;
    bannerPrevState = world.surferState[0] as SurferState;
    bannerFlashUntil = 0;
    rideBanner.hidden = true;
    return;
  }
  const state = world.surferState[0] as SurferState;
  if (state === SurferState.RIDE && bannerPrevState !== SurferState.RIDE) {
    rideScoreStart = world.surferScore[0];
  }
  if (
    bannerPrevState === SurferState.RIDE &&
    state !== SurferState.RIDE &&
    world.surferRideTime[0] > 0.05
  ) {
    const pts = Math.max(0, Math.round(world.surferScore[0] - rideScoreStart));
    const t = world.surferRideTime[0].toFixed(1);
    if (state === SurferState.WIPEOUT) {
      bannerFlashText = `💥 Wipeout — ride ${t}s, ${pts} pts`;
      bannerFlashClass = 'wipeout';
    } else {
      bannerFlashText = `✅ Ride complete — ${t}s, ${pts} pts`;
      bannerFlashClass = 'complete';
    }
    bannerFlashUntil = performance.now() + 2200;
  }
  bannerPrevState = state;
  if (state === SurferState.RIDE) {
    const pts = Math.max(0, Math.round(world.surferScore[0] - rideScoreStart));
    rideBanner.textContent = `🏄 RIDE ${world.surferRideTime[0].toFixed(1)}s · ${pts} pts`;
    rideBanner.className = 'ride-banner live';
    rideBanner.hidden = false;
  } else if (performance.now() < bannerFlashUntil) {
    rideBanner.textContent = bannerFlashText;
    rideBanner.className = `ride-banner ${bannerFlashClass}`;
    rideBanner.hidden = false;
  } else {
    rideBanner.hidden = true;
  }
}

// --- Catch announcements (any surfer) ---
// A catch = entering RIDE. The user could not tell whether the AI were
// catching waves, so every catch gets a feed entry plus a small toast in
// the corner (the original big centre banner covered the ride itself —
// 2026-12-14 playtest — so it is small and brief now; the feed persists).
let catchWorld: WorldState | null = null;
let prevSurferStates = new Uint8Array(0);
let catchBannerUntil = 0;

function simClock(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function announceCatch(i: number): void {
  const label = surferLabel(i);
  catchBanner.textContent =
    i === 0 ? '🌊 CAUGHT! YOU are riding!' : `🌊 CAUGHT! ${label} is riding!`;
  catchBanner.style.borderColor = surferColor(i);
  catchBannerUntil = performance.now() + 1200;
  catchBanner.hidden = false;
  const item = document.createElement('div');
  item.className = 'event-item';
  item.style.borderLeftColor = surferColor(i);
  item.textContent = `🏄 ${label} caught a wave · ${simClock(world.time)}`;
  eventFeed.prepend(item);
  while (eventFeed.children.length > 6) {
    eventFeed.lastElementChild?.remove();
  }
}

function updateCatchEvents(): void {
  if (world !== catchWorld) {
    catchWorld = world;
    if (prevSurferStates.length !== world.numSurfers) {
      prevSurferStates = new Uint8Array(world.numSurfers);
    }
    prevSurferStates.set(world.surferState);
    catchBannerUntil = 0;
    catchBanner.hidden = true;
    eventFeed.replaceChildren();
    return;
  }
  for (let i = 0; i < world.numSurfers; i++) {
    const now = world.surferState[i] as SurferState;
    if (now === SurferState.RIDE && prevSurferStates[i] !== SurferState.RIDE) {
      announceCatch(i);
    }
    prevSurferStates[i] = now;
  }
  if (catchBannerUntil > 0 && performance.now() >= catchBannerUntil) {
    catchBanner.hidden = true;
    catchBannerUntil = 0;
  }
}

function updateHud(): void {
  hudScore.textContent = String(Math.round(world.surferScore[0]));
  hudCatches.textContent = String(world.surferCatches[0]);
  hudBest.textContent = `${world.surferBestRide[0].toFixed(1)}s`;
  const stam = Math.round(world.surferStamina[0]);
  hudStaminaFill.style.width = `${stam}%`;
  hudStaminaFill.style.backgroundColor = stam > 30 ? 'var(--accent)' : 'var(--danger)';
  const state = world.surferState[0] as SurferState;
  if (state !== lastPlayerState) {
    if (state === SurferState.RIDE) {
      setStatus('🏄 Riding! Stay ahead of the foam.');
      playSfx('ride');
    } else if (state === SurferState.WIPEOUT) {
      setStatus('💥 Wiped out! Paddling back out…');
      playSfx('wipeout');
    } else if (state === SurferState.TAKEOFF) {
      setStatus('⚡ Takeoff!');
      playSfx('takeoff');
    } else if (state === SurferState.KICKOUT) {
      playSfx('kickout');
    }
    lastPlayerState = state;
  }
}

function frame(now: number): void {
  const elapsed = Math.min(0.25, (now - lastFrame) / 1000);
  lastFrame = now;
  accumulator += elapsed;
  const dt = world.config.dt;
  let steps = 0;
  const t0 = performance.now();
  while (accumulator >= dt && steps < 12) {
    const inputs: SurferInput[] = new Array(world.numSurfers);
    inputs[0] = started ? playerInput() : NO_INPUT;
    const playerState = world.surferState[0] as SurferState;
    if (
      (inputs[0].moveX !== 0 || inputs[0].moveY !== 0) &&
      (playerState === SurferState.PADDLE || playerState === SurferState.RETURN)
    ) {
      playSfx('paddle');
    }
    for (let i = 1; i < world.numSurfers; i++) {
      inputs[i] = agents[i - 1].decide(world, i);
    }
    stepWorld(world, inputs);
    accumulator -= dt;
    steps++;
  }
  if (steps > 0) {
    const ms = performance.now() - t0;
    simMsAvg = simMsAvg * 0.9 + ms * 0.1;
  }
  renderer?.render(world, elapsed);
  updateHud();
  updateRideBanner();
  updateCatchEvents();
  fpsFrames++;
  fpsTime += elapsed;
  if (fpsTime >= 0.5) {
    hudFps.textContent = String(Math.round(fpsFrames / fpsTime));
    hudSimMs.textContent = simMsAvg.toFixed(2);
    fpsFrames = 0;
    fpsTime = 0;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

initOceanLab(() => ({
  kind: bathyKind,
  seed,
  swell: { heightM: swellHeight, periodS: swellPeriod, directionDeg: swellDirection },
  tideM: tide,
}));

initTerrainStudio({
  onSurfIt: (bathy) => {
    customBathy = bathy;
    if (!selBathy.querySelector('option[value="custom"]')) {
      const opt = document.createElement('option');
      opt.value = 'custom';
      opt.textContent = 'Custom (Terrain Studio)';
      selBathy.appendChild(opt);
    }
    selBathy.value = 'custom';
    buildWorld();
    canvas.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setStatus('🏄 Surfing your custom terrain — built in the Terrain Studio.');
  },
});
