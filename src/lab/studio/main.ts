/**
 * Wave Studio page wiring: preset + swell controls, camera presets
 * (side cut / front / top / lineup) with orbit, slow motion, readouts.
 */
import { BREAKS, LX, LZ, PRESETS } from './bathy.ts';
import type { StudioPreset, StudioTerrain } from './bathy.ts';
import { findRips } from './rips.ts';
import type { Lane } from './rips.ts';
import { compileTerrain } from './terrain.ts';
import { decodeShared, encodeShared } from '../../gfl/share.ts';
import { CurrentField } from './currents.ts';
import { OrbitalField } from './orbital.ts';
import { ARROW_M_PER_MS, NOW_M_PER_MS, OverlayBuilder, SectionPanel } from './overlay.ts';
import type { SectionOnset } from './overlay.ts';
import { Spray, StudioRenderer } from './render.ts';
import type { CameraState } from './render.ts';
import { SurfaceBuilder } from './surface.ts';
import { NS, SLICE_DZ, WaveModel, breakerName, peelVerdict, sliceZ } from './waves.ts';
import type { WaveSummary } from './waves.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

const canvas = $<HTMLCanvasElement>('cv');
const renderer = new StudioRenderer(canvas);
const surface = new SurfaceBuilder();
const spray = new Spray();

const params = new URLSearchParams(location.search);
function presetDir(id: string | null): number {
  return PRESETS.find((p) => p.id === id)?.dir ?? 0;
}
// A link can carry its own terrain: studio.html#code=... (same format as the GFL playground).
const shared = decodeShared(location.hash.slice(1));
const asked = PRESETS.find((p) => p.id === params.get('preset'))?.id ?? 'reef';
const state = {
  preset: (shared !== null ? 'custom' : asked) as StudioTerrain,
  /** GFL source of the terrain on screen. */
  code: shared ?? BREAKS[asked],
  height: Number(params.get('h') ?? 1.8),
  period: Number(params.get('t') ?? 12),
  dir: Number(params.get('dir') ?? presetDir(params.get('preset'))),
  sets: true,
  speed: Number(params.get('speed') ?? 0.6),
  paused: false,
  cut: false,
  cutSlice: NS >> 1,
  section: window.innerWidth > 820,
  flowSurface: false,
  flowBottom: false,
  /** Arrows show the water right now (waves included), not just the mean current. */
  flowNow: true,
  seed: 7,
};

let model: WaveModel;
let currents: CurrentField;
const overlay = new OverlayBuilder();
const orbital = new OrbitalField();
const sectionPanel = new SectionPanel($<HTMLCanvasElement>('section'));
const sectionOnsets: SectionOnset[][] = Array.from({ length: NS }, () => []);

/** Feed break onsets to the break map and the per-section history. */
function drainOnsets(): void {
  const on = model.onsets.splice(0);
  if (!on.length) return;
  renderer.addOnsets(on);
  for (let k = 0; k < on.length; k += 3) {
    const j = Math.min(NS - 1, Math.max(0, Math.floor(on[k + 1] / SLICE_DZ)));
    const list = sectionOnsets[j];
    list.push({ x: on[k], hol: on[k + 2], t: model.t });
    if (list.length > 24) list.shift();
  }
}

/** One wave-model step plus the current solver's forcing. */
function stepSim(dt: number): void {
  model.step(dt);
  currents.accumulate(model, dt);
  if (currents.pending() >= 0.3) currents.update();
}

function rebuild(): void {
  const bathy = compileTerrain(state.code);
  model = new WaveModel(
    bathy,
    { heightM: state.height, periodS: state.period, directionDeg: state.dir, sets: state.sets },
    state.seed
  );
  renderer.setBathymetry(bathy);
  surface.foam.v.fill(0);
  spray.count = 0;
  // Pre-roll so waves are already arriving when the page shows.
  currents = new CurrentField(model);
  for (const l of sectionOnsets) l.length = 0;
  const pre = Number(params.get('preroll') ?? 36);
  for (let t = 0; t < pre; t += 1 / 30) {
    model.step(1 / 30);
    currents.accumulate(model, 1 / 30);
    // Spin the circulation up faster than real time while pre-rolling.
    if (currents.pending() >= 1) currents.update(t > 12 ? 6 : 1);
  }
  drainOnsets();
  model.splashes.length = 0;
  $('preset-note').textContent = PRESETS.find((p) => p.id === state.preset)?.note ?? 'your own terrain, written in GFL';
}

