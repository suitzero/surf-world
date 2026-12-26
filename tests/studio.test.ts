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
 * (h) Currents, gentle beach, normal swell: in the surf zone the flow near
 *     the bed is offshore (undertow) and at the surface shoreward; mean
 *     alongshore current |V| < 0.1 m/s (no longshore drive).
 * (i) Sandbar: depth-mean flow in the rip channel (z = 100) between the bar
 *     and the shore is offshore, at > 0.2 m/s.
 * (j) Oblique swell on the beach drives a longshore current along the wave
 *     travel direction (-z for +15 deg), |V| > 0.1 m/s, mirrored at -15 deg.
 * (k) Instantaneous flow on the reef: ahead of a steep crest the water near
 *     the surface is drawn seaward (u < -0.3 m/s), under the crest it goes
 *     shoreward (u > 1 m/s), and it rises on the face (w > 0.5 m/s); on the
 *     face itself the water climbs, and moves at c where the face is flat.
 * (l) Jetty, +14 deg swell: the exposed side gets clearly bigger waves than
 *     the sheltered side (> 1.15x), waves end on the rocks (splashes), and
 *     the depth-mean flow along the exposed wall is offshore (< -0.2 m/s).
 * (m) Pier: waves pass (no dead slice at the tip); the banks beside it break
 *     further out than the scoured channel under the deck (> 20 m), and the
 *     flow under the deck is offshore (< -0.2 m/s).
 * (n) Wedge (smooth wall, 30 deg swell): the reflected crest leaves the wall
 *     (its energy reaches 60 m away) and never exceeds the incoming height;
 *     beside the wall the crossing is > 1.4x the incoming wave and breaks
 *     > 20 m further out than the open beach; the rubble jetty reflects less
 *     than the wall; the reflection-free side has no reflected wave.
 */
import { describe, expect, it } from 'vitest';
import { PRESETS, makeBathymetry } from '../src/lab/studio/bathy.ts';
import { findRips } from '../src/lab/studio/rips.ts';
import { compileTerrain } from '../src/lab/studio/terrain.ts';
import type { StudioPreset } from '../src/lab/studio/bathy.ts';
import { FRONT_END_X, N_CTRL, evalFront, frontControls } from '../src/lab/studio/profile.ts';
import { CurrentField } from '../src/lab/studio/currents.ts';
import { OrbitalField } from '../src/lab/studio/orbital.ts';
import { faceVelocity } from '../src/lab/studio/overlay.ts';
import { NU, STRIDE, SurfaceBuilder } from '../src/lab/studio/surface.ts';
import { NS, SLICE_DZ, WaveModel } from '../src/lab/studio/waves.ts';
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

function flow(preset: StudioPreset, dir: number): { m: WaveModel; c: CurrentField } {
  const m = new WaveModel(makeBathymetry(preset), { heightM: 1.8, periodS: 12, directionDeg: dir, sets: false }, 7);
  const c = new CurrentField(m);
  // 90 s of waves; after 20 s the circulation is spun up 5x faster (same
  // period-averaged forcing replayed), as the page does while pre-rolling.
  for (let t = 0; t < 90; t += 1 / 30) {
    m.step(1 / 30);
    c.accumulate(m, 1 / 30);
    if (c.pending() >= 1) c.update(t > 20 ? 5 : 1);
  }
  return { m, c };
}

