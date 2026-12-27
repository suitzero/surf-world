/**
 * Wave Studio page wiring: preset + swell controls, camera presets
 * (side cut / front / top / lineup) with orbit, slow motion, readouts.
 */
import { BREAKS, LX, LZ, PRESETS } from './bathy.ts';
import type { Bathymetry, StudioPreset, StudioTerrain } from './bathy.ts';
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
import { FORECASTS, arrive, comesFrom, compass, isSandy, offBeach, readForecast, seabedNow, windVector } from './forecast.ts';
import type { Forecast, Swell } from './forecast.ts';
import { SandModel } from './sand.ts';
import type { SandSnapshot } from './sand.ts';
import { NS, SLICE_DZ, WaveModel, breakerName, peelVerdict, sliceZ } from './waves.ts';
import type { Train, WaveSummary } from './waves.ts';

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
// A link can carry its own terrain: studio.html#code=... (same format as the GFL playground).
const shared = decodeShared(location.hash.slice(1));
const asked = PRESETS.find((p) => p.id === params.get('preset'))?.id ?? 'reef';
const state = {
  preset: (shared !== null ? 'custom' : asked) as StudioTerrain,
  /** GFL source of the terrain on screen. */
  code: shared ?? BREAKS[asked],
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

/** Depth (m) at the edge of the strip, where a forecast swell is handed over. */
let edge = 10;
const cast: Forecast = {
  faces: num('faces', 270),
  swells: [],
  wind: { knots: 5, from: 90 },
  tide: num('tide', 0),
};
cast.wind.from = (cast.faces + 180) % 360;

function num(key: string, fallback: number): number {
  const v = Number(params.get(key) ?? fallback);
  return Number.isFinite(v) ? v : fallback;
}
/** "1.8@12@247" -> numbers, or null. */
function triple(s: string | undefined, n: number): number[] | null {
  const v = (s ?? '').split('@').map(Number);
  return v.length === n && v.every(Number.isFinite) ? v : null;
}
/** True once the visitor chose a swell direction: another spot then keeps it. */
let ownDir = params.has('dir') || params.has('swell');
{
  const list = (params.get('swell') ?? '').split(',').map((s) => triple(s, 3)).filter((v) => v !== null);
  const spot = PRESETS.find((p) => p.id === asked);
  const T = num('t', 12);
  if (!list.length) list.push([num('h', spot?.height ?? 1.8), T, comesFrom(num('dir', spot?.dir ?? 0), T, cast.faces, edge)]);
  for (const [heightM, periodS, from] of list.slice(0, 3)) cast.swells.push({ heightM: clamp(heightM, 0, 5), periodS: clamp(periodS, 5, 20), from });
  while (cast.swells.length < 3) cast.swells.push({ heightM: 0, periodS: cast.swells.length === 1 ? 8 : 15, from: (cast.faces + (cast.swells.length === 1 ? 30 : -30) + 360) % 360 });
  const w = triple(params.get('wind') ?? undefined, 2);
  if (w) cast.wind = { knots: clamp(w[0], 0, 35), from: w[1] };
  cast.tide = clamp(cast.tide, -1.5, 1.5);
}
function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

/** The terrain as written, and the sand that has moved on it since day 0. */
let base!: Bathymetry;
let sand: SandModel | null = null;

/** The forecast as it enters the strip. */
function trains(): Train[] {
  return cast.swells.map((s) => arrive(s, cast.faces, edge + cast.tide));
}

/** Hand the forecast to the running waves: takes effect with the next ones that come in. */
function applyForecast(): void {
  const [main, ...others] = trains();
  const wind = windVector(cast);
  Object.assign(model.swell, main, { others, wind });
  renderer.wind = wind;
  spray.wind = { x: wind.x * 0.5, z: wind.z * 0.5 };
}

/** Same waves, new ground: the tide moved, or the sand did. */
function refreshBed(): void {
  const b = seabedNow(base, sand, cast.tide);
  model.setBathymetry(b);
  currents.setDepths(model);
  renderer.setBathymetry(b, true);
  sectionPanel.ghost = sand && sand.day > 0 ? (x, z) => base.bed(x, z) - cast.tide : null;
}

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
  base = compileTerrain(state.code);
  edge = Math.max(3, -base.bed(0, LZ / 2));
  stopSand();
  sand = null;
  history.length = 0;
  sectionPanel.ghost = null;
  const bathy = seabedNow(base, null, cast.tide);
  model = new WaveModel(bathy, { heightM: 1, periodS: 12, directionDeg: 0, sets: state.sets }, state.seed);
  applyForecast();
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
  showSand();
  showForecast();
  $('preset-note').textContent = PRESETS.find((p) => p.id === state.preset)?.note ?? 'your own terrain, written in GFL';
}