// ---------------------------------------------------------------- camera

type ViewName = 'side' | 'front' | 'top' | 'lineup';
const cam: CameraState = { eye: [0, 0, 0], target: [0, 0, 0], fov: 40 };
let orbit = { yaw: 0, pitch: 0.3, dist: 80 };
let anim: { from: CameraState; to: CameraState; t: number } | null = null;
let currentView: ViewName = (params.get('view') as ViewName) || 'lineup';

function focus(): { x: number; z: number; slice: number } {
  const s: WaveSummary | undefined = model.summaries[model.summaries.length - 1];
  if (s) return { x: s.peakX, z: sliceZ(s.peakSlice), slice: s.peakSlice };
  return { x: 165, z: LZ / 2, slice: NS >> 1 };
}

function viewCamera(v: ViewName): CameraState {
  const f = focus();
  switch (v) {
    case 'side':
      return { eye: [f.x + 12, 1.3, f.z + 28], target: [f.x + 12, 0.2, f.z], fov: 36 };
    case 'front':
      return { eye: [f.x + 55, 4.5, f.z], target: [f.x - 5, 1.2, f.z], fov: 50 };
    case 'top':
      return { eye: [LX / 2 + 10, 250, LZ / 2 + 0.01], target: [LX / 2 + 10, 0, LZ / 2], fov: 50 };
    case 'lineup':
      return { eye: [f.x + 16, 3.2, f.z + 30], target: [f.x - 3, 1.4, f.z + 4], fov: 50 };
  }
}

let following = false;
const follow = { x: 0, z: 0, H: 2, dir: 1, slope: 0, init: false };
let showBreak = true;

/** Channel-side camera looking back into the curl of the active section. */
function followCamera(): CameraState {
  const { x, z, H, dir, slope } = follow;
  const s = Math.max(1.2, H);
  // Crest normal n (toward shore) and tangent t (toward +z) in the x-z plane.
  const len = Math.hypot(1, slope);
  const nx = 1 / len;
  const nz = -slope / len;
  const tx = slope / len;
  const tz = 1 / len;
  const a = 9 * s; // in front of the face
  // Ahead along the peel, on the shoulder side — kept inside the strip.
  const room = dir > 0 ? LZ - 8 - z : z - 8;
  const b = Math.max(0, Math.min(8.5 * s, room)) * dir;
  return {
    eye: [x + nx * a + tx * b, 1.5 * s + 0.8, z + nz * a + tz * b],
    target: [x + nx * 0.9 * s - tx * dir * 1.5 * s, 0.5 * s, z + nz * 0.9 * s - tz * dir * 1.5 * s],
    fov: 52,
  };
}

function setView(v: ViewName, instant = false): void {
  currentView = v;
  renderer.breakOnWater = v === 'top' && showBreak;
  following = v === 'lineup';
  if (v === 'side') {
    state.cut = true;
    state.cutSlice = focus().slice;
  } else if (state.cut && !cutPinned) {
    state.cut = false;
  }
  syncCutUi();
  const to = viewCamera(v);
  if (instant) {
    Object.assign(cam, to);
    syncOrbitFromCam();
  } else {
    anim = { from: { eye: [...cam.eye], target: [...cam.target], fov: cam.fov }, to, t: 0 };
  }
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === v);
  });
}

function syncOrbitFromCam(): void {
  const dx = cam.eye[0] - cam.target[0];
  const dy = cam.eye[1] - cam.target[1];
  const dz = cam.eye[2] - cam.target[2];
  const dist = Math.hypot(dx, dy, dz);
  orbit = { yaw: Math.atan2(dz, dx), pitch: Math.asin(dy / dist), dist };
}

function applyOrbit(): void {
  const { yaw, pitch, dist } = orbit;
  cam.eye = [
    cam.target[0] + dist * Math.cos(pitch) * Math.cos(yaw),
    cam.target[1] + dist * Math.sin(pitch),
    cam.target[2] + dist * Math.cos(pitch) * Math.sin(yaw),
  ];
}

