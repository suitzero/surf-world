/**
 * Wave Studio bathymetry. Coordinates (studio-local, NOT the Wave Lab
 * convention): x = cross-shore (m, waves travel +x toward the beach),
 * z = alongshore (m), y = up. bed(x, z) is the seabed elevation relative to
 * still water (negative = under water); depth = -bed.
 *
 * Each preset is an analytic, smooth function so slopes (and therefore the
 * Iribarren number that picks the breaker type) are well defined.
 */

export const LX = 260; // cross-shore extent (m)
export const LZ = 200; // alongshore extent (m)

export type StudioPreset = 'beach' | 'sandbar' | 'reef' | 'point' | 'slab' | 'shorebreak' | 'jetty' | 'wedge' | 'pier';

/** dir = swell direction (deg) that shows the spot best; 0 when omitted. */
export const PRESETS: { id: StudioPreset; label: string; note: string; dir?: number }[] = [
  { id: 'beach', label: 'Beach break (gentle)', note: '1:45 sand slope — waves crumble early (spilling), long whitewater ride' },
  { id: 'sandbar', label: 'Sandbar + rip channel', note: 'bar breaks first, A-frame peaks either side of the rip, reform on the inside' },
  { id: 'reef', label: 'Reef peak (A-frame)', note: 'steep reef wedge — hollow plunging peak peeling left and right' },
  { id: 'point', label: 'Point break', note: 'reef edge angled to the swell — long, even right-hand peel' },
  { id: 'slab', label: 'Slab', note: 'deep water hits a shallow ledge — thick, heaving, ultra-hollow barrel' },
  { id: 'shorebreak', label: 'Shorebreak / closeout', note: 'steep uniform beach — the whole wave dumps at once (no peel)' },
  {
    id: 'jetty',
    label: 'Jetty (rock groyne)',
    note: 'angled swell breaks on the bank beside the rocks and partly bounces off them; the other side is sheltered; a rip runs out along the wall',
    dir: 14,
  },
  {
    id: 'wedge',
    label: 'Wedge (reflecting wall)',
    note: 'angled swell bounces off a smooth wall; where the bounced wave crosses the incoming one they add up into a peak that jacks up beside the wall and dumps on a steep beach',
    dir: 30,
  },
  {
    id: 'pier',
    label: 'Pier (on piles)',
    note: 'waves pass between the piles; sand banks build on both sides and break first, the scoured channel under the deck stays deeper and drains as a rip',
  },
];

/** Something built in the water. Runs cross-shore along z from the tip to the beach. */
export interface Structure {
  kind: 'jetty' | 'pier';
  /** Seaward end and landward end (m, cross-shore). */
  tipX: number;
  endX: number;
  z: number;
  /** Alongshore half-width (m) where the bed belongs to the structure (0 = open piles). */
  footprint: number;
  /**
   * How much wave height bounces off: K = a xi^2 / (xi^2 + b), Seelig (1983),
   * with xi the Iribarren number of the structure's own slope.
   */
  reflect?: { a: number; b: number; tan: number };
  /** Pile positions (pier only). */
  piles: { x: number; z: number }[];
}

export const PIER_DECK_Y = 6;
export const PIER_HALF_WIDTH = 4;

