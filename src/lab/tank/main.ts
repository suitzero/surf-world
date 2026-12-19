/**
 * Particle Tank page wiring — experiment bench over ONE unified particle
 * state. Side/Front/Top are projections of that state (render.ts).
 * Height/period/direction/morpho apply live; bathymetry/depth/spacing/
 * seed rebuild. Readouts show step cost, foam coverage, bed crest and
 * the no-particle-below-bed invariant live.
 */
import { TankSim, TANK_DEFAULTS } from './sim.ts';
import type { TankParams, TankPreset } from './sim.ts';
import { drawFront, drawSide, drawTop, VIEW_BREAK, VIEW_FULL } from './render.ts';
import type { TankView } from './render.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

const ctxSide = el<HTMLCanvasElement>('cv-side').getContext('2d');
const ctxFront = el<HTMLCanvasElement>('cv-front').getContext('2d');
const ctxTop = el<HTMLCanvasElement>('cv-top').getContext('2d');
if (!ctxSide || !ctxFront || !ctxTop) throw new Error('no 2d context');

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
  el('val-direction').textContent = `${(params.directionDeg ?? 0).toFixed(0)}°`;
  el('val-morpho').textContent = `×${(params.morphoFactor ?? 0).toFixed(0)}`;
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
  drawSide(ctxSide as CanvasRenderingContext2D, sim, view);
  drawFront(ctxFront as CanvasRenderingContext2D, sim);
  drawTop(ctxTop as CanvasRenderingContext2D, sim);
  const center = Math.floor(sim.params.slices / 2);
  const crest = sim.bed.crestIn(35, 62, center);
  const foam = sim.foamCount();
  const ext = sim.foamExtentM();
  el('readout').innerHTML =
    `t <b>${sim.timeS.toFixed(1)} s</b> · step <b>${stepMsEma.toFixed(1)} ms</b> · ` +
    `particles <b>${sim.count.toLocaleString('en-US')}</b> · foam <b>${foam.toLocaleString('en-US')}</b> ` +
    `(whitewater x ${ext.x0}–${ext.x1} m)<br>` +
    `min clearance above bed <b>${sim.lastMinClearanceM.toFixed(3)} m</b> (invariant: never below) · ` +
    `bed crest (center) <b>x ${crest.x.toFixed(1)} m, y ${crest.y.toFixed(2)} m</b> · ` +
    `sediment drift <b>${((sim.bed.volume() / sim.initialBedVolume - 1) * 100).toFixed(3)}%</b>`;
}

// --- controls -------------------------------------------------------------
el<HTMLSelectElement>('sel-preset').addEventListener('change', (e) => {
  params.preset = (e.target as HTMLSelectElement).value as TankPreset;
  rebuild();
});
el<HTMLInputElement>('rng-height').addEventListener('input', (e) => {
  params.heightM = Number((e.target as HTMLInputElement).value);
  sim.setWave(params.heightM, params.periodS, params.directionDeg);
  refreshLabels();
});
el<HTMLInputElement>('rng-period').addEventListener('input', (e) => {
  params.periodS = Number((e.target as HTMLInputElement).value);
  sim.setWave(params.heightM, params.periodS, params.directionDeg);
  refreshLabels();
});
el<HTMLInputElement>('rng-direction').addEventListener('input', (e) => {
  params.directionDeg = Number((e.target as HTMLInputElement).value);
  sim.setWave(params.heightM, params.periodS, params.directionDeg);
  refreshLabels();
});
el<HTMLInputElement>('rng-morpho').addEventListener('input', (e) => {
  params.morphoFactor = Number((e.target as HTMLInputElement).value);
  sim.setMorphoFactor(params.morphoFactor);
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