// Pointer orbit / pan / pinch.
const pointers = new Map<number, { x: number; y: number }>();
let pinchDist = 0;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  anim = null;
});
canvas.addEventListener('pointerup', (e) => {
  pointers.delete(e.pointerId);
  pinchDist = 0;
});
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  if (Math.abs(dx) + Math.abs(dy) > 2) following = false;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist) orbit.dist = Math.min(600, Math.max(4, orbit.dist * (pinchDist / d)));
    pinchDist = d;
    applyOrbit();
    return;
  }
  if (e.buttons & 2 || e.shiftKey) {
    // Pan in the ground plane.
    const s = orbit.dist * 0.0025;
    const cy = Math.cos(orbit.yaw);
    const sy = Math.sin(orbit.yaw);
    cam.target[0] += (-sy * dx - cy * dy) * s;
    cam.target[2] += (cy * dx - sy * dy) * s;
  } else {
    orbit.yaw += dx * 0.005;
    orbit.pitch = Math.min(1.5, Math.max(-0.05, orbit.pitch + dy * 0.004));
  }
  applyOrbit();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    anim = null;
    following = false;
    orbit.dist = Math.min(600, Math.max(4, orbit.dist * Math.exp(e.deltaY * 0.001)));
    applyOrbit();
  },
  { passive: false }
);

// ---------------------------------------------------------------- UI

const sel = $<HTMLSelectElement>('sel-preset');
for (const p of PRESETS) {
  const o = document.createElement('option');
  o.value = p.id;
  o.textContent = p.label;
  sel.appendChild(o);
}
const customOption = document.createElement('option');
customOption.value = 'custom';
customOption.textContent = 'Custom (your GFL)';
customOption.hidden = state.preset !== 'custom';
sel.appendChild(customOption);
sel.value = state.preset;
sel.addEventListener('change', () => {
  // Follow the spot's suggested swell angle unless the user has set their own.
  const own = state.dir !== presetDir(state.preset);
  state.preset = sel.value as StudioTerrain;
  if (state.preset !== 'custom') {
    state.code = BREAKS[state.preset as StudioPreset];
    customCode = null;
    customOption.hidden = true;
    showCode();
  }
  if (!own) {
    state.dir = presetDir(state.preset);
    showDir();
  }
  rebuild();
  setView(currentView);
});

