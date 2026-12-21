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

export type StudioPreset = 'beach' | 'sandbar' | 'reef' | 'point' | 'slab' | 'shorebreak';

export const PRESETS: { id: StudioPreset; label: string; note: string }[] = [
  { id: 'beach', label: 'Beach break (gentle)', note: '1:45 sand slope — waves crumble early (spilling), long whitewater ride' },
  { id: 'sandbar', label: 'Sandbar + rip channel', note: 'bar breaks first, A-frame peaks either side of the rip, reform on the inside' },
  { id: 'reef', label: 'Reef peak (A-frame)', note: 'steep reef wedge — hollow plunging peak peeling left and right' },
  { id: 'point', label: 'Point break', note: 'reef edge angled to the swell — long, even right-hand peel' },
  { id: 'slab', label: 'Slab', note: 'deep water hits a shallow ledge — thick, heaving, ultra-hollow barrel' },
  { id: 'shorebreak', label: 'Shorebreak / closeout', note: 'steep uniform beach — the whole wave dumps at once (no peel)' },
];

export interface Bathymetry {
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
  }
  return { preset, depth0: preset === 'slab' ? D * 1.3 : D, bed, rock };
}
