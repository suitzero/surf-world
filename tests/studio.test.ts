/**
 * Wave Studio verification. Thresholds stated up front:
 *
 * (a) Profile keys: every stage/hollowness gives finite control points that
 *     start at the crest (0,1) and end on flat water (FRONT_END_X, 0). The
 *     plunging BARREL stage overhangs (x along the curve goes back by
 *     > 0.3 Lf, i.e. a lip over a tube); SWELL never does.
 * (b) Breaker type follows the bathymetry (same swell H=1.8 m, T=12 s):
 *     gentle beach -> spilling (mean hollowness < 0.25, xi < 0.6);
 *     reef / point / slab -> hollow plunging (hollowness > 0.8).
 * (c) Peel follows the bathymetry: straight-swell shorebreak closes out
 *     (peel angle < 15 deg or instantaneous), the sandbar's A-frame peaks
 *     peel both ways at > 30 deg.
 * (d) Mirror symmetry: on the symmetric reef, +15 deg vs -15 deg swell swaps
 *     the left/right peel speeds (within 15%).
 * (e) Oblique incidence does not pile energy up at the strip ends:
 *     break height with a 15 deg swell stays within 30% of the 0 deg case.
 * (f) Determinism: same seed + params -> identical summaries.
 * (g) The surface mesh is finite and really overhangs at some instant on
 *     the reef (a column whose x is behind the previous column's x).
 */
import { describe, expect, it } from 'vitest';
import { makeBathymetry } from '../src/lab/studio/bathy.ts';
import type { StudioPreset } from '../src/lab/studio/bathy.ts';
import { FRONT_END_X, N_CTRL, evalFront, frontControls } from '../src/lab/studio/profile.ts';
import { NU, STRIDE, SurfaceBuilder } from '../src/lab/studio/surface.ts';
import { NS, WaveModel } from '../src/lab/studio/waves.ts';
import type { WaveSummary } from '../src/lab/studio/waves.ts';

function run(preset: StudioPreset, dir = 0, seconds = 110, seed = 7): WaveModel {
  const m = new WaveModel(makeBathymetry(preset), { heightM: 1.8, periodS: 12, directionDeg: dir, sets: false }, seed);
  for (let t = 0; t < seconds; t += 1 / 60) m.step(1 / 60);
  return m;
}

function lastFull(m: WaveModel): WaveSummary {
  const s = m.summaries.filter((x) => x.brokenFraction > 0.5);
  expect(s.length).toBeGreaterThan(0);
  return s[s.length - 1];
}

describe('Wave Studio profile', () => {
  it('(a) keys are finite, joined at both ends, and only the barrel overhangs', () => {
    const ctrl = new Float64Array(2 * N_CTRL);
    const r = [0, 0];
    const backtrack = (stage: number, hol: number): number => {
      frontControls(stage, hol, ctrl);
      let maxX = -Infinity;
      let worst = 0;
      for (let i = 0; i <= 400; i++) {
        evalFront(ctrl, (i / 400) * (N_CTRL - 1), r);
        expect(Number.isFinite(r[0]) && Number.isFinite(r[1])).toBe(true);
        maxX = Math.max(maxX, r[0]);
        worst = Math.max(worst, maxX - r[0]);
      }
      return worst;
    };
    for (const st of [0, 0.5, 1, 1.35, 1.7, 2, 2.6, 3]) {
      for (const h of [0, 0.5, 1]) {
        frontControls(st, h, ctrl);
        expect(ctrl[0]).toBeCloseTo(0, 6);
        expect(ctrl[1]).toBeCloseTo(1, 6);
        expect(ctrl[2 * N_CTRL - 2]).toBeCloseTo(FRONT_END_X, 6);
        expect(ctrl[2 * N_CTRL - 1]).toBeCloseTo(0, 6);
      }
    }
    const barrel = backtrack(1.7, 1);
    const swell = backtrack(0, 1);
    console.log(`[studio a] barrel backtrack ${barrel.toFixed(2)} Lf, swell ${swell.toFixed(3)} Lf`);
    expect(barrel).toBeGreaterThan(0.3);
    expect(swell).toBeLessThan(1e-6);
  });
});

