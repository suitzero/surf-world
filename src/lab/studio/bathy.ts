/**
 * Wave Studio bathymetry. Coordinates (studio-local, NOT the Wave Lab
 * convention): x = cross-shore (m, waves travel +x toward the beach),
 * z = alongshore (m), y = up. bed(x, z) is the seabed elevation relative to
 * still water (negative = under water); depth = -bed.
 *
 * Every break is a GFL program in breaks/*.gfl; terrain.ts turns it into the
 * heightfield the wave model, the currents and the renderer read.
 */
import { compileTerrain } from './terrain.ts';
import type { Terrain } from './terrain.ts';
export type { Beam, Structure } from './terrain.ts';
import beach from './breaks/beach.gfl?raw';
import jetty from './breaks/jetty.gfl?raw';
import pier from './breaks/pier.gfl?raw';
import point from './breaks/point.gfl?raw';
import reef from './breaks/reef.gfl?raw';
import sandbar from './breaks/sandbar.gfl?raw';
import shorebreak from './breaks/shorebreak.gfl?raw';
import slab from './breaks/slab.gfl?raw';
import wedge from './breaks/wedge.gfl?raw';

export const LX = 260; // cross-shore extent (m)
export const LZ = 200; // alongshore extent (m)

export type StudioPreset = 'beach' | 'sandbar' | 'reef' | 'point' | 'slab' | 'shorebreak' | 'jetty' | 'wedge' | 'pier';

/** Where the swell controls and the terrain list look up a break; 'custom' = edited program. */
export type StudioTerrain = StudioPreset | 'custom';

/**
 * dir = swell angle (deg, outside the break) that shows the spot best; 0 when omitted.
 * height = forecast height (m) that goes with it, where bending eats much of the swell.
 */
export const PRESETS: { id: StudioPreset; label: string; note: string; dir?: number; height?: number }[] = [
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
    height: 3.2,
  },
  {
    id: 'pier',
    label: 'Pier (on piles)',
    note: 'waves pass between the piles; sand banks build on both sides and break first, the scoured channel under the deck stays deeper and drains as a rip',
  },
];

/** GFL source of each preset. */
export const BREAKS: Record<StudioPreset, string> = { beach, sandbar, reef, point, slab, shorebreak, jetty, wedge, pier };

export type Bathymetry = Terrain;

export function makeBathymetry(preset: StudioPreset): Bathymetry {
  return compileTerrain(BREAKS[preset]);
}