function bindRange(id: string, key: 'height' | 'period' | 'dir' | 'speed', fmt: (v: number) => string, live: boolean): () => void {
  const el = $<HTMLInputElement>(id);
  const out = $(id + '-v');
  const show = () => {
    el.value = String(state[key]);
    out.textContent = fmt(state[key]);
  };
  show();
  el.addEventListener('input', () => {
    state[key] = Number(el.value);
    out.textContent = fmt(state[key]);
    if (live && model) {
      model.swell.heightM = state.height;
      model.swell.periodS = state.period;
      model.swell.directionDeg = state.dir;
    }
  });
  if (!live) el.addEventListener('change', () => rebuild());
  return show;
}
bindRange('rng-height', 'height', (v) => `${v.toFixed(1)} m`, true);
bindRange('rng-period', 'period', (v) => `${v.toFixed(0)} s`, true);
const showDir = bindRange('rng-dir', 'dir', (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}°`, true);
bindRange('rng-speed', 'speed', (v) => `${v.toFixed(2)}×`, true);

document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
  b.addEventListener('click', () => setView(b.dataset.view as ViewName))
);

let cutPinned = false;
const cutBtn = $<HTMLButtonElement>('btn-cut');
const cutRange = $<HTMLInputElement>('rng-cut');
cutRange.max = String(NS - 1);
function syncCutUi(): void {
  cutBtn.classList.toggle('active', state.cut);
  cutRange.value = String(state.cutSlice);
  cutRange.disabled = !state.cut;
}
cutBtn.addEventListener('click', () => {
  state.cut = !state.cut;
  cutPinned = state.cut;
  syncCutUi();
});
cutRange.addEventListener('input', () => {
  state.cutSlice = Number(cutRange.value);
  if (currentView === 'side') {
    const z = sliceZ(state.cutSlice);
    const dz = z - cam.target[2];
    cam.target[2] += dz;
    cam.eye[2] += dz;
    syncOrbitFromCam();
  }
});

const contourBtn = $<HTMLButtonElement>('btn-contours');
contourBtn.classList.toggle('active', renderer.contours);
contourBtn.addEventListener('click', () => {
  renderer.contours = !renderer.contours;
  contourBtn.classList.toggle('active', renderer.contours);
});
const breakBtn = $<HTMLButtonElement>('btn-break');
breakBtn.classList.toggle('active', showBreak);
breakBtn.addEventListener('click', () => {
  showBreak = !showBreak;
  breakBtn.classList.toggle('active', showBreak);
  renderer.showBreak = showBreak;
  renderer.breakOnWater = currentView === 'top' && showBreak;
});
$('btn-clear-map').addEventListener('click', () => {
  renderer.breakMap.fill(0);
  renderer.breakDirty = true;
});
const setsBtn = $<HTMLButtonElement>('btn-sets');
setsBtn.classList.toggle('active', state.sets);
setsBtn.addEventListener('click', () => {
  state.sets = !state.sets;
  model.swell.sets = state.sets;
  setsBtn.classList.toggle('active', state.sets);
});
const playBtn = $<HTMLButtonElement>('btn-play');
playBtn.addEventListener('click', () => {
  state.paused = !state.paused;
  playBtn.textContent = state.paused ? '▶' : '❚❚';
});
$('btn-panel').addEventListener('click', () => document.body.classList.toggle('panel-hidden'));

// ---------------------------------------------------------------- terrain code

const codeEl = $<HTMLTextAreaElement>('code-src');
const codeMsg = $('code-msg');
/** Last edited program; kept so that a bad edit never loses the terrain on screen. */
let customCode: string | null = shared;

function showCode(): void {
  codeEl.value = state.code;
  sayCode(null);
}

function sayCode(problem: string | null): void {
  codeMsg.textContent = problem ?? describeTerrain();
  codeMsg.classList.toggle('bad', problem !== null);
}

/** What the compiler made of the program, so a new wall or pier is confirmed at once. */
function describeTerrain(): string {
  const st = model?.bathy.structure;
  if (!st) return 'ok · open seabed';
  if (st.kind === 'pier') return `ok · pier with ${st.piles.length} piles at z ${st.z.toFixed(0)} m`;
  const steep = st.footprint < 8 && (st.reflect?.b ?? 0) < 6;
  return `ok · ${steep ? 'reflecting wall' : 'rock jetty'} at z ${st.z.toFixed(0)} m, from x ${st.tipX.toFixed(0)} m`;
}

function applyCode(): void {
  const code = codeEl.value;
  if (code === state.code) return sayCode(null);
  try {
    compileTerrain(code); // throws before anything on screen changes
  } catch (e) {
    return sayCode(e instanceof Error ? e.message : String(e));
  }
  state.code = customCode = code;
  state.preset = 'custom';
  customOption.hidden = false;
  sel.value = 'custom';
  rebuild();
  sayCode(null);
}

let codeTimer = 0;
codeEl.addEventListener('input', () => {
  clearTimeout(codeTimer);
  codeTimer = window.setTimeout(applyCode, 700);
});
codeEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    clearTimeout(codeTimer);
    applyCode();
  }
});
document.querySelectorAll<HTMLButtonElement>('[data-code]').forEach((b) =>
  b.addEventListener('click', () => {
    const open = document.body.classList.toggle('code-open');
    document.querySelectorAll('[data-code]').forEach((x) => x.classList.toggle('active', open));
    if (open && window.innerWidth <= 820) document.body.classList.add('panel-hidden');
  })
);
$('code-link').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}?dir=${state.dir}&t=${state.period}&h=${state.height}#${encodeShared(state.code)}`;
  try {
    await navigator.clipboard.writeText(url);
    codeMsg.textContent = 'link copied';
  } catch {
    history.replaceState(null, '', url);
    codeMsg.textContent = 'link is in the address bar';
  }
  codeMsg.classList.remove('bad');
});
$('code-play').addEventListener('click', () => {
  window.open(`https://suitzero.github.io/gfl/playground.html#${encodeShared(state.code)}`, '_blank', 'noopener');
});

// ---------------------------------------------------------------- readout

