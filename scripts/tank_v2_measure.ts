import { TankSim, TANK_DEFAULTS } from '../src/lab/tank/sim.ts';

const sim = new TankSim({ ...TANK_DEFAULTS });
console.log('count', sim.count, 'per slab', Array.from({length:9},(_,k)=>sim.slabStart[k+1]-sim.slabStart[k]).join(','));
const crest0 = sim.bed.crestIn(35, 62, 4);
console.log('crest0 center', crest0, 'vol0', sim.bed.volume().toFixed(2));
let minClear = Infinity, maxFoam = 0, foamAcc = 0, foamN = 0, maxExtent = 0;
const t0 = performance.now();
const SEC = 60;
for (let s = 0; s < SEC * 60; s++) {
  sim.step();
  if (sim.lastMinClearanceM < minClear) minClear = sim.lastMinClearanceM;
  if (s >= 30 * 60 && s % 30 === 0) {
    const f = sim.foamCount();
    foamAcc += f; foamN++;
    if (f > maxFoam) maxFoam = f;
    const e = sim.foamExtentM();
    if (e.length > maxExtent) maxExtent = e.length;
  }
}
const ms = (performance.now() - t0) / (SEC * 60);
const crest1 = sim.bed.crestIn(35, 62, 4);
console.log(`ms/step=${ms.toFixed(1)} minClear=${minClear.toFixed(4)} foamPeak=${maxFoam} foamMean=${(foamAcc/foamN).toFixed(0)} extentMax=${maxExtent}m densErr=${sim.lastMeanDensityError.toFixed(3)} overflow=${sim.neighborOverflow}`);
console.log('crest1 center', crest1, 'vol drift %', ((sim.bed.volume()/sim.initialBedVolume-1)*100).toFixed(4));
for (let k=0;k<9;k++) console.log(' row',k,'z',sim.bed.rowZ[k],'crest',sim.bed.crestIn(35,62,k));
console.log('hash', sim.stateHash());