// ---------------------------------------------------------------- camera

type ViewName = 'side' | 'front' | 'top' | 'lineup';
const cam: CameraState = { eye: [0, 0, 0], target: [0, 0, 0], fov: 40 };
let orbit = { yaw: 0, pitch: 0.3, dist: 80 };
let anim: { from: CameraState; to: CameraState; t: number } | null = null;
let currentView: ViewName = (params.get('view') as ViewName) || 'lineup';

function focus(): { x: number; z: number; slice: number } {
  const s: WaveSummary | undefined = model.latest();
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
  state.preset = sel.value as StudioTerrain;
  if (state.preset !== 'custom') {
    state.code = BREAKS[state.preset as StudioPreset];
    customCode = null;
    customOption.hidden = true;
    showCode();
  }
  if (!ownDir) {
    // Follow the spot's suggested swell unless the user has set their own.
    const p = PRESETS.find((q) => q.id === state.preset);
    const s = cast.swells[0];
    s.from = comesFrom(p?.dir ?? 0, s.periodS, cast.faces, edge);
    if (p?.height || spotHeight) s.heightM = p?.height ?? 1.8;
    spotHeight = !!p?.height;
  }
  rebuild();
  setView(currentView);
});

/** The spot came with its own swell height; go back to the usual one after it. */
let spotHeight = cast.swells[0].heightM !== 1.8 && !params.has('h') && !params.has('swell');
/** Which swell the three sliders set. */
let tab = 0;
const SWELL_COLORS = ['#ffd166', '#7ef0c5', '#ff9c8a'];

/** A slider that reads and writes a number; returns its redraw. */
function slider(id: string, get: () => number, set: (v: number) => void, fmt: () => string): () => void {
  const el = $<HTMLInputElement>(id);
  const show = () => {
    el.value = String(get());
    $(id + '-v').textContent = fmt();
  };
  el.addEventListener('input', () => {
    set(Number(el.value));
    $(id + '-v').textContent = fmt();
  });
  return show;
}
/** After a change by hand: tell the waves, redraw the words. */
function edited(): void {
  castSel.value = '';
  applyForecast();
  showForecast();
}
const swellNow = (): Swell => cast.swells[tab];
const around = (d: number): number => ((d % 360) + 360) % 360;
let bedStale = false;
const castSliders = [
  slider('rng-height', () => swellNow().heightM, (v) => ((swellNow().heightM = v), edited()), () => (swellNow().heightM < 0.05 ? 'off' : `${swellNow().heightM.toFixed(1)} m`)),
  slider('rng-period', () => swellNow().periodS, (v) => ((swellNow().periodS = v), edited()), () => `${swellNow().periodS.toFixed(0)} s`),
  // To the right on the slider = to the right on the compass, seen from the beach.
  slider('rng-dir', () => -offBeach(swellNow().from, cast.faces), (v) => ((swellNow().from = around(cast.faces + v)), (ownDir = true), edited()), () => `${compass(swellNow().from)} ${swellNow().from.toFixed(0)}°`),
  slider('rng-wind', () => cast.wind.knots, (v) => ((cast.wind.knots = v), edited()), () => `${cast.wind.knots.toFixed(0)} kn`),
  slider('rng-windfrom', () => cast.wind.from, (v) => ((cast.wind.from = v), edited()), () => `${compass(cast.wind.from)} ${cast.wind.from.toFixed(0)}°`),
  slider('rng-tide', () => cast.tide, (v) => ((cast.tide = v), (bedStale = true), edited()), () => `${cast.tide > 0 ? '+' : ''}${cast.tide.toFixed(1)} m`),
];
slider('rng-speed', () => state.speed, (v) => (state.speed = v), () => `${state.speed.toFixed(2)}×`)();

