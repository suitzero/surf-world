/**
 * Wave Studio — from a surf forecast to the strip of sea on screen.
 *
 * A forecast gives deep-water numbers and compass directions ("SW 1.8 m at
 * 14 s, wind E 10 kn, tide falling"). The studio starts in about 10 m of
 * water, looking at one beach. In between a swell bends and changes height:
 *
 *  - Snell: sin(theta) / c is constant. Long swells feel the bottom early, so
 *    a 16 s swell 60 deg off the beach arrives nearly square while a 7 s one
 *    keeps most of its angle and only brushes past.
 *  - Bending spreads its energy (sqrt(cos ratio)); slowing down piles it up.
 *
 * Straight, parallel depth lines are assumed: no islands, points or canyons
 * offshore. Angles: 0 = straight onto the beach, + = travels toward -z.
 */
import type { Bathymetry } from './bathy.ts';
import type { SandModel } from './sand.ts';
import { G, waveNumber } from './waves.ts';
import type { Train } from './waves.ts';

export interface Swell {
  heightM: number;
  periodS: number;
  /** Compass direction it comes from (deg), offshore. */
  from: number;
}

export interface Forecast {
  /** Compass direction the beach looks at (deg): 270 = open to the west. */
  faces: number;
  swells: Swell[];
  wind: { knots: number; from: number };
  /** Water level against mean sea level (m). */
  tide: number;
}

