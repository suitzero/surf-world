/**
 * Wave Lab page wiring: parameter panel -> two physics variants (A
 * baseline, B coarse) stepped in lockstep, three views of the same state
 * at the same t, live cost/error readouts.
 */
import { WaveLabRenderer } from './render.ts';
import { BREAKER_TYPE_NAMES } from './types.ts';
import type { SwellSpec, WaveLabParams, WaveLabPreset } from './types.ts';
import { buildVariants, etaError } from './variants.ts';
import type { LabVariant } from './variants.ts';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing element ${id}`);
  return el as T;
};

const ui = {
  preset: $('sel-preset') as unknown as HTMLSelectElement,
  height: $('rng-height') as unknown as HTMLInputElement,
  period: $('rng-period') as unknown as HTMLInputElement,
  depth: $('rng-depth') as unknown as HTMLInputElement,
  direction: $('rng-direction') as unknown as HTMLInputElement,
  swells: $('rng-swells') as unknown as HTMLInputElement,
  valHeight: $('val-height'),
  valPeriod: $('val-period'),
  valDepth: $('val-depth'),
  valDirection: $('val-direction'),
  valSwells: $('val-swells'),
  config: $('config-string'),
  seedLabel: $('seed-label'),
  readoutA: $('readout-a'),
  readoutB: $('readout-b'),
  btnPlay: $('btn-play') as unknown as HTMLButtonElement,
  btnStep: $('btn-step') as unknown as HTMLButtonElement,
  btnReseed: $('btn-reseed') as unknown as HTMLButtonElement,
  btnFocusA: $('btn-focus-a') as unknown as HTMLButtonElement,
  btnFocusB: $('btn-focus-b') as unknown as HTMLButtonElement,
  side: $('cv-side') as unknown as HTMLCanvasElement,
  topA: $('cv-top-a') as unknown as HTMLCanvasElement,
  topB: $('cv-top-b') as unknown as HTMLCanvasElement,
  front: $('cv-front') as unknown as HTMLCanvasElement,
};

let seed = 7;
let playing = true;
let focus: 'A' | 'B' = 'A';
let variants: LabVariant[] = [];
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
let frame = 0;
let fpsEma = 60;
let lastError = { rmse: 0, maxAbs: 0 };

const renderer = new WaveLabRenderer();

/** Derive the swell set (1-4) from the panel, per the design's W = sum W_i. */
function deriveSwells(n: number, H: number, T: number, dir: number): SwellSpec[] {
  const main: SwellSpec = {
    heightM: H,
    periodS: T,
    directionDeg: dir,
    phaseDeg: 0,
    spreadDeg: 8,
  };
  const extras: SwellSpec[] = [
    { heightM: H * 0.55, periodS: T * 0.78, directionDeg: dir + 28, phaseDeg: 40, spreadDeg: 10 },
    { heightM: H * 0.4, periodS: T * 1.25, directionDeg: dir - 22, phaseDeg: 130, spreadDeg: 10 },
    { heightM: H * 0.3, periodS: T * 0.6, directionDeg: dir + 45, phaseDeg: 210, spreadDeg: 12 },
  ];
  return [main, ...extras.slice(0, Math.max(0, n - 1))];
}

function currentParams(): WaveLabParams {
  const H = parseFloat(ui.height.value);
  const T = parseFloat(ui.period.value);
  const D = parseFloat(ui.depth.value);
  const dir = parseFloat(ui.direction.value);
  const n = parseInt(ui.swells.value, 10);
  return {
    preset: ui.preset.value as WaveLabPreset,
    depthM: D,
    swells: deriveSwells(n, H, T, dir),
    seed,
  };
}

function configString(p: WaveLabParams): string {
  const s0 = p.swells[0];
  return `${p.preset} · ${p.swells.length} swell${p.swells.length > 1 ? 's' : ''} · ${s0.heightM.toFixed(1)}m · ${s0.periodS.toFixed(0)}s · ${p.depthM.toFixed(0)}m · ${s0.directionDeg.toFixed(0)}°`;
}

function rebuild(): void {
  const params = currentParams();
  variants = buildVariants(params);
  ui.config.textContent = configString(params);
  ui.seedLabel.textContent = `seed ${seed}`;
  frame = 0;
}

function scheduleRebuild(): void {
  ui.valHeight.textContent = `${parseFloat(ui.height.value).toFixed(1)} m`;
  ui.valPeriod.textContent = `${parseFloat(ui.period.value).toFixed(0)} s`;
  ui.valDepth.textContent = `${parseFloat(ui.depth.value).toFixed(0)} m`;
  ui.valDirection.textContent = `${parseFloat(ui.direction.value).toFixed(0)}°`;
  ui.valSwells.textContent = ui.swells.value;
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(rebuild, 200);
}

for (const el of [ui.preset, ui.height, ui.period, ui.depth, ui.direction, ui.swells]) {
  el.addEventListener('input', scheduleRebuild);
  el.addEventListener('change', scheduleRebuild);
}

ui.btnPlay.addEventListener('click', () => {
  playing = !playing;
  ui.btnPlay.textContent = playing ? '⏸ PAUSE' : '▶ PLAY';
});
ui.btnStep.addEventListener('click', () => {
  for (const v of variants) v.advance(v.sim.dt);
  draw();
});
ui.btnReseed.addEventListener('click', () => {
  seed = (seed * 1103515245 + 12345) % 100000;
  rebuild();
});
ui.btnFocusA.addEventListener('click', () => {
  focus = 'A';
  ui.btnFocusA.classList.add('active');
  ui.btnFocusB.classList.remove('active');
});
ui.btnFocusB.addEventListener('click', () => {
  focus = 'B';
  ui.btnFocusB.classList.add('active');
  ui.btnFocusA.classList.remove('active');
});

function breakerSummary(v: LabVariant): string {
  const c = v.sim.breakerCounts();
  if (c.total === 0) return 'no breaking';
  const parts: string[] = [];
  if (c.spilling > 0) parts.push(`${BREAKER_TYPE_NAMES[1]} ${c.spilling}`);
  if (c.plunging > 0) parts.push(`${BREAKER_TYPE_NAMES[2]} ${c.plunging}`);
  if (c.collapsing > 0) parts.push(`${BREAKER_TYPE_NAMES[3]} ${c.collapsing}`);
  return `breaking cells: ${parts.join(' · ')}`;
}

function draw(): void {
  const [a, b] = variants;
  if (!a || !b) return;
  const focusSim = (focus === 'A' ? a : b).sim;
  const sideCtx = ui.side.getContext('2d');
  const topACtx = ui.topA.getContext('2d');
  const topBCtx = ui.topB.getContext('2d');
  const frontCtx = ui.front.getContext('2d');
  if (!sideCtx || !topACtx || !topBCtx || !frontCtx) return;
  // Side slice through the middle of the reef/break zone.
  renderer.drawSide(sideCtx, focusSim, focusSim.grid.nx * focusSim.grid.cellM * 0.5);
  renderer.drawTop(topACtx, a.sim);
  renderer.drawTop(topBCtx, b.sim);
  renderer.drawFront(frontCtx, focusSim);

  if (frame % 15 === 0) {
    lastError = etaError(a.sim, b.sim);
    ui.readoutA.innerHTML =
      `t = <b>${a.sim.time.toFixed(1)} s</b> · step <b>${a.msPerStep.toFixed(2)} ms</b> · ` +
      `water particles <b>${a.sim.waterCount}</b> · foam particles <b>${a.sim.foamCount}</b><br/>${breakerSummary(a)}`;
    ui.readoutB.innerHTML =
      `step <b>${b.msPerStep.toFixed(2)} ms</b> (${(a.msPerStep / Math.max(b.msPerStep, 1e-6)).toFixed(1)}× cheaper) · ` +
      `η RMSE vs A <b>${lastError.rmse.toFixed(3)} m</b> · max |Δη| <b>${lastError.maxAbs.toFixed(3)} m</b> · ` +
      `fps <b>${fpsEma.toFixed(0)}</b>`;
  }
}

let lastT = performance.now();
function loop(now: number): void {
  const dtMs = now - lastT;
  lastT = now;
  if (dtMs > 0) fpsEma = fpsEma * 0.95 + (1000 / dtMs) * 0.05;
  if (playing && variants.length === 2) {
    // One fixed step per frame at dt = 1/30 -> 0.5x real time at 60 fps.
    for (const v of variants) v.advance(v.sim.dt);
    draw();
    frame++;
  }
  requestAnimationFrame(loop);
}

rebuild();
scheduleRebuild();
requestAnimationFrame(loop);