describe('Wave Studio currents', () => {
  const o = [0, 0];
  it('(h) undertow near the bed, shoreward at the surface, no longshore drive', () => {
    const { m, c } = flow('beach', 0);
    let bed = 0;
    let top = 0;
    let v = 0;
    let n = 0;
    for (let j = 10; j < NS - 10; j += 4)
      for (let x = 180; x < 225; x += 4) {
        const d = -m.table.bed(j, x);
        if (d < 0.5 || d > 2.6) continue;
        c.sample(x, j, 0, o);
        bed += o[0];
        c.sample(x, j, 1, o);
        top += o[0];
        c.sample(x, j, 0.5, o);
        v += o[1];
        n++;
      }
    console.log(`[studio h] surf zone mean u bed ${(bed / n).toFixed(2)} surface ${(top / n).toFixed(2)} V ${(v / n).toFixed(2)} m/s`);
    expect(bed / n).toBeLessThan(-0.05);
    expect(top / n).toBeGreaterThan(0.1);
    expect(Math.abs(v / n)).toBeLessThan(0.1);
  });

  it('(i) rip current in the sandbar channel', () => {
    const { m, c } = flow('sandbar', 0);
    const j = Math.round(100 / SLICE_DZ);
    let u = 0;
    let n = 0;
    for (let x = 150; x < 200; x += 2) {
      if (-m.table.bed(j, x) < 0.5) continue;
      for (const s of [0, 0.25, 0.5, 0.75, 1]) {
        c.sample(x, j, s, o);
        u += o[0];
        n++;
      }
    }
    console.log(`[studio i] rip channel depth-mean u ${(u / n).toFixed(2)} m/s`);
    expect(u / n).toBeLessThan(-0.2);
  });

  it('(j) oblique swell drives a longshore current along the wave travel', () => {
    const mean = (dir: number) => {
      const { m, c } = flow('beach', dir);
      let v = 0;
      let n = 0;
      for (let j = 20; j < NS - 20; j += 4)
        for (let x = 180; x < 225; x += 4) {
          if (-m.table.bed(j, x) < 0.5) continue;
          c.sample(x, j, 0.5, o);
          v += o[1];
          n++;
        }
      return v / n;
    };
    const a = mean(15);
    const b = mean(-15);
    console.log(`[studio j] longshore V +15deg ${a.toFixed(2)} -15deg ${b.toFixed(2)} m/s`);
    expect(a).toBeLessThan(-0.1);
    expect(b).toBeGreaterThan(0.1);
  });
});

describe('Wave Studio instantaneous flow', () => {
  it('(k) water is drawn seaward ahead of the wave, up the face, shoreward under the crest', () => {
    const m = new WaveModel(makeBathymetry('reef'), { heightM: 1.8, periodS: 12, directionDeg: 0, sets: false }, 7);
    const s = new SurfaceBuilder();
    const orb = new OrbitalField();
    const j = NS >> 1;
    const v = [0, 0, 0];
    let seen = 0;
    let back = Infinity;
    let crest = -Infinity;
    let rise = -Infinity;
    for (let t = 0; t < 60 && !seen; t += 1 / 60) {
      m.step(1 / 60);
      const w = m.waves.find((q) => !q.dead[j] && q.st[j] < 1 && q.q[j] > 0.9);
      if (!w) continue;
      seen = 1;
      s.build(m, 1 / 60, null);
      orb.begin(m);
      orb.compute(s, j);
      for (let x = w.xc[j] - 4; x < w.xc[j] + 25; x += 0.5) {
        orb.sample(x, 0.95, v);
        if (x > w.xc[j] + 2) back = Math.min(back, v[0]);
        else crest = Math.max(crest, v[0]);
        rise = Math.max(rise, v[1]);
      }
    }
    console.log(`[studio k] ahead ${back.toFixed(2)} crest ${crest.toFixed(2)} rise ${rise.toFixed(2)} m/s`);
    expect(seen).toBe(1);
    expect(back).toBeLessThan(-0.3);
    expect(crest).toBeGreaterThan(1);
    expect(rise).toBeGreaterThan(0.5);
    const f = [0, 0];
    faceVelocity(5, 0, -1, 0, f); // flat water at the toe: at rest
    expect(Math.abs(f[0]) + Math.abs(f[1])).toBeLessThan(1e-9);
    faceVelocity(5, 0.5, 0, 1, f); // vertical face: climbing
    expect(f[1]).toBeGreaterThan(3);
  });
});

/** Depth-mean cross-shore flow over an x-range on the slice at z. */
function meanU(m: WaveModel, c: CurrentField, z: number, xa: number, xb: number): number {
  const o = [0, 0];
  const j = Math.floor(z / SLICE_DZ);
  let u = 0;
  let n = 0;
  for (let x = xa; x < xb; x += 2) {
    if (-m.table.bed(j, x) < 0.5) continue;
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      c.sample(x, j, s, o);
      u += o[0];
      n++;
    }
  }
  return u / n;
}

/** Last break position (m) on the slice at z. */
function breakAt(m: WaveModel, z: number): number {
  const j = Math.floor(z / SLICE_DZ);
  for (let k = m.onsets.length - 3; k >= 0; k -= 3) if (Math.floor(m.onsets[k + 1] / SLICE_DZ) === j) return m.onsets[k];
  return NaN;
}