const castSel = $<HTMLSelectElement>('sel-cast');
castSel.append(new Option('your own forecast', ''), ...FORECASTS.map((f) => new Option(f.label, f.id)));
castSel.addEventListener('change', () => {
  const f = FORECASTS.find((q) => q.id === castSel.value);
  if (!f) return;
  cast.swells.forEach((s, i) => {
    const w = f.swells[i];
    s.heightM = w?.[0] ?? 0;
    if (w) [s.periodS, s.from] = [w[1], around(cast.faces - w[2])];
  });
  cast.wind = { knots: f.wind[0], from: around(cast.faces - f.wind[1]) };
  cast.tide = f.tide;
  tab = 0;
  ownDir = true;
  applyForecast();
  refreshBed();
  showForecast();
});

const facesSel = $<HTMLSelectElement>('sel-faces');
for (let d = 0; d < 360; d += 22.5) facesSel.append(new Option(`${compass(d)} (${d}°)`, String(d)));
facesSel.addEventListener('change', () => {
  // The same forecast on a beach that looks another way.
  cast.faces = Number(facesSel.value);
  ownDir = true;
  edited();
});

const tabs = cast.swells.map((_, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'tab');
  b.addEventListener('click', () => {
    tab = i;
    if (cast.swells[i].heightM < 0.05) {
      cast.swells[i].heightM = 1;
      edited();
    } else showForecast();
  });
  $('swells').appendChild(b);
  return b;
});

function showForecast(): void {
  castSliders.forEach((f) => f());
  facesSel.value = String((Math.round(cast.faces / 22.5) * 22.5) % 360);
  tabs.forEach((b, i) => {
    const s = cast.swells[i];
    const on = s.heightM >= 0.05;
    b.textContent = on ? `${s.heightM.toFixed(1)}m ${s.periodS}s ${compass(s.from)}` : '+ swell';
    b.classList.toggle('active', i === tab);
    b.classList.toggle('off', !on);
    b.setAttribute('aria-selected', String(i === tab));
    b.style.color = on ? SWELL_COLORS[i] : '';
  });
  $('cast-note').replaceChildren(
    ...readForecast(cast, trains()).map((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      return li;
    })
  );
  drawDial();
}

/** Compass: the land, where each swell comes from (length = height) and the wind. */
function drawDial(): void {
  const g = $<HTMLCanvasElement>('dial').getContext('2d')!;
  const R = 84;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, 192, 192);
  g.translate(96, 96);
  const at = (deg: number, r: number): [number, number] => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)];
  g.fillStyle = '#0c4a68';
  g.beginPath();
  g.arc(0, 0, R, 0, 7);
  g.fill();
  const a = ((cast.faces - 90) * Math.PI) / 180;
  g.fillStyle = '#cdb27c';
  g.beginPath();
  g.arc(0, 0, R, a + Math.PI / 2, a + (3 * Math.PI) / 2);
  g.fill();
  g.font = '700 20px ui-monospace, Menlo, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(230,246,255,.75)';
  for (const [t, d] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const) g.fillText(t, ...at(d, 70));
  const arrow = (from: number, r0: number, r1: number, color: string, width: number) => {
    const [x0, y0] = at(from, r0);
    const [x1, y1] = at(from, r1);
    const [dx, dy] = [(x1 - x0) / (r0 - r1), (y1 - y0) / (r0 - r1)];
    for (const [c, w] of [['rgba(3,22,37,.7)', width + 4], [color, width]] as const) {
      g.strokeStyle = g.fillStyle = c;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1 - dx * 10, y1 - dy * 10);
      g.stroke();
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x1 - dx * 15 - dy * 9, y1 - dy * 15 + dx * 9);
      g.lineTo(x1 - dx * 15 + dy * 9, y1 - dy * 15 - dx * 9);
      g.fill();
    }
  };
  if (cast.wind.knots >= 1) arrow(cast.wind.from, 58, 58 - 20 - cast.wind.knots, '#ffffff', 3);
  cast.swells.forEach((s, i) => s.heightM >= 0.05 && arrow(s.from, 90, 60 - 10 * s.heightM, SWELL_COLORS[i], 6));
}

