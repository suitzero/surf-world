/**
 * Particle Tank page wiring — experiment bench for the PBF wave flume.
 * Wave height/period apply live to the paddle; bathymetry/depth/spacing/
 * seed rebuild the tank. Readouts show measured step cost and the
 * no-particle-below-bed invariant live.
 */
import { TankSim, TANK_DEFAULTS } from './sim.ts';
import type { TankParams, TankPreset } from './sim.ts';
import { drawTank, VIEW_BREAK, VIEW_FULL } from './render.ts';
import type { TankView } from './render.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

const canvas = el<HTMLCanvasElement>('cv-tank');
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('no 2d context');

let params: TankParams = { ...TANK_DEFAULTS };
let sim = new TankSim(params);
let view: TankView = VIEW_FULL;
let running = true;
let stepMsEma = 0;
let lastFrame = performance.now();
let accumulator = 0;

function refreshLabels(): void {
  el('config-string').textContent = sim.configString();
  el('seed-label').textContent = `seed ${params.seed}`;
  el('val-height').textContent = `${params.heightM.toFixed(1)} m`;
  el('val-period').textContent = `${params.periodS.toFixed(1)} s`;
  el('val-depth').textContent = `${params.depthM.toFixed(1)} m`;
  el('val-spacing').textContent = `${params.spacingM.toFixed(2)} m`;
}

function rebuild(): void {
  sim = new TankSim(params);
  accumulator = 0;
  refreshLabels();
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const frameMs = Math.min(100, now - lastFrame);
  lastFrame = now;
  if (running) {
    // Fixed-dt accumulator: sim time tracks wall time, capped so a slow
    // device slows the tank down instead of spiraling.
    accumulator += frameMs / 1000;
    const dt = sim.params.dt;
    let steps = 0;
    const t0 = performance.now();
    while (accumulator >= dt && steps < 3) {
      sim.step();
      accumulator -= dt;
      steps++;
    }
    if (steps === 3) accumulator = 0;
    if (steps > 0) {
      const per = (performance.now() - t0) / steps;
      stepMsEma = stepMsEma === 0 ? per : stepMsEma * 0.9 + per * 0.1;
    }
  }
  drawTank(ctx as CanvasRenderingContext2D, sim, view);
  el('readout').innerHTML =
    `t <b>${sim.timeS.toFixed(1)} s</b> · step <b>${stepMsEma.toFixed(1)} ms</b> · ` +
    `particles <b>${sim.count.toLocaleString('en-US')}</b><br>` +
    `min clearance above bed <b>${sim.lastMinClearanceM.toFixed(3)} m</b> (invariant: never below) · ` +
    `density error <b>${(sim.lastMeanDensityError * 100).toFixed(1)}%</b> · ` +
    `airborne spray <b>${sim.lastAirborneCount}</b>`;
}

// --- controls -------------------------------------------------------------
el<HTMLSelectElement>('sel-preset').addEventListener('change', (e) => {
  params.preset = (e.target as HTMLSelectElement).value as TankPreset;
  rebuild();
});
el<HTMLInputElement>('rng-height').addEventListener('input', (e) => {
  params.heightM = Number((e.target as HTMLInputElement).value);
  sim.setWave(params.heightM, params.periodS);
  refreshLabels();
});
el<HTMLInputElement>('rng-period').addEventListener('input', (e) => {
  params.periodS = Number((e.target as HTMLInputElement).value);
  sim.setWave(params.heightM, params.periodS);
  refreshLabels();
});
el<HTMLInputElement>('rng-depth').addEventListener('input', (e) => {
  params.depthM = Number((e.target as HTMLInputElement).value);
  refreshLabels();
});
el<HTMLInputElement>('rng-depth').addEventListener('change', rebuild);
el<HTMLSelectElement>('sel-spacing').addEventListener('change', (e) => {
  params.spacingM = Number((e.target as HTMLSelectElement).value);
  rebuild();
});
el<HTMLInputElement>('inp-seed').addEventListener('change', (e) => {
  params.seed = Math.trunc(Number((e.target as HTMLInputElement).value)) || 7;
  rebuild();
});
el<HTMLButtonElement>('btn-pause').addEventListener('click', (e) => {
  running = !running;
  (e.target as HTMLButtonElement).textContent = running ? 'Pause' : 'Resume';
});
el<HTMLButtonElement>('btn-step').addEventListener('click', () => {
  running = false;
  el<HTMLButtonElement>('btn-pause').textContent = 'Resume';
  sim.step();
});
el<HTMLButtonElement>('btn-reset').addEventListener('click', rebuild);
el<HTMLButtonElement>('btn-view-full').addEventListener('click', () => {
  view = VIEW_FULL;
});
el<HTMLButtonElement>('btn-view-break').addEventListener('click', () => {
  view = VIEW_BREAK;
});

refreshLabels();
requestAnimationFrame(frame);
