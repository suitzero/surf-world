import { TankSim, TANK_DEFAULTS } from '../src/lab/tank/sim.ts';

function asciiSnapshot(sim: TankSim, x0: number, x1: number, label: string): void {
  const cols = 110, rows = 26, yTop = 2.6, yBot = -3.9;
  const grid: string[][] = Array.from({length: rows}, () => Array(cols).fill(' '));
  for (let r = 0; r < rows; r++) {
    const y = yTop - (r / (rows - 1)) * (yTop - yBot);
    for (let c = 0; c < cols; c++) {
      const x = x0 + (c / (cols - 1)) * (x1 - x0);
      if (y < sim.bed.bedY(x)) grid[r][c] = '#';
    }
  }
  for (let i = 0; i < sim.count; i++) {
    const x = sim.px[i], y = sim.py[i];
    if (x < x0 || x > x1 || y > yTop || y < yBot) continue;
    const c = Math.floor(((x - x0) / (x1 - x0)) * cols);
    const r = Math.floor(((yTop - y) / (yTop - yBot)) * rows);
    if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
    grid[r][c] = sim.foam[i] > 0.45 ? 'o' : sim.foam[i] > 0.18 ? '+' : '*';
  }
  console.log(`--- ${label} t=${sim.timeS.toFixed(1)} x[${x0},${x1}] (# bed, * water, + aerated, o foam)`);
  for (const row of grid) console.log(row.join(''));
}

// Reef, bigger wave: barrel attempt
const reef = new TankSim({ ...TANK_DEFAULTS, preset: 'reef', heightM: 2.2, periodS: 9 });
console.log(`reef H2.2 T9 count=${reef.count}`);
let maxAir = 0, maxFoam = 0, fastCount = 0;
for (let s = 0; s < 60 * 48; s++) {
  reef.step();
  if (reef.lastAirborneCount > maxAir) maxAir = reef.lastAirborneCount;
  if (s % 10 === 0 && s > 60 * 30) {
    let foam = 0; fastCount = 0;
    for (let i = 0; i < reef.count; i++) {
      if (reef.foam[i] > 0.45) foam++;
      if (Math.hypot(reef.vx[i], reef.vy[i]) > 6) fastCount++;
    }
    if (foam > maxFoam) maxFoam = foam;
  }
  if (s === 60 * 40 || s === 60 * 43 || s === 60 * 46) asciiSnapshot(reef, 30, 75, 'reef break zone');
}
console.log(`reef: maxAir=${maxAir} maxFoam=${maxFoam} particles>6m/s=${fastCount} densErr=${reef.lastMeanDensityError.toFixed(3)} minClear=${reef.lastMinClearanceM.toFixed(3)}`);