describe('Wave Studio breaking vs bathymetry', () => {
  it('(b) breaker type follows the seabed slope', () => {
    const beach = lastFull(run('beach'));
    console.log(`[studio b] beach hollow ${beach.hollow.toFixed(2)} xi ${beach.xi.toFixed(2)}`);
    expect(beach.hollow).toBeLessThan(0.25);
    expect(beach.xi).toBeLessThan(0.6);
    for (const p of ['reef', 'point', 'slab'] as const) {
      const s = lastFull(run(p));
      console.log(`[studio b] ${p} hollow ${s.hollow.toFixed(2)} xi ${s.xi.toFixed(2)} d ${s.breakDepth.toFixed(2)}`);
      expect(s.hollow).toBeGreaterThan(0.8);
    }
  });

  it('(c) closeout on the shorebreak, peeling A-frames on the sandbar', () => {
    const sb = lastFull(run('shorebreak'));
    const ang = Math.max(Number.isNaN(sb.angleLeft) ? 0 : sb.angleLeft, Number.isNaN(sb.angleRight) ? 0 : sb.angleRight);
    console.log(`[studio c] shorebreak angles L ${sb.angleLeft} R ${sb.angleRight}`);
    expect(ang).toBeLessThan(15);
    const bar = lastFull(run('sandbar'));
    console.log(`[studio c] sandbar angles L ${bar.angleLeft.toFixed(1)} R ${bar.angleRight.toFixed(1)}`);
    expect(bar.angleLeft).toBeGreaterThan(30);
    expect(bar.angleRight).toBeGreaterThan(30);
  });

  it('(d) mirrored swell direction mirrors the peel on the symmetric reef', () => {
    const a = lastFull(run('reef', 15));
    const b = lastFull(run('reef', -15));
    console.log(`[studio d] +15: L ${a.peelLeft.toFixed(2)} R ${a.peelRight.toFixed(2)} | -15: L ${b.peelLeft.toFixed(2)} R ${b.peelRight.toFixed(2)}`);
    expect(Math.abs(a.peelLeft - b.peelRight) / a.peelLeft).toBeLessThan(0.15);
    expect(Math.abs(a.peelRight - b.peelLeft) / a.peelRight).toBeLessThan(0.15);
  });

  it('(e) oblique swell does not pile energy at the strip ends', () => {
    for (const p of ['beach', 'reef'] as const) {
      const a = lastFull(run(p, 0));
      const b = lastFull(run(p, 15));
      console.log(`[studio e] ${p} Hb 0deg ${a.breakHeight.toFixed(2)} 15deg ${b.breakHeight.toFixed(2)}`);
      expect(b.breakHeight / a.breakHeight).toBeLessThan(1.3);
    }
  });

  it('(f) deterministic per seed', () => {
    const a = run('sandbar', 8, 60, 11).summaries;
    const b = run('sandbar', 8, 60, 11).summaries;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('Wave Studio surface', () => {
  it('(g) mesh is finite and the reef barrel overhangs', () => {
    const m = new WaveModel(makeBathymetry('reef'), { heightM: 1.8, periodS: 12, directionDeg: 0, sets: false }, 7);
    const s = new SurfaceBuilder();
    let maxBack = 0;
    for (let t = 0; t < 45; t += 1 / 60) {
      m.step(1 / 60);
      if (t < 20) continue;
      s.build(m, 1 / 60, null);
      for (let j = 0; j < NS; j += 4) {
        let maxX = -Infinity;
        for (let i = 0; i < NU; i++) {
          const x = s.data[(j * NU + i) * STRIDE];
          maxX = Math.max(maxX, x);
          maxBack = Math.max(maxBack, maxX - x);
        }
      }
    }
    for (const v of s.data) expect(Number.isFinite(v)).toBe(true);
    console.log(`[studio g] max overhang ${maxBack.toFixed(2)} m`);
    expect(maxBack).toBeGreaterThan(0.8);
  });
});
