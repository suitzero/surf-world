/**
 * Wave Studio: forecast controls and moving sand. Thresholds stated up front:
 *
 * (a) Refraction: from 60 deg off the beach a 16 s swell arrives squarer than
 *     a 7 s one (by > 10 deg); compass -> local -> compass closes within 1 deg;
 *     a swell from behind the coast does not arrive.
 * (b) Tide: on the gentle beach +1 m breaks > 20 m further in, -1 m > 20 m
 *     further out, than mid tide.
 * (c) Wind: 20 kn offshore breaks shallower and more hollow than 20 kn onshore.
 * (d) Two swells: both trains keep their own period; the crossing makes some
 *     crests break further out than the main swell alone; the mesh is finite.
 *     Moving currents stay finite too.
 * (e) Sand is conserved (< 1 mm mean over 21 days), beds stay finite and the
 *     flow under 1.5 m/s, also for a steep-angled short swell.
 * (f) Big swell takes the bar > 90 m out, then small swell brings it > 40 m
 *     back in and the shore out again.
 * (g) Rips cut themselves under big swell (depth > 0.5 m) and are gone after
 *     four weeks of small swell.
 * (h) Angled swell moves the rip pattern, and the drift, the way the waves run;
 *     mirrored angle, mirrored sign.
 * (i) The moved bed changes the waves: after a storm the beach's break moves.
 */
import { describe, expect, it } from 'vitest';
import { makeBathymetry } from '../src/lab/studio/bathy.ts';
import type { StudioPreset } from '../src/lab/studio/bathy.ts';
import { CurrentField } from '../src/lab/studio/currents.ts';
import { arrive, comesFrom, isSandy, offBeach, seabedNow } from '../src/lab/studio/forecast.ts';
import { SNZ, SandModel } from '../src/lab/studio/sand.ts';
import { SurfaceBuilder } from '../src/lab/studio/surface.ts';
import { WaveModel } from '../src/lab/studio/waves.ts';
import type { SwellParams } from '../src/lab/studio/waves.ts';
import type { Bathymetry } from '../src/lab/studio/bathy.ts';

function run(b: Bathymetry, extra: Partial<SwellParams> = {}, seconds = 110): WaveModel {
  const m = new WaveModel(b, { heightM: 1.8, periodS: 12, directionDeg: 0, sets: false, ...extra }, 7);
  for (let t = 0; t < seconds; t += 1 / 60) m.step(1 / 60);
  return m;
}
const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const breakX = (m: WaveModel) => avg(m.summaries.filter((s) => s.train === 0).map((s) => s.breakX));

function weeks(preset: StudioPreset, phases: [number, number, number, number][]): { m: SandModel; vmax: number } {
  const m = new SandModel(makeBathymetry(preset));
  let vmax = 0;
  for (const [heightM, periodS, directionDeg, days] of phases) {
    const end = m.day + days;
    while (m.day < end - 1e-6) {
      m.step([{ heightM, periodS, directionDeg }], 0, Math.min(0.25, end - m.day));
      for (let n = 0; n < m.u.length; n += 7) vmax = Math.max(vmax, Math.hypot(m.u[n], m.v[n]));
    }
  }
  return { m, vmax };
}

describe('studio forecast', () => {
  it('bends long swells more than short ones', () => {
    const long = arrive({ heightM: 2, periodS: 16, from: 210 }, 270, 10);
    const short = arrive({ heightM: 2, periodS: 7, from: 210 }, 270, 10);
    expect(short.directionDeg - long.directionDeg).toBeGreaterThan(10);
    expect(arrive({ heightM: 2, periodS: 12, from: 90 }, 270, 10).heightM).toBe(0);
    for (const d of [-25, 0, 14]) {
      const back = arrive({ heightM: 1, periodS: 12, from: comesFrom(d, 12, 0, 10) }, 0, 10).directionDeg;
      expect(Math.abs(back - d)).toBeLessThan(1);
    }
    expect(offBeach(350, 10)).toBe(20);
  });

  it('tide moves the break', () => {
    const b = makeBathymetry('beach');
    const [lo, mid, hi] = [-1, 0, 1].map((t) => breakX(run(seabedNow(b, null, t))));
    console.log(`[forecast b] break x low ${lo.toFixed(0)} mid ${mid.toFixed(0)} high ${hi.toFixed(0)}`);
    expect(hi - mid).toBeGreaterThan(20);
    expect(mid - lo).toBeGreaterThan(20);
  });

  it('wind holds waves up or tips them over', () => {
    const b = makeBathymetry('sandbar');
    const off = run(b, { wind: { x: -10, z: 0 } });
    const on = run(b, { wind: { x: 10, z: 0 } });
    const f = (m: WaveModel, k: 'breakDepth' | 'hollow') => avg(m.summaries.map((s) => s[k]));
    console.log(`[forecast c] depth off ${f(off, 'breakDepth').toFixed(2)} on ${f(on, 'breakDepth').toFixed(2)}, hollow ${f(off, 'hollow').toFixed(2)} / ${f(on, 'hollow').toFixed(2)}`);
    expect(f(off, 'breakDepth')).toBeLessThan(f(on, 'breakDepth'));
    expect(f(off, 'hollow')).toBeGreaterThan(f(on, 'hollow'));
  });

  it('runs several swells at once', () => {
    const b = makeBathymetry('beach');
    const one = run(b, {}, 90);
    const m = new WaveModel(b, { heightM: 1.8, periodS: 12, directionDeg: 15, sets: false, others: [{ heightM: 1.3, periodS: 8, directionDeg: -25 }] }, 7);
    const s = new SurfaceBuilder();
    const cur = new CurrentField(m);
    for (let t = 0; t < 90; t += 1 / 60) {
      m.step(1 / 60);
      cur.accumulate(m, 1 / 60);
      if (cur.pending() >= 0.3) cur.update();
    }
    s.build(m, 1 / 60, null);
    expect(new Set(m.waves.map((w) => w.T))).toEqual(new Set([12, 8]));
    expect(s.data.every(Number.isFinite)).toBe(true);
    expect([...cur.uc, ...cur.vc].every(Number.isFinite)).toBe(true);
    const first = (w: WaveModel) => Math.min(...w.summaries.filter((q) => q.train === 0).map((q) => q.breakX));
    console.log(`[forecast d] first break alone ${first(one).toFixed(0)} crossing ${first(m).toFixed(0)}`);
    expect(first(m)).toBeLessThan(first(one));
  });
});