function forecastQuery(): string {
  const swell = cast.swells.filter((s) => s.heightM >= 0.05).map((s) => `${s.heightM}@${s.periodS}@${s.from}`).join(',');
  const q = [`swell=${swell || '0@12@0'}`, `wind=${cast.wind.knots}@${cast.wind.from}`, `tide=${cast.tide}`, `faces=${cast.faces}`];
  if (sand && sand.day >= 1) q.push(`days=${Math.round(sand.day)}`);
  return q.join('&');
}
$('btn-link').addEventListener('click', async () => {
  const own = state.preset === 'custom';
  const url = `${location.origin}${location.pathname}?${own ? '' : `preset=${state.preset}&`}${forecastQuery()}${own ? `#${encodeShared(state.code)}` : ''}`;
  try {
    await navigator.clipboard.writeText(url);
    $('btn-link').textContent = 'copied';
    setTimeout(() => ($('btn-link').textContent = 'copy link'), 1500);
  } catch {
    location.href = url;
  }
});

// ---------------------------------------------------------------- sand

/** One entry per day that has passed, for the day slider. */
const history: SandSnapshot[] = [];
let sandUntil: number | null = null;
let sandShown = 0;
let sandFrame = 0;
const SAND_MAX = 180;
const sandBtn = $<HTMLButtonElement>('btn-sand');
const daySlider = $<HTMLInputElement>('rng-day');

/** Let the sand move under the present forecast, from the day on screen. */
function startSand(days: number): number {
  if (!sand) {
    if (!isSandy(base)) return 0;
    sand = new SandModel(base);
    history.push(sand.snapshot());
  }
  // Going on from an earlier day drops what came after it.
  while (history.length && history[history.length - 1].day > sand.day + 0.01) history.pop();
  sandUntil = Math.min(SAND_MAX, Math.round(sand.day) + days);
  sandShown = sand.day;
  showSand();
  return sandUntil;
}

function stopSand(): void {
  sandUntil = null;
}

/** Some milliseconds of sand per frame, so that the waves keep running. */
function runSand(budget = 9): void {
  if (bedStale) {
    bedStale = false;
    refreshBed();
    if (sandUntil === null) return;
  }
  if (!sand || sandUntil === null) return;
  const t0 = performance.now();
  const swells = trains();
  do {
    const next = Math.min(sandUntil, Math.floor(sand.day + 1e-6) + 1);
    sand.step(swells, cast.tide, Math.min(0.25, next - sand.day));
    if (sand.day >= next - 1e-6) {
      sand.day = next;
      history.push(sand.snapshot());
    }
    if (sand.day >= sandUntil) stopSand();
  } while (sandUntil !== null && performance.now() - t0 < budget);
  if (sandUntil === null || sand.day - sandShown >= 0.5) {
    sandShown = sand.day;
    refreshBed();
    // Where waves broke on the old ground fades out.
    const m = renderer.breakMap;
    for (let i = 0; i < m.length; i += 2) m[i] *= 0.85;
    renderer.breakDirty = true;
    for (const l of sectionOnsets) l.length = 0;
    showSand();
  }
}

/** Compass point of the +z / -z end of the beach. */
const alongName = (sign: number): string => compass(cast.faces + (sign < 0 ? 90 : -90));

