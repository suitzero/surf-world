/**
 * Surreal numbers and octree addresses: the number tree behind GFL's
 * frame-relative literals.
 *
 * Every number born on a finite day of Conway's construction is a dyadic
 * rational, written by its sign expansion: a path of `+` and `-` from 0 down
 * the tree. The first run of equal signs walks out by whole units (the tree
 * grows its frame until it holds the value), and every sign after the first
 * change halves the step (the tree bisects). So:
 *
 *   ''    = 0      '+'   = 1      '++'  = 2      '-'   = -1
 *   '+-'  = 1/2    '+-+' = 3/4    '+--' = 1/4    '--+' = -3/2
 *
 * Three properties make this a good fit for code an LLM writes:
 * - Depth is precision. Dropping signs from the end gives the ancestor, a
 *   coarser value that is still a valid number, so a literal can be read at
 *   any precision (anytime evaluation).
 * - The most significant decision comes first, which is the order a language
 *   model writes in.
 * - Conway's simplicity rule picks, from any interval, the one number with
 *   the shortest expansion. Given how far a constant may move before anyone
 *   could see the difference, that is the shortest honest way to write it.
 *
 * An octree address does the same for a point: one octal digit per level,
 * each digit holding the side (one sign) of all three axes, so the three
 * axes are refined in parallel.
 */

export type Vec3 = [number, number, number];

const SIGNS = /^[+-]*$/;
/** A `~` literal: signs, and octal digits that each stand for three signs. */
const PACKED = /^[+0-7-]*$/;
const DIGITS = /^[0-7]*$/;

/** Longest expansion the helpers produce, so float noise cannot loop forever. */
export const MAX_SIGNS = 52;

export function isSigns(text: string): boolean {
  return SIGNS.test(text);
}

export function isPackedSigns(text: string): boolean {
  return PACKED.test(text);
}

/**
 * Expands octal digits into signs: each digit is three signs, high bit first,
 * a set bit meaning +. So '5' is '+-+' and '~+-5' is '~+-+-+'. A digit picks
 * one of the eight cells three levels down, the same step as one octree level
 * or one pick from an eight-picture contact sheet.
 */
export function unpackSigns(text: string): string {
  let signs = '';
  for (const ch of text) {
    if (ch === '+' || ch === '-') signs += ch;
    else {
      const d = Number(ch);
      for (let bit = 2; bit >= 0; bit--) signs += d & (1 << bit) ? '+' : '-';
    }
  }
  return signs;
}

/**
 * Writes signs densely: the opening run and its first change stay as signs
 * (they carry the scale), and the rest goes in octal digits, three signs each.
 */
export function packSigns(signs: string): string {
  let head = 0;
  while (head < signs.length && signs[head] === signs[0]) head++;
  head = Math.min(head + 1, signs.length);
  let out = signs.slice(0, head);
  let i = head;
  for (; i + 3 <= signs.length; i += 3) {
    let d = 0;
    for (let k = 0; k < 3; k++) if (signs[i + k] === '+') d |= 1 << (2 - k);
    out += String(d);
  }
  return out + signs.slice(i);
}

export function isAddress(text: string): boolean {
  return DIGITS.test(text);
}

/** Value of a sign expansion. */
export function surrealValue(signs: string): number {
  let value = 0;
  let step = 1;
  let halving = false;
  for (let i = 0; i < signs.length; i++) {
    if (i > 0 && signs[i] !== signs[i - 1]) halving = true;
    if (halving) step /= 2;
    value += signs[i] === '+' ? step : -step;
  }
  return value;
}

/** Birthday: the day the number is created, which is its number of signs. */
export const birthday = (signs: string) => signs.length;

/**
 * The surreal tree as intervals: the node reached by `signs`, and the open
 * interval of every number in its subtree. Children split that interval.
 */
export function treeNode(signs: string): { value: number; lo: number; hi: number } {
  let lo = -Infinity;
  let hi = Infinity;
  let value = 0;
  for (const s of signs) {
    if (s === '+') {
      lo = value;
      value = hi === Infinity ? value + 1 : (value + hi) / 2;
    } else {
      hi = value;
      value = lo === -Infinity ? value - 1 : (value + lo) / 2;
    }
  }
  return { value, lo, hi };
}

/**
 * Sign expansion of `x`, exact when `x` is dyadic and found within `maxSigns`
 * signs, otherwise the nearest ancestor of `x` at that depth.
 */
export function signExpansion(x: number, maxSigns = MAX_SIGNS): string {
  let signs = '';
  let lo = -Infinity;
  let hi = Infinity;
  let value = 0;
  while (value !== x && signs.length < maxSigns) {
    if (x > value) {
      signs += '+';
      lo = value;
      value = hi === Infinity ? value + 1 : (value + hi) / 2;
    } else {
      signs += '-';
      hi = value;
      value = lo === -Infinity ? value - 1 : (value + lo) / 2;
    }
  }
  return signs;
}

