/**
 * The fixed 16-color palette. A material number is an index into this list,
 * so one hex digit (0-F) names a color.
 * Index 0 doubles as the background color.
 */
export const PALETTE: readonly { name: string; rgb: readonly [number, number, number] }[] = [
  { name: 'black', rgb: [0, 0, 0] },
  { name: 'dark-blue', rgb: [29, 43, 83] },
  { name: 'dark-purple', rgb: [126, 37, 83] },
  { name: 'dark-green', rgb: [0, 135, 81] },
  { name: 'brown', rgb: [171, 82, 54] },
  { name: 'dark-gray', rgb: [95, 87, 79] },
  { name: 'light-gray', rgb: [194, 195, 199] },
  { name: 'white', rgb: [255, 241, 232] },
  { name: 'red', rgb: [255, 0, 77] },
  { name: 'orange', rgb: [255, 163, 0] },
  { name: 'yellow', rgb: [255, 236, 39] },
  { name: 'green', rgb: [0, 228, 54] },
  { name: 'blue', rgb: [41, 173, 255] },
  { name: 'lavender', rgb: [131, 118, 156] },
  { name: 'pink', rgb: [255, 119, 168] },
  { name: 'peach', rgb: [255, 204, 170] },
];

export const COLOR_NAMES: readonly string[] = PALETTE.map((c) => c.name);

/** Material number of geometry that no `material` node covers. */
export const DEFAULT_MATERIAL = COLOR_NAMES.indexOf('white');

/** Index of the palette entry closest to an 8-bit RGB color. */
export function nearestPaletteIndex(r: number, g: number, b: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < PALETTE.length; i++) {
    const [pr, pg, pb] = PALETTE[i].rgb;
    const dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/** Material number for a `:color` value: a palette name, or RGB in 0..1. */
export function colorToPaletteIndex(color: string | readonly number[]): number {
  if (typeof color === 'string') {
    const index = COLOR_NAMES.indexOf(color);
    if (index < 0) throw new Error(`Unknown color '${color}'`);
    return index;
  }
  return nearestPaletteIndex(color[0] * 255, color[1] * 255, color[2] * 255);
}