describe('Wave Studio structures', () => {
  it('(l) jetty: bigger on the exposed side, waves end on the rocks, rip along the wall', () => {
    const { m, c } = flow('jetty', 14);
    const lee: number[] = [];
    const exposed: number[] = [];
    for (let t = 0; t < 12; t += 1 / 60) {
      m.step(1 / 60);
      for (const w of m.waves)
        for (let j = 0; j < NS; j++) {
          if (w.dead[j] || m.onRocks[j] || Math.abs(w.xc[j] - 154) > 0.1) continue;
          const e = (j + 0.5) * SLICE_DZ - 70;
          if (e < 0 && e > -30) lee.push(w.H[j]);
          if (e > 0 && e < 30) exposed.push(w.H[j]);
        }
    }
    const max = (a: number[]) => Math.max(...a);
    const u = meanU(m, c, 88, 150, 200);
    console.log(`[studio l] H exposed ${max(exposed).toFixed(2)} lee ${max(lee).toFixed(2)} m, rip ${u.toFixed(2)} m/s, splashes ${m.splashes.length / 3}`);
    expect(max(exposed) / max(lee)).toBeGreaterThan(1.15);
    expect(m.splashes.length).toBeGreaterThan(0);
    expect(u).toBeLessThan(-0.2);
  });

  it('(o) GFL: a program becomes the bed it describes, and bad ones say where they fail', () => {
    const wrap = (body: string) => `(scene (scale :factor 0.1 (translate :offset [-150 0 -100] ${body})))`;
    const slope = '(translate :offset [236 0 0] (plane :normal [-0.05 1 0]))';
    const t = compileTerrain(wrap(`(union (material :color "yellow" ${slope}) (material :color "dark-gray" (translate :offset [150 -4 100] (box :size [6 3 6]))))`));
    expect(t.bed(40, 20)).toBeCloseTo((40 - 236) * 0.05, 1);
    expect(t.bed(150, 100)).toBeCloseTo(-1, 1);
    expect(t.rock(150, 100)).toBeGreaterThan(0.9);
    expect(t.rock(40, 20)).toBe(0);
    expect(t.structure).toBeUndefined();
    // Walls and piers are read off the geometry.
    const wall = compileTerrain(wrap(`(union ${slope} (material :color "light-gray" (translate :offset [190 -3 60] (box :size [60 6 3]))))`)).structure!;
    expect(wall.kind).toBe('jetty');
    expect(Math.abs(wall.z - 60)).toBeLessThan(1.6);
    expect(Math.abs(wall.tipX - 130)).toBeLessThan(2);
    expect(wall.reflect!.tan).toBeGreaterThan(1.5);
    const pier = makeBathymetry('pier');
    expect(pier.structure!.piles.length).toBe(32);
    expect(pier.bed(126, 97)).toBeLessThan(-4); // timber is not seabed
    expect(() => compileTerrain(wrap('(union\n (plan))'))).toThrow(/plan.*line 2/s);
    expect(() => compileTerrain(wrap('(sphere :radius 5)'))).toThrow(/No ground under/);
    for (const p of PRESETS) expect(makeBathymetry(p.id).bed(290, 100)).toBeGreaterThan(0);
  });

  it('(p) rip lanes: beside the jetty, under the pier, between the bars, none on a straight beach', () => {
    const lanes = (p: StudioPreset, dir: number) => findRips(flow(p, dir).c);
    const jetty = lanes('jetty', 14);
    expect(jetty.length).toBeGreaterThan(0);
    const mid = jetty[0].pts[jetty[0].pts.length >> 1];
    expect(mid[1]).toBeGreaterThan(76); // exposed side, within 30 m of the rocks
    expect(mid[1]).toBeLessThan(105);
    for (const p of ['pier', 'sandbar'] as const) {
      const [l] = lanes(p, 0);
      expect(l.peak).toBeGreaterThan(0.4);
      expect(Math.abs(l.pts[l.pts.length >> 1][1] - 100)).toBeLessThan(8);
      expect(l.pts[0][0] - l.pts[l.pts.length - 1][0]).toBeGreaterThan(40); // runs seaward
    }
    // The push of single crests must average out: no stray rips where nothing varies along the shore.
    expect(lanes('shorebreak', 0)).toHaveLength(0);
  }, 60000);

  it('(q) on an even slope a bigger wave breaks deeper and further out', () => {
    const bed = compileTerrain('(scene (scale :factor 0.1 (translate :offset [-150 0 -100] (translate :offset [0 -10 0] (plane :normal [-0.0424 1 0])))))');
    const m = new WaveModel(bed, { heightM: 1, periodS: 10, directionDeg: 0, sets: false, heights: [0.62, 1.46, 2.42] }, 7);
    const at: { x: number; d: number; H: number }[] = [];
    for (let t = 0; t < 50; t += 1 / 60) {
      m.step(1 / 60);
      for (const w of m.waves) if (w.id < 3 && !Number.isNaN(w.onsetT[64])) at[w.id] = { x: w.onsetX[64], d: w.onsetD[64], H: w.onsetH[64] };
    }
    console.log(`[studio q] ${at.map((b) => `${b.H.toFixed(1)} m breaks in ${b.d.toFixed(1)} m, ${(236 - b.x).toFixed(0)} m out`).join(' | ')}`);
    expect(at[1].x).toBeLessThan(at[0].x - 15);
    expect(at[2].x).toBeLessThan(at[1].x - 15);
    for (const b of at) expect(Math.abs(b.H / b.d - 0.84)).toBeLessThan(0.05);
  });

  it('(m) pier: waves pass, the banks break first, rip under the deck', () => {
    const { m, c } = flow('pier', 0);
    const under = breakAt(m, 100);
    const beside = breakAt(m, 126);
    const u = meanU(m, c, 100, 150, 200);
    console.log(`[studio m] break x under ${under.toFixed(0)} beside ${beside.toFixed(0)} m, flow under deck ${u.toFixed(2)} m/s`);
    expect(under - beside).toBeGreaterThan(20);
    expect(u).toBeLessThan(-0.2);
  });

  it('(n) wedge: the bounced wave adds to the incoming one beside the wall', () => {
    const probe = (preset: StudioPreset, dir: number) => {
      const m = new WaveModel(makeBathymetry(preset), { heightM: 1.8, periodS: 12, directionDeg: dir, sets: false }, 7);
      const refl = new Float64Array(NS);
      const inc = new Float64Array(NS);
      const sum = new Float64Array(NS);
      for (let t = 0; t < 75; t += 1 / 60) {
        m.step(1 / 60);
        if (t < 45) continue;
        for (const w of m.waves)
          for (let j = 0; j < NS; j++) {
            if (w.dead[j] || m.onRocks[j] || w.st[j] >= 1 || w.xc[j] < 160 || w.xc[j] > 200) continue;
            if (w.reflected) refl[j] = Math.max(refl[j], w.H[j]);
            else {
              inc[j] = Math.max(inc[j], w.H[j]);
              sum[j] = Math.max(sum[j], w.H[j] + w.boost[j]);
            }
          }
      }
      return { m, refl, inc, sum };
    };
    const at = (z: number) => Math.floor(z / SLICE_DZ);
    const w = probe('wedge', 30);
    const jet = probe('jetty', 14);
    const gain = w.sum[at(47)] / w.inc[at(130)];
    const early = breakAt(w.m, 130) - breakAt(w.m, 47);
    console.log(`[studio n] at wall x${gain.toFixed(2)}, breaks ${early.toFixed(0)} m earlier; reflected ${w.refl[at(47)].toFixed(2)} m at the wall, ${w.refl[at(100)].toFixed(2)} m 60 m away; jetty ${jet.refl[at(85)].toFixed(2)}`);
    expect(gain).toBeGreaterThan(1.4);
    expect(early).toBeGreaterThan(20);
    expect(w.refl[at(100)]).toBeGreaterThan(0.4);
    expect(Math.max(...w.refl)).toBeLessThan(Math.max(...w.inc));
    expect(jet.refl[at(85)] / jet.inc[at(85)]).toBeLessThan(w.refl[at(47)] / w.inc[at(47)]);
    expect(Math.max(...w.refl.slice(0, at(30)))).toBeLessThan(0.05);
  });
});