function fmtPeel(v: number, a: number): string {
  if (Number.isNaN(v)) return '<span class="dim">no peel this way</span>';
  if (!Number.isFinite(v)) return `<b>instant</b> · ${peelVerdict(0)}`;
  return `<b>${v.toFixed(1)} m/s</b> · angle <b>${a.toFixed(0)}°</b> · ${peelVerdict(a)}`;
}

let readoutT = 0;
function updateReadout(now: number): void {
  if (now - readoutT < 400) return;
  readoutT = now;
  const s = model.liveSummary() ?? model.summaries[model.summaries.length - 1];
  if (!s) return;
  $('readout').innerHTML = `
    <div class="ro-title">wave #${s.id} · ${breakerName(s.hollow)}</div>
    <div>breaks at <b>${s.breakDepth.toFixed(1)} m</b> depth · H<sub>b</sub> <b>${s.breakHeight.toFixed(1)} m</b> · H/d <b>${(s.breakHeight / s.breakDepth).toFixed(2)}</b></div>
    <div>Iribarren ξ <b>${s.xi.toFixed(2)}</b> <span class="dim">(&lt;0.4 spill · 0.4–2 plunge · ≫ hollow)</span></div>
    <div>◀ left: ${fmtPeel(s.peelLeft, s.angleLeft)}</div>
    <div>▶ right: ${fmtPeel(s.peelRight, s.angleRight)}</div>`;
}

// ---------------------------------------------------------------- overlays

function camScale(): number {
  const d = Math.hypot(cam.eye[0] - cam.target[0], cam.eye[1] - cam.target[1], cam.eye[2] - cam.target[2]);
  return Math.min(4, Math.max(0.5, d / 60));
}

const legendEl = $('flow-legend');
function legendHtml(): string {
  const k = (c: string, t: string) => `<span style="color:${c}">━▶</span> ${t}`;
  const cyan = '#73f2ff';
  const orange = '#ff8c33';
  const yellow = '#fff240';
  const layers = [state.flowSurface && k(cyan, 'surface'), state.flowBottom && k(orange, 'near bed')].filter(Boolean).join('  ');
  const rip = state.flowSurface ? k('#73ff66', 'rip, way out') : '';
  if (state.flowNow && state.cut) return `NOW  ${k(orange, 'sucked back')}  ${k(yellow, 'up the face')}  ${k(cyan, 'to beach')}  ${k('#fff', 'lip')}`;
  if (state.flowNow) return `NOW  ${layers}  ${k(yellow, 'rising')}  ${rip}  · ${NOW_M_PER_MS} m = 1 m/s`;
  return `MEAN  ${layers}  ${rip}  · ${ARROW_M_PER_MS} m = 1 m/s`;
}

/** Rip lanes of the current field, looked up again every few seconds. */
let lanes: Lane[] = [];
let lanesOf: CurrentField | null = null;
let lanesAge = 0;
function ripLanes(): Lane[] {
  if (lanesOf !== currents || currents.age - lanesAge > 5) {
    lanes = findRips(currents);
    lanesOf = currents;
    lanesAge = currents.age;
  }
  return lanes;
}

function buildOverlay(): void {
  overlay.reset();
  const sc = camScale();
  const flow = state.flowSurface || state.flowBottom;
  // In the side cut only the vertical profile on the cut plane is drawn
  // (layer arrows in front of the plane would hide the cross-section).
  const j = state.cutSlice;
  if (flow && state.flowNow) {
    orbital.begin(model);
    if (state.cut) {
      orbital.compute(surface, j);
      overlay.sectionNow(currents, orbital, surface, model, j, sliceZ(j) + 0.15, Math.min(1.5, sc));
    } else {
      if (state.flowBottom) overlay.layerNow(currents, orbital, surface, model, 0, sc, state.flowSurface, cam.eye);
      if (state.flowSurface) overlay.layerNow(currents, orbital, surface, model, 1, sc, false, cam.eye);
    }
  } else if (flow) {
    if (state.cut) overlay.sectionProfile(currents, model, j, sliceZ(j) + 0.15, Math.min(1.5, sc));
    else {
      if (state.flowBottom) overlay.layer(currents, model, 0, sc, state.flowSurface);
      if (state.flowSurface) overlay.layer(currents, model, 1, sc, false);
    }
  }
  if (state.flowSurface && !state.cut) overlay.rips(ripLanes(), model.t, sc);
  if (state.section && !state.cut) overlay.sectionMarker(state.cutSlice, sc);
  renderer.setOverlay(overlay.data, overlay.n);
  legendEl.style.display = flow ? 'block' : 'none';
  if (flow) {
    const key = `${state.flowNow}${state.cut}${state.flowSurface}${state.flowBottom}`;
    if (legendEl.dataset.key !== key) {
      legendEl.dataset.key = key;
      legendEl.innerHTML = legendHtml();
    }
  }
}