describe('moving sand', () => {
  it('knows which spots are sand', () => {
    const sandy = (['beach', 'sandbar', 'shorebreak', 'reef', 'point', 'slab', 'jetty', 'wedge', 'pier'] as StudioPreset[]).filter((p) => isSandy(makeBathymetry(p)));
    expect(sandy).toEqual(['beach', 'sandbar', 'shorebreak']);
  });

  it('winter storm: bar offshore and rips; summer: back in and filled; sand conserved', () => {
    const m0 = new SandModel(makeBathymetry('beach'));
    const { m: a } = weeks('beach', [[3, 12, 0, 12]]);
    const { m: b, vmax } = weeks('beach', [[3, 12, 0, 12], [0.8, 12, 0, 28]]);
    const [w, s] = [a.report(0), b.report(0)];
    console.log(`[sand f] storm bar ${w.barOut.toFixed(0)} m out, ${w.rips.length} rips; summer bar line ${a.barX.toFixed(0)} -> ${b.barX.toFixed(0)}, shore ${w.shore.toFixed(0)} -> ${s.shore.toFixed(0)}, rips ${s.rips.length}`);
    expect(w.barOut).toBeGreaterThan(90);
    expect(Math.max(...w.rips.map((r) => r.dig))).toBeGreaterThan(0.5);
    expect(b.barX - a.barX).toBeGreaterThan(40);
    expect(s.shore).toBeLessThan(w.shore);
    expect(s.rips.length).toBe(0);
    expect(Math.abs(avg([...b.bed]) - avg([...m0.bed]))).toBeLessThan(0.001);
    expect(vmax).toBeLessThan(1.5);
    // and the waves notice
    const base = makeBathymetry('beach');
    const [x0, x1] = [breakX(run(base)), breakX(run(seabedNow(base, a, 0)))];
    console.log(`[sand i] break x before ${x0.toFixed(0)} after ${x1.toFixed(0)}`);
    expect(Math.abs(x1 - x0)).toBeGreaterThan(5);
  }, 60000);

  it('angled swell carries the pattern along; steep short swell stays stable', () => {
    // Alongshore shift (m) between day 16 and 19 that lines the bar row up best.
    const shift = (dir: number) => {
      const { m, vmax } = weeks('sandbar', [[1.8, 9, dir, 16]]);
      const row = () => {
        const i = Math.round(m.barX / 2);
        return Array.from({ length: SNZ }, (_, k) => m.bed[k * 141 + i]);
      };
      const before = row();
      while (m.day < 19 - 1e-6) m.step([{ heightM: 1.8, periodS: 9, directionDeg: dir }], 0, Math.min(0.25, 19 - m.day));
      const after = row();
      let best = [-Infinity, 0];
      for (let d = -8; d <= 8; d++) {
        const mean = avg(before);
        const c = before.reduce((s, v, k) => s + (v - mean) * after[(k + d + SNZ) % SNZ], 0);
        if (c > best[0]) best = [c, d];
      }
      expect(m.bed.every(Number.isFinite)).toBe(true);
      expect(vmax).toBeLessThan(1.5);
      return [best[1] * 3.125, m.drift([{ heightM: 1.8, periodS: 9, directionDeg: dir }], 0)];
    };
    const [p, n] = [shift(30), shift(-30)];
    console.log(`[sand h] +30: ${p[0].toFixed(0)} m, ${p[1].toFixed(0)} m3/day; -30: ${n[0].toFixed(0)} m, ${n[1].toFixed(0)}`);
    expect(p[0]).toBeLessThan(0);
    expect(n[0]).toBeGreaterThan(0);
    expect(p[1]).toBeLessThan(0);
    expect(n[1]).toBeCloseTo(-p[1], 3);
  }, 60000);
});