function showSand(): void {
  const sandy = isSandy(base);
  $('sand-ui').style.display = sandy ? '' : 'none';
  const last = history.length - 1;
  const day = sand ? Math.round(sand.day) : 0;
  daySlider.max = String(Math.max(0, last));
  daySlider.disabled = last < 1;
  daySlider.value = String(day);
  $('rng-day-v').textContent = String(day);
  sandBtn.textContent = sandUntil === null ? '▶ let it run' : '❚❚ stop';
  sandBtn.classList.toggle('active', sandUntil !== null);
  document.querySelectorAll<HTMLButtonElement>('[data-days]').forEach((b) => (b.disabled = sandUntil !== null || day >= SAND_MAX));
  if (!sandy) {
    $('sand-note').textContent = 'Only for open sand beaches (gentle beach, sandbar, shorebreak): rock, walls and piers stay as they are.';
    return;
  }
  if (!sand) {
    $('sand-note').textContent = 'Keep this forecast going for weeks and see what it does to the bars.';
    return;
  }
  const r = sand.report(cast.tide);
  const drift = sand.drift(trains(), cast.tide);
  const parts = [
    Number.isNaN(r.barOut) ? 'no clear bar' : `bar ${r.barOut.toFixed(0)} m out, ${r.barDepth.toFixed(1)} m deep`,
    r.rips.length ? `${r.rips.length} rip channel${r.rips.length > 1 ? 's' : ''}` : 'no rip channel',
  ];
  if (Math.abs(drift) > 100) parts.push(`sand drifts ${alongName(Math.sign(drift))}, roughly ${Number(Math.abs(drift).toPrecision(1)).toLocaleString('en')} m³ a day`);
  $('sand-note').textContent = `Day ${day}: ${parts.join(' · ')}.`;
}

/** The first time sand moves, show it from above with depth colours. */
let sandSeen = false;
function lookAtSand(): void {
  if (sandSeen) return;
  sandSeen = true;
  renderer.depthColor = true;
  document.querySelectorAll('[data-toggle="depthcolor"]').forEach((b) => b.classList.add('active'));
  if (currentView !== 'top') setView('top');
}
sandBtn.addEventListener('click', () => {
  if (sandUntil !== null) stopSand();
  else {
    startSand(SAND_MAX);
    lookAtSand();
  }
  showSand();
});
document.querySelectorAll<HTMLButtonElement>('[data-days]').forEach((b) =>
  b.addEventListener('click', () => {
    startSand(Number(b.dataset.days));
    lookAtSand();
  })
);
$('btn-sand-reset').addEventListener('click', () => {
  stopSand();
  sand = null;
  history.length = 0;
  refreshBed();
  showSand();
});
daySlider.addEventListener('input', () => {
  const h = history[Number(daySlider.value)];
  if (!sand || !h) return;
  stopSand();
  sand.restore(h);
  refreshBed();
  showSand();
});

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
  const url = `${location.origin}${location.pathname}?${forecastQuery()}#${encodeShared(state.code)}`;
  try {
    await navigator.clipboard.writeText(url);
    codeMsg.textContent = 'link copied';
  } catch {
    window.history.replaceState(null, '', url);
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
  const s = model.liveSummary() ?? model.latest();
  if (!s) return;
  $('readout').innerHTML = `
    <div class="ro-title">wave #${s.id}${model.mixed() ? ` (swell ${s.train + 1})` : ''} · ${breakerName(s.hollow)}</div>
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
  // Up to half of a slow frame, so that weeks do not take minutes on a slow device.
  runSand(Math.min(120, Math.max(9, (now - sandFrame) * 0.5)));
  sandFrame = now;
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
if (num('days', 0) >= 1 && isSandy(base)) {
  startSand(Math.min(SAND_MAX, Math.round(num('days', 0))));
  lookAtSand();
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
  cast: () => cast,
  /** Change the forecast and hand it on, as the sliders do. */
  forecast: (f: Partial<Forecast>) => {
    Object.assign(cast, f);
    applyForecast();
    refreshBed();
    showForecast();
  },
  /** Let the sand move for some days, at once. */
  sand: (days: number) => {
    const end = startSand(days);
    while (sandUntil !== null) runSand(1e9);
    return end;
  },
  report: () => sand?.report(cast.tide),
};