const RAD = Math.PI / 180;
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function compass(deg: number): string {
  return POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

/** Angle off the beach normal of something coming from `from`, -180..180. */
export function offBeach(from: number, faces: number): number {
  return ((((faces - from) % 360) + 540) % 360) - 180;
}

/** Swells further round than this run along the coast and do not arrive. */
export const MAX_ANGLE = 80;

function speeds(T: number, depth: number): { c0: number; c: number; cg: number } {
  const w = (2 * Math.PI) / T;
  const kd = waveNumber(w, depth) * depth;
  const c = (w * depth) / kd;
  return { c0: (G * T) / (2 * Math.PI), c, cg: 0.5 * c * (1 + (2 * kd) / Math.sinh(Math.min(40, 2 * kd))) };
}

/** The swell as it enters the strip, `depth` metres deep; height 0 when it cannot reach the beach. */
export function arrive(s: Swell, faces: number, depth: number): Train {
  const off = offBeach(s.from, faces);
  if (Math.abs(off) > MAX_ANGLE) return { heightM: 0, periodS: s.periodS, directionDeg: 0 };
  const { c0, c, cg } = speeds(s.periodS, depth);
  const local = Math.asin((Math.sin(off * RAD) * c) / c0);
  const k = Math.sqrt(((0.5 * c0) / cg) * (Math.cos(off * RAD) / Math.cos(local)));
  return { heightM: s.heightM * k, periodS: s.periodS, directionDeg: local / RAD };
}

/** Compass direction offshore that arrives at `localDeg` off the beach. */
export function comesFrom(localDeg: number, periodS: number, faces: number, depth: number): number {
  const { c0, c } = speeds(periodS, depth);
  const s = Math.max(-1, Math.min(1, (Math.sin(localDeg * RAD) * c0) / c));
  const off = Math.max(-75, Math.min(75, Math.asin(s) / RAD));
  return (((faces - Math.round(off)) % 360) + 360) % 360;
}

/** Where the wind blows to in the studio (m/s): x + = onto the beach. */
export function windVector(f: Forecast): { x: number; z: number } {
  const v = f.wind.knots * 0.5144;
  const a = offBeach(f.wind.from, f.faces) * RAD;
  return { x: v * Math.cos(a), z: -v * Math.sin(a) };
}

export function windWord(f: Forecast): string {
  if (f.wind.knots < 3) return 'glassy';
  const a = Math.abs(offBeach(f.wind.from, f.faces));
  return a < 35 ? 'onshore' : a < 75 ? 'side-onshore' : a <= 105 ? 'side-shore' : a <= 145 ? 'side-offshore' : 'offshore';
}

/** What each line of the forecast does to this beach, in plain words. */
export function readForecast(f: Forecast, trains: Train[]): string[] {
  const out: string[] = [];
  f.swells.forEach((s, i) => {
    if (s.heightM < 0.05) return;
    const t = trains[i];
    const name = `Swell ${i + 1}`;
    if (t.heightM < 0.05) return out.push(`${name}: from behind this coast, it does not arrive`);
    const off = Math.abs(offBeach(s.from, f.faces));
    const near = Math.abs(t.directionDeg);
    const kind = s.periodS >= 13 ? 'long groundswell' : s.periodS >= 9 ? 'groundswell' : 'short wind swell';
    const bend = off > 8 ? `, bends from ${off.toFixed(0)}° to ${near.toFixed(0)}° off the beach` : ', straight in';
    return out.push(`${name}: ${kind}${bend}, ${t.heightM.toFixed(1)} m outside the break`);
  });
  const w = windWord(f);
  const strong = f.wind.knots >= 15;
  out.push(
    `Wind: ${w}${
      w === 'glassy'
        ? ', smooth faces'
        : w.includes('off')
          ? `, holds the waves up: later, steeper, more hollow${strong ? ', spray off the back' : ''}`
          : w === 'side-shore'
            ? ', ripples across the face'
            : `, bumpy, tips the waves over early${strong ? ', whitecaps' : ''}`
    }`
  );
  out.push(
    Math.abs(f.tide) < 0.25
      ? 'Tide: mid'
      : f.tide > 0
        ? `Tide: high, ${f.tide.toFixed(1)} m more water: breaks further in, fatter`
        : `Tide: low, ${(-f.tide).toFixed(1)} m less water: breaks further out, bars and reef get shallow`
  );
  return out;
}

/** The seabed as the water finds it: moved sand added, heights counted from the present water level. */
export function seabedNow(base: Bathymetry, sand: SandModel | null, tide: number): Bathymetry {
  if (!sand && !tide) return base;
  const st = base.structure;
  return {
    bed: sand ? (x, z) => base.bed(x, z) + sand.change(x, z) - tide : (x, z) => base.bed(x, z) - tide,
    rock: base.rock,
    structure: st && { ...st, deckY: st.deckY - tide },
    beams: base.beams.map((b) => ({ ...b, c: [b.c[0], b.c[1] - tide, b.c[2]] as typeof b.c })),
  };
}

/** Sand all the way and nothing built in it: a beach break that can move. */
export function isSandy(base: Bathymetry): boolean {
  if (base.structure || base.beams.length) return false;
  for (let z = 5; z < 200; z += 10) for (let x = 0; x <= 260; x += 5) if (base.rock(x, z) > 0.2) return false;
  return true;
}

export const FORECASTS: { id: string; label: string; swells: [number, number, number][]; wind: [number, number]; tide: number }[] = [
  // Directions here are degrees off the beach: 0 = straight in, 180 = off the land.
  { id: 'clean', label: 'Clean groundswell, light offshore', swells: [[1.8, 14, 15]], wind: [6, 180], tide: 0 },
  { id: 'winter', label: 'Winter storm: big and windy', swells: [[3.4, 13, 20], [1.6, 7, -15]], wind: [22, 25], tide: 0 },
  { id: 'summer', label: 'Small summer swell', swells: [[0.7, 10, 5]], wind: [6, 180], tide: 0 },
  { id: 'crossed', label: 'Two swells crossing (peaky)', swells: [[1.4, 14, 40], [1.1, 9, -45]], wind: [5, 180], tide: 0 },
  { id: 'angled', label: 'Steep angle: sand on the move', swells: [[1.8, 9, 50]], wind: [10, 90], tide: 0 },
  { id: 'mush', label: 'Onshore wind slop', swells: [[1.2, 7, 10]], wind: [18, 0], tide: 0.8 },
];
