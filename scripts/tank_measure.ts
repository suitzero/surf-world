import { TankSim, TANK_DEFAULTS } from '../src/lab/tank/sim.ts';

function gaugeH(a: number[]): number {
  const v = a.filter(x => !Number.isNaN(x));
  return Math.max(...v) - Math.min(...v);
}

// --- Beach default: invariant + shoaling + breaking, 60 s
{
  const sim = new TankSim({ ...TANK_DEFAULTS });
  let minClear = Infinity, maxAir = 0, maxFoam = 0, maxVx = 0, errAcc = 0, errN = 0;
  const g18: number[] = [], g40: number[] = [], g46: number[] = [], g52: number[] = [], g58: number[] = [];
  const t0 = performance.now();
  for (let s = 0; s < 60 * 60; s++) {
    sim.step();
    if (sim.lastMinClearanceM < minClear) minClear = sim.lastMinClearanceM;
    if (sim.lastAirborneCount > maxAir) maxAir = sim.lastAirborneCount;
    if (s >= 60 * 35) {
      errAcc += sim.lastMeanDensityError; errN++;
      g18.push(sim.surfaceHeightAt(18));
      g40.push(sim.surfaceHeightAt(40));
      g46.push(sim.surfaceHeightAt(46));
      g52.push(sim.surfaceHeightAt(52));
      g58.push(sim.surfaceHeightAt(58));
      const v = sim.maxSurfaceVx(40, 66);
      if (v > maxVx) maxVx = v;
      if (s % 10 === 0) {
        let foam = 0;
        for (let i = 0; i < sim.count; i++) if (sim.foam[i] > 0.45) foam++;
        if (foam > maxFoam) maxFoam = foam;
      }
    }
  }
  const ms = (performance.now() - t0) / 3600;
  console.log(`BEACH default count=${sim.count} ms/step=${ms.toFixed(1)} minClear=${minClear.toFixed(4)} densErr=${(errAcc/errN).toFixed(3)} overflow=${sim.neighborOverflow}`);
  console.log(`  H@18(d3.50)=${gaugeH(g18).toFixed(2)} H@40(d3.13)=${gaugeH(g40).toFixed(2)} H@46(d2.67)=${gaugeH(g46).toFixed(2)} H@52(d2.11)=${gaugeH(g52).toFixed(2)} H@58(d1.55)=${gaugeH(g58).toFixed(2)}`);
  console.log(`  maxAir=${maxAir} maxFoam=${maxFoam} maxSurfVx(40..66)=${maxVx.toFixed(2)} phaseSpeed@52=${Math.sqrt(9.81*2.11).toFixed(2)} hash=${sim.stateHash()}`);
}

// --- Reef H2.2 T9: void detection via flood fill
{
  const sim = new TankSim({ ...TANK_DEFAULTS, preset: 'reef', heightM: 2.2, periodS: 9 });
  const cell = 0.25, x0 = 38, x1 = 72, yBot = -2.2, yTop = 2.6;
  const cols = Math.floor((x1 - x0) / cell), rows = Math.floor((yTop - yBot) / cell);
  let maxVoid = 0, voidSamples = 0, samples = 0, maxAir = 0, maxFoam = 0;
  for (let s = 0; s < 60 * 48; s++) {
    sim.step();
    if (sim.lastAirborneCount > maxAir) maxAir = sim.lastAirborneCount;
    if (s < 60 * 30 || s % 15 !== 0) continue;
    samples++;
    const water = new Uint8Array(cols * rows);
    for (let i = 0; i < sim.count; i++) {
      const c = Math.floor((sim.px[i] - x0) / cell);
      const r = Math.floor((sim.py[i] - yBot) / cell);
      if (c >= 0 && c < cols && r >= 0 && r < rows) water[r * cols + c] = 1;
    }
    // flood fill empty space from top row
    const seen = new Uint8Array(cols * rows);
    const stack: number[] = [];
    for (let c = 0; c < cols; c++) {
      const idx = (rows - 1) * cols + c;
      if (!water[idx]) { seen[idx] = 1; stack.push(idx); }
    }
    while (stack.length) {
      const idx = stack.pop()!;
      const c = idx % cols, r = (idx / cols) | 0;
      const nb = [c > 0 ? idx - 1 : -1, c < cols - 1 ? idx + 1 : -1, r > 0 ? idx - cols : -1, r < rows - 1 ? idx + cols : -1];
      for (const m of nb) if (m >= 0 && !water[m] && !seen[m]) { seen[m] = 1; stack.push(m); }
    }
    let voidCells = 0;
    for (let r = 0; r < rows; r++) {
      const y = yBot + r * cell;
      if (y > 0.4) continue; // voids of interest are at/below crest zone
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const x = x0 + c * cell;
        if (!water[idx] && !seen[idx] && y > sim.bed.bedY(x) + 0.1) voidCells++;
      }
    }
    if (voidCells > maxVoid) maxVoid = voidCells;
    if (voidCells > 0) voidSamples++;
    let foam = 0;
    for (let i = 0; i < sim.count; i++) if (sim.foam[i] > 0.45) foam++;
    if (foam > maxFoam) maxFoam = foam;
  }
  console.log(`REEF H2.2 T9 count=${sim.count} maxVoidCells=${maxVoid} (cell 0.25m, area=${(maxVoid*0.0625).toFixed(2)}m2) voidSamples=${voidSamples}/${samples} maxAir=${maxAir} maxFoam=${maxFoam}`);
}