export interface Bathymetry {
  /** Pier / jetty standing on this bed, if any. */
  structure?: Structure;
  preset: StudioPreset;
  /** Offshore depth (m) at x = 0. */
  depth0: number;
  bed(x: number, z: number): number;
  /** 0 = sand, 1 = reef rock (shading only). */
  rock(x: number, z: number): number;
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Shore run-up: blends any bed into a dry beach that rises past still water. */
function withShore(bed: number, x: number, shoreX: number): number {
  // Beach face 1:12 from shoreX - 8 onward, dry sand beyond.
  const beach = -(shoreX - x) / 12;
  const w = smooth(shoreX - 30, shoreX - 6, x);
  return Math.max(bed, bed * (1 - w) + beach * w, beach);
}

export function makeBathymetry(preset: StudioPreset, depth0 = 10): Bathymetry {
  const D = depth0;
  const shoreX = 236;
  let bed: (x: number, z: number) => number;
  let rock: (x: number, z: number) => number = () => 0;
  let structure: Structure | undefined;
  switch (preset) {
    case 'beach': {
      bed = (x, z) => {
        // Plain slope with gentle sand banks so peaks wander a little.
        const bump = 0.35 * Math.sin((z / LZ) * Math.PI * 3 + 0.7) * smooth(80, 160, x) * (1 - smooth(200, 230, x));
        return withShore(-D + (D - 0.2) * Math.min(1, x / shoreX) + bump, x, shoreX);
      };
      break;
    }
    case 'shorebreak': {
      // Deep almost to the shore, then a steep 1:8 face.
      bed = (x) => {
        const flat = -D + (D * 0.55) * Math.min(1, x / 200);
        const face = -(shoreX - x) / 8;
        return Math.max(flat, face);
      };
      break;
    }
    case 'sandbar': {
      // Two bar 'horns' (shallow peaks at z = 50 and 150) cut by a rip
      // channel at z = 100. The bar sits further offshore at the peaks and
      // deepens away from them -> each peak breaks first and peels both ways.
      bed = (x, z) => {
        let b = -D + (D - 0.2) * Math.min(1, x / shoreX);
        const peakDist = Math.min(Math.abs(z - 50), Math.abs(z - 150));
        const rip = Math.exp(-(((z - 100) / 14) ** 2));
        const xb = 138 + 0.55 * peakDist;
        const crest = -1.5 - 0.045 * peakDist - 2.2 * rip; // bar-top elevation
        const local = -D + (D - 0.2) * Math.min(1, xb / shoreX);
        const barH = Math.max(0, crest - local);
        b += barH * Math.exp(-(((x - xb) / 12) ** 2));
        b -= 0.7 * Math.exp(-(((x - xb - 30) / 12) ** 2)) * (1 - rip);
        return withShore(b, x, shoreX);
      };
      break;
    }
    case 'reef': {
      // Wedge-shaped reef: shallowest at the tip (z = 100), edge sweeping
      // back to both sides -> peel left and right from one peak.
      bed = (x, z) => {
        const dz = Math.abs(z - 100);
        const edge = Math.min(205, 118 + 1.0 * dz);
        const s = smooth(edge - 10, edge + 6, x);
        const plat = -1.2 - 0.006 * dz;
        let b = -D + (D + plat) * s;
        b += 0.25 * Math.sin(x * 0.21 + z * 0.13) * s; // rock texture in the bed
        return withShore(b, x, shoreX);
      };
      rock = (x, z) => {
        const dz = Math.abs(z - 100);
        const edge = Math.min(205, 118 + 1.0 * dz);
        return smooth(edge - 14, edge - 2, x) * (1 - smooth(shoreX - 40, shoreX - 20, x));
      };
      break;
    }
    case 'point': {
      // Reef edge at ~32 deg to the swell: waves catch the outer end first
      // (small z) and peel steadily toward large z.
      bed = (x, z) => {
        const edge = 70 + 0.75 * z;
        const s = smooth(edge - 9, edge + 7, x);
        let b = -D + (D - 1.4) * s;
        b += 0.2 * Math.sin(x * 0.17 - z * 0.11) * s;
        return withShore(b, x, shoreX);
      };
      rock = (x, z) => {
        const edge = 70 + 0.75 * z;
        return smooth(edge - 12, edge, x) * (1 - smooth(shoreX - 40, shoreX - 20, x));
      };
      break;
    }
    case 'slab': {
      // Deep water right up to an abrupt ledge (1.5:1), 0.8 m over the top.
      bed = (x, z) => {
        const dz = z - 100;
        const edge = 140 + 0.006 * dz * dz;
        const s = smooth(edge - 5, edge + 1.5, x);
        const b = -D * 1.3 + (D * 1.3 - 0.8) * s;
        return withShore(b, x, shoreX);
      };
      rock = (x, z) => {
        const dz = z - 100;
        const edge = 140 + 0.006 * dz * dz;
        return smooth(edge - 8, edge, x) * (1 - smooth(shoreX - 40, shoreX - 20, x));
      };
      break;
    }
    case 'jetty': {
      // Rubble mound straight out from the beach. Sand carried by the
      // longshore drift (toward -z) piles up on the exposed +z side: the
      // shoreline steps out there and a bank grows beside the rocks; the
      // sheltered side is starved. A trough is scoured along the wall.
      const zJ = 70;
      const tipX = 150;
      const crestY = 2.5;
      const crestHalf = 3;
      const slope = 1.5; // horizontal : vertical
      // Distance outside the flat crest (rounded head at the tip, runs out on the beach).
      const out = (x: number, z: number) => Math.max(0, Math.hypot(Math.max(0, tipX - x, 0.6 * (x - shoreX)), z - zJ) - crestHalf);
      const sand = (x: number, z: number) => {
        const e = z - zJ;
        const exposed = smooth(-5, 5, e);
        const shore = shoreX + 6 * (1 - exposed) - 26 * exposed * Math.exp(-Math.max(0, e) / 70);
        let b = -D + (D - 0.2) * Math.min(1, x / shore);
        const far = Math.max(0, e - 34);
        const xb = 140 + 0.55 * far;
        b += 2.0 * smooth(16, 34, e) * Math.exp(-far / 75) * Math.exp(-(((x - xb) / 13) ** 2));
        b -= 1.3 * Math.exp(-(((e - 14) / 8) ** 2)) * smooth(120, 145, x) * (1 - smooth(195, 210, x));
        return withShore(b, x, shore);
      };
      bed = (x, z) => Math.max(sand(x, z), crestY - out(x, z) / slope);
      rock = (x, z) => (crestY - out(x, z) / slope > sand(x, z) ? 1 : 0);
      structure = { kind: 'jetty', tipX, endX: shoreX, z: zJ, footprint: 13, reflect: { a: 0.6, b: 6.6, tan: 1 / slope }, piles: [] };
      break;
    }
    case 'wedge': {
      // Near-vertical wall, deep water beside it, then a steep beach.
      const zJ = 40;
      const tipX = 125;
      const out = (x: number, z: number) => Math.max(0, Math.hypot(Math.max(0, tipX - x, 0.6 * (x - shoreX)), z - zJ) - 3);
      const sand = (x: number) => Math.max(-D + (D - 3.6) * Math.min(1, x / 195), -(shoreX - x) / 11);
      bed = (x, z) => Math.max(sand(x), 3 - out(x, z) * 5);
      rock = (x, z) => (3 - out(x, z) * 5 > sand(x) ? 1 : 0);
      structure = { kind: 'jetty', tipX, endX: shoreX, z: zJ, footprint: 5, reflect: { a: 1, b: 5.5, tan: 5 }, piles: [] };
      break;
    }
    case 'pier': {
      const zP = 100;
      const tipX = 124;
      const endX = 252;
      bed = (x, z) => {
        let b = -D + (D - 0.2) * Math.min(1, x / shoreX);
        // Banks either side, deepening away from the pier.
        const away = Math.abs(Math.abs(z - zP) - 26);
        const under = Math.exp(-(((z - zP) / 9) ** 2));
        const xb = 150 + 0.5 * away;
        b += (1.7 * Math.exp(-away / 38) * (1 - under) - 0.5 * under) * Math.exp(-(((x - xb) / 13) ** 2));
        // Scour under the deck.
        b -= 0.8 * under * smooth(115, 140, x) * (1 - smooth(205, 225, x));
        return withShore(b, x, shoreX);
      };
      const piles: { x: number; z: number }[] = [];
      for (let x = tipX + 2; x <= endX; x += 8) for (const s of [-1, 1]) piles.push({ x, z: zP + s * (PIER_HALF_WIDTH - 1) });
      structure = { kind: 'pier', tipX, endX, z: zP, footprint: 0, piles };
      break;
    }
  }
  return { preset, depth0: preset === 'slab' ? D * 1.3 : D, bed, rock, structure };
}