/**
 * Conway's simplicity rule: the sign expansion of the simplest number strictly
 * between `lo` and `hi`, which is the first one met walking down from 0.
 */
export function simplestBetween(lo: number, hi: number): string {
  if (!(lo < hi)) throw new RangeError(`Empty interval (${lo}, ${hi})`);
  let signs = '';
  let a = -Infinity;
  let b = Infinity;
  let value = 0;
  while (!(lo < value && value < hi)) {
    if (signs.length >= MAX_SIGNS * 4) throw new RangeError(`Interval (${lo}, ${hi}) is too narrow`);
    if (value <= lo) {
      signs += '+';
      a = value;
      value = b === Infinity ? value + 1 : (value + b) / 2;
    } else {
      signs += '-';
      b = value;
      value = a === -Infinity ? value - 1 : (value + a) / 2;
    }
  }
  return signs;
}

/** Simplest number within `tolerance` of `x` (an open interval, so `tolerance` must be > 0). */
export function simplestNear(x: number, tolerance: number): string {
  return simplestBetween(x - tolerance, x + tolerance);
}

/**
 * The first `depth` signs: the ancestor at that level. A literal keeps at
 * least its first sign, so a positive length never collapses to 0.
 */
export function truncateSigns(signs: string, depth: number): string {
  return signs.slice(0, Math.max(depth, Math.min(1, signs.length)));
}

/** The eight grandchildren-of-grandchildren three levels below a node: what one contact sheet offers. */
export function subtree(signs: string, levels = 3): string[] {
  let nodes = [signs];
  for (let i = 0; i < levels; i++) nodes = nodes.flatMap((n) => [`${n}-`, `${n}+`]);
  return nodes;
}

// ---------------------------------------------------------------------------
// Octree addresses

/** A cubic frame: literals inside it are measured from `center` in units of `half`. */
export interface Frame {
  center: Vec3;
  /** Half the edge of the cube, like box :size. */
  half: number;
}

export const ROOT_FRAME: Frame = { center: [0, 0, 0], half: 1 };

/** Signs of one octree digit: bit 0 is x, bit 1 is y, bit 2 is z; a set bit means +. */
export function octantSigns(digit: number): Vec3 {
  return [digit & 1 ? 1 : -1, digit & 2 ? 1 : -1, digit & 4 ? 1 : -1];
}

/** Center of the cell an address names, in frame units (each axis in (-1, 1)). */
export function addressOffset(digits: string): Vec3 {
  const p: Vec3 = [0, 0, 0];
  let step = 0.5;
  for (const ch of digits) {
    const s = octantSigns(Number(ch));
    for (let a = 0; a < 3; a++) p[a] += s[a] * step;
    step /= 2;
  }
  return p;
}

/** World position of the center of an addressed cell. */
export function addressPoint(digits: string, frame: Frame = ROOT_FRAME): Vec3 {
  const o = addressOffset(digits);
  return [0, 1, 2].map((a) => frame.center[a] + frame.half * o[a]) as Vec3;
}

/** The sub-frame an address names: the cell itself, half the size per digit. */
export function addressFrame(digits: string, frame: Frame = ROOT_FRAME): Frame {
  return { center: addressPoint(digits, frame), half: frame.half / 2 ** digits.length };
}

/**
 * Shortest address whose cell center is within `tolerance` (world units, per
 * axis) of `point`, walking down the cells that contain it. Returns null for
 * a point outside the frame.
 */
export function addressNear(point: Vec3, tolerance: number, frame: Frame = ROOT_FRAME, maxDigits = 24): string | null {
  const local = [0, 1, 2].map((a) => (point[a] - frame.center[a]) / frame.half);
  if (local.some((v) => Math.abs(v) > 1)) return null;
  let digits = '';
  const c: Vec3 = [0, 0, 0];
  let step = 0.5;
  while (digits.length < maxDigits && [0, 1, 2].some((a) => Math.abs(local[a] - c[a]) * frame.half > tolerance)) {
    let digit = 0;
    for (let a = 0; a < 3; a++) {
      const plus = local[a] >= c[a];
      if (plus) digit |= 1 << a;
      c[a] += plus ? step : -step;
    }
    digits += String(digit);
    step /= 2;
  }
  return digits;
}

/** Per-axis sign paths of an address: the three bisection paths it interleaves (Morton order). */
export function addressAxes(digits: string): [string, string, string] {
  const axes: [string, string, string] = ['', '', ''];
  for (const ch of digits) {
    const s = octantSigns(Number(ch));
    for (let a = 0; a < 3; a++) axes[a] += s[a] > 0 ? '+' : '-';
  }
  return axes;
}