function toggle(id: string, get: () => boolean, set: (v: boolean) => void, after?: () => void): void {
  const els = document.querySelectorAll<HTMLButtonElement>(`[data-toggle="${id}"]`);
  const sync = () => els.forEach((b) => b.classList.toggle('active', get()));
  els.forEach((b) =>
    b.addEventListener('click', () => {
      set(!get());
      sync();
      after?.();
    })
  );
  sync();
}

const sectionEl = $('section');
function syncSection(): void {
  sectionEl.style.display = state.section ? 'block' : 'none';
  document.body.classList.toggle('has-section', state.section);
}
toggle('depthcolor', () => renderer.depthColor, (v) => (renderer.depthColor = v));
toggle('xray', () => renderer.xray, (v) => (renderer.xray = v));
toggle('section', () => state.section, (v) => (state.section = v), syncSection);
toggle('flow-surface', () => state.flowSurface, (v) => (state.flowSurface = v));
toggle('flow-bottom', () => state.flowBottom, (v) => (state.flowBottom = v));
// Top-bar FLOW: both layers on/off.
toggle(
  'flow',
  () => state.flowSurface || state.flowBottom,
  (v) => {
    state.flowSurface = v;
    state.flowBottom = v;
  },
  () =>
    document.querySelectorAll<HTMLButtonElement>('[data-toggle^="flow-"]').forEach((b) => {
      b.classList.toggle('active', b.dataset.toggle === 'flow-surface' ? state.flowSurface : state.flowBottom);
    })
);
document.querySelectorAll<HTMLButtonElement>('[data-toggle^="flow-"]').forEach((b) =>
  b.addEventListener('click', () =>
    document.querySelectorAll<HTMLButtonElement>('[data-toggle="flow"]').forEach((t) => t.classList.toggle('active', state.flowSurface || state.flowBottom))
  )
);
toggle('now', () => state.flowNow, (v) => (state.flowNow = v));
syncSection();

// Tap (no drag) on the scene picks the section under the finger.
let tapStart: { x: number; y: number; t: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
});
canvas.addEventListener('pointerup', (e) => {
  if (!tapStart) return;
  const moved = Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y);
  const quick = performance.now() - tapStart.t < 350;
  tapStart = null;
  if (moved > 6 || !quick) return;
  const hit = renderer.pickGround(e.clientX, e.clientY);
  if (!hit) return;
  const [x, z] = hit;
  if (x < -10 || x > LX + 10 || z < 0 || z > LZ) return;
  state.cutSlice = Math.min(NS - 1, Math.max(0, Math.floor(z / SLICE_DZ)));
  if (!state.section && !state.cut) {
    state.section = true;
    syncSection();
    document.querySelectorAll<HTMLButtonElement>('[data-toggle="section"]').forEach((b) => b.classList.add('active'));
  }
  syncCutUi();
});

// ---------------------------------------------------------------- loop

const SIM_DT = 1 / 60;
let acc = 0;
let last = performance.now();
let simTime = 0;
const poly: number[] = [];
const fpsEl = $('fps');
let frames = 0;
let fpsT = last;

function frame(now: number): void {
  const realDt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let simDt = 0;
  if (!state.paused) {
    acc += realDt * state.speed;
    let n = 0;
    while (acc >= SIM_DT && n < 6) {
      stepSim(SIM_DT);
      acc -= SIM_DT;
      simDt += SIM_DT;
      n++;
    }
    if (n === 6) acc = 0;
  }
  simTime += simDt;
  if (simDt > 0 || frames === 0) {
    surface.build(model, simDt, spray);
    spray.step(simDt);
    drainOnsets();
  }
  if (following && !state.paused) {
    const c = model.activeCurl();
    if (c) {
      if (!follow.init) {
        Object.assign(follow, c, { init: true });
      } else {
        const k = Math.min(1, realDt / 0.5);
        follow.x += (c.x - follow.x) * k;
        follow.z += (c.z - follow.z) * k;
        follow.H += (c.H - follow.H) * k * 0.5;
        follow.slope += (c.slope - follow.slope) * k;
        if (c.dir !== follow.dir) follow.dir = c.dir;
      }
    }
    if (follow.init) {
      const want = followCamera();
      const k = anim ? 0 : Math.min(1, realDt / 0.6);
      if (anim) anim.to = want;
      else {
        cam.eye = cam.eye.map((v, i) => v + (want.eye[i] - v) * k);
        cam.target = cam.target.map((v, i) => v + (want.target[i] - v) * k);
        cam.fov += (want.fov - cam.fov) * k;
        syncOrbitFromCam();
      }
    }
  }
  if (anim) {
    anim.t = Math.min(1, anim.t + realDt / 0.9);
    const e = anim.t * anim.t * (3 - 2 * anim.t);
    const L = (a: number[], b: number[]) => a.map((v, i) => v + (b[i] - v) * e);
    cam.eye = L(anim.from.eye, anim.to.eye);
    cam.target = L(anim.from.target, anim.to.target);
    cam.fov = anim.from.fov + (anim.to.fov - anim.from.fov) * e;
    if (anim.t >= 1) {
      anim = null;
      syncOrbitFromCam();
    }
  }
  if (state.cut || state.section) surface.slicePolyline(state.cutSlice, poly);
  buildOverlay();
  renderer.render(cam, surface.data, spray, simTime, { on: state.cut, slice: state.cutSlice, poly });
  updateReadout(now);
  if (state.section) {
    const flow = state.flowSurface || state.flowBottom;
    if (flow && state.flowNow) orbital.compute(surface, state.cutSlice);
    sectionPanel.draw(model, state.cutSlice, poly, sectionOnsets[state.cutSlice], flow ? currents : null, flow && state.flowNow ? orbital : null);
  }
  frames++;
  if (now - fpsT > 1000) {
    fpsEl.textContent = `${Math.round((frames * 1000) / (now - fpsT))} fps · t ${model.t.toFixed(0)} s · slice z ${(state.cutSlice * SLICE_DZ).toFixed(0)} m`;
    frames = 0;
    fpsT = now;
  }
  requestAnimationFrame(frame);
}

try {
  rebuild();
  showCode();
} catch (e) {
  // A shared link with a broken program: say why, show the reef instead.
  const why = e instanceof Error ? e.message : String(e);
  state.preset = sel.value = 'reef';
  state.code = BREAKS.reef;
  rebuild();
  codeEl.value = customCode ?? state.code;
  sayCode(why);
  document.body.classList.add('code-open');
}
setView(currentView, true);
if (params.get('cut') === '1') {
  state.cut = true;
  cutPinned = true;
  syncCutUi();
}
requestAnimationFrame((t) => {
  last = t;
  fpsT = t;
  frame(t);
});

// Test hook (headless screenshots): advance the sim deterministically.
(window as unknown as { studio: unknown }).studio = {
  advance(seconds: number) {
    for (let t = 0; t < seconds; t += SIM_DT) {
      stepSim(SIM_DT);
      surface.build(model, SIM_DT, spray);
      spray.step(SIM_DT);
    }
    drainOnsets();
  },
  setView: (v: ViewName) => setView(v, true),
  setCam: (eye: number[], target: number[], fov: number) => {
    Object.assign(cam, { eye, target, fov });
    syncOrbitFromCam();
  },
  focus: () => focus(),
  set: (k: string, v: boolean) => {
    if (k === 'depthColor') renderer.depthColor = v;
    else if (k === 'xray') renderer.xray = v;
    else (state as unknown as Record<string, unknown>)[k] = v;
    syncSection();
  },
  setSlice: (j: number) => {
    state.cutSlice = j;
  },
  snapFollow: () => {
    const c = model.activeCurl();
    if (!c) return false;
    Object.assign(follow, c, { init: true });
    Object.assign(cam, followCamera());
    syncOrbitFromCam();
    return true;
  },
  pause: () => {
    state.paused = true;
  },
  model: () => model,
};
