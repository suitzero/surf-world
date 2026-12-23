/**
 * Turns a GFL program into a seabed.
 *
 * The program describes a solid; the seabed is the top of that solid. It is
 * written in metres (x toward the beach, y up from still water, z along the
 * shore) and wrapped in the scene transform below, so the very same text also
 * draws in the GFL playground, whose view ends 100 units away.
 *
 *   (scale :factor 0.1 (translate :offset [-150 0 -100] seabed))
 *
 * Colors say what things are made of: dark-gray / light-gray = rock,
 * brown = timber (a pier: drawn, but waves pass and it is not seabed),
 * anything else = sand.
 *
 * A rock mass that stands out of the water and runs in to the beach is picked
 * up as a jetty: waves end on it, and its own side slope decides how much of
 * them bounces off.
 */
import { evalExpr, isExpr } from '../../gfl/expr.ts';
import { interpret, normalize, rotateAxis } from '../../gfl/interpreter.ts';
import type { Field, Vec3 } from '../../gfl/interpreter.ts';
import { COLOR_NAMES, colorToPaletteIndex } from '../../gfl/palette.ts';
import { parseGFL } from '../../gfl/parser.ts';
import { getParam } from '../../gfl/schema.ts';
import type { ASTNode } from '../../gfl/types.ts';

export const SCENE_SCALE = 0.1;
export const SCENE_ORIGIN: Vec3 = [150, 0, 100];

/** Grid the seabed is baked on: z matches the wave model's slices. */
const DX = 1;
const X1 = 300;
const NX = X1 / DX + 1;
const DZ = 1.5625;
const NZ = 130; // z = (k - 0.5) * DZ, one slice past each end
const Y_TOP = 25;
const Y_BOTTOM = -60;

const ROCK = new Set(['dark-gray', 'light-gray'].map((c) => COLOR_NAMES.indexOf(c)));
const TIMBER = COLOR_NAMES.indexOf('brown');

/** A timber beam, in metres: centre, half-size, and its rotated axes. */
export interface Beam {
  c: Vec3;
  h: Vec3;
  axes: [Vec3, Vec3, Vec3];
}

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
  /** Pier only: deck height and half-width (m). */
  deckY: number;
  halfWidth: number;
}

export interface Terrain {
  bed(x: number, z: number): number;
  /** 0 = sand, 1 = rock. */
  rock(x: number, z: number): number;
  structure?: Structure;
  beams: Beam[];
}

const cache = new Map<string, Terrain>();

/** Compiles a program. Throws ParseError (with line and column) or Error with a readable message. */
export function compileTerrain(source: string): Terrain {
  const hit = cache.get(source);
  if (hit) return hit;
  const ast = parseGFL(source);
  const beams: Beam[] = [];
  collectTimber(ast, IDENTITY, false, beams);
  const solid = withoutTimber(ast);
  const field = solid && interpret(solid).field;
  if (!field) throw new Error('The program has no seabed: only timber or nothing at all');
  const t = { ...bake(field), beams } as Terrain & { H: Float32Array; R: Float32Array };
  t.structure = findJetty(t.H, t.R) ?? findPier(beams, t.bed);
  if (cache.size > 24) cache.clear();
  cache.set(source, t);
  return t;
}

// ---------------------------------------------------------------- seabed

function bake(field: Field): { bed: Terrain['bed']; rock: Terrain['rock']; H: Float32Array; R: Float32Array } {
  const H = new Float32Array(NX * NZ);
  const R = new Float32Array(NX * NZ);
  const p: Vec3 = [0, 0, 0];
  for (let k = 0; k < NZ; k++)
    for (let i = 0; i < NX; i++) {
      // March straight down; a distance field never overshoots the surface.
      p[0] = (i * DX - SCENE_ORIGIN[0]) * SCENE_SCALE;
      p[2] = ((k - 0.5) * DZ - SCENE_ORIGIN[2]) * SCENE_SCALE;
      let y = Y_TOP;
      for (let n = 0; n < 200; n++) {
        p[1] = (y - SCENE_ORIGIN[1]) * SCENE_SCALE;
        const d = field.dist(p) / SCENE_SCALE;
        if (d < 0.005) break;
        y -= Math.max(d, 0.01);
        if (y < Y_BOTTOM) break;
      }
      if (!(y > Y_BOTTOM)) {
        const [x, z] = [i * DX, Math.round((k - 0.5) * DZ)];
        throw new Error(`No ground under x = ${x}, z = ${z}: the seabed must cover x 0..${X1} and z 0..200 (add a plane)`);
      }
      H[k * NX + i] = y;
      R[k * NX + i] = ROCK.has(field.material(p)) ? 1 : 0;
    }
  const sample = (a: Float32Array) => (x: number, z: number) => {
    const fx = Math.min(NX - 1.001, Math.max(0, x / DX));
    const fz = Math.min(NZ - 1.001, Math.max(0, z / DZ + 0.5));
    const i = Math.floor(fx);
    const k = Math.floor(fz);
    const [u, v] = [fx - i, fz - k];
    const o = k * NX + i;
    return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + NX] * (1 - u) + a[o + NX + 1] * u) * v;
  };
  return { bed: sample(H), rock: sample(R), H, R };
}

/** The jetty: rock that breaks the surface over 20 m or more and meets the dry beach. */
function findJetty(H: Float32Array, R: Float32Array): Structure | undefined {
  // Shoreline of the sand alone, from the rows without rock out of the water.
  const dry = (k: number, i: number) => H[k * NX + i] > 0.3;
  const rockDry = (k: number, i: number) => dry(k, i) && R[k * NX + i] > 0.5;
  let shore = 0;
  let rows = 0;
  for (let k = 0; k < NZ; k++) {
    let first = NX - 1;
    for (let i = 0; i < NX; i++) if (dry(k, i)) { first = i; break; }
    if (R[k * NX + first] > 0.5) continue;
    shore += first * DX;
    rows++;
  }
  if (!rows) return undefined;
  shore /= rows;
  // The longest seaward run of dry rock, row by row.
  let tip = Infinity;
  let kTip = -1;
  for (let k = 0; k < NZ; k++) {
    let i = 0;
    while (i < NX && !rockDry(k, i)) i++;
    let end = i;
    while (end < NX && dry(k, end)) end++;
    if (i < NX && (end - i) * DX >= 20 && end * DX >= shore - 15 && i * DX < tip) {
      tip = i * DX;
      kTip = k;
    }
  }
  if (kTip < 0 || shore - tip < 20) return undefined;
  // Its cross-section just inside the tip, where it is widest (deepest toe).
  const im = Math.round((tip + 0.1 * (shore - tip)) / DX);
  let a = kTip;
  let b = kTip;
  while (a > 0 && R[(a - 1) * NX + im] > 0.5) a--;
  while (b < NZ - 1 && R[(b + 1) * NX + im] > 0.5) b++;
  const z = (((a + b) / 2) - 0.5) * DZ;
  // Side slope where the flank passes still water.
  let tan = 0;
  for (let k = Math.max(1, a - 1); k <= Math.min(NZ - 1, b + 1); k++) {
    const [p, q] = [H[(k - 1) * NX + im], H[k * NX + im]];
    if (p > 0 !== q > 0) tan = Math.max(tan, Math.abs(p - q) / DZ);
  }
  const wall = tan > 1.5;
  return {
    kind: 'jetty',
    tipX: tip,
    endX: shore,
    z,
    footprint: ((b - a) / 2 + 0.6) * DZ,
    reflect: wall ? { a: 1, b: 5.5, tan: 5 } : { a: 0.6, b: 6.6, tan: Math.max(0.05, tan) },
    piles: [],
    deckY: 0,
    halfWidth: 0,
  };
}

// ---------------------------------------------------------------- timber

interface Pose {
  o: Vec3;
  axes: [Vec3, Vec3, Vec3];
  s: number;
}

const IDENTITY: Pose = {
  o: [SCENE_ORIGIN[0], SCENE_ORIGIN[1], SCENE_ORIGIN[2]],
  axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  s: 1 / SCENE_SCALE,
};

function constant(node: ASTNode, name: string): any {
  const v = getParam(node, name);
  if (Array.isArray(v)) return v.map((e) => evalExpr(e, 0));
  return isExpr(v) ? evalExpr(v, 0) : v;
}

const isTimber = (node: ASTNode): boolean =>
  node.type === 'material' && colorToPaletteIndex(getParam(node, 'color')) === TIMBER;

/** The program without its timber, or null when nothing is left. */
function withoutTimber(node: ASTNode): ASTNode | null {
  if (isTimber(node)) return null;
  if (!node.children.length) return node;
  const children = node.children.map(withoutTimber).filter((c) => c !== null);
  if (!children.some((c) => c.type !== 'camera' && c.type !== 'light')) return null;
  return { ...node, children };
}

function move(pose: Pose, v: Vec3): Pose {
  const o: Vec3 = [0, 1, 2].map((a) => pose.o[a] + pose.s * (pose.axes[0][a] * v[0] + pose.axes[1][a] * v[1] + pose.axes[2][a] * v[2])) as Vec3;
  return { ...pose, o };
}

function collectTimber(node: ASTNode, pose: Pose, timber: boolean, out: Beam[]): void {
  const inside = timber || isTimber(node);
  const each = (p: Pose) => node.children.forEach((c) => collectTimber(c, p, inside, out));
  switch (node.type) {
    case 'translate':
      return each(move(pose, constant(node, 'offset')));
    case 'scale':
      return each({ ...pose, s: pose.s * constant(node, 'factor') });
    case 'rotate': {
      const k = normalize(constant(node, 'axis'));
      const angle: number = constant(node, 'angle');
      const turned = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((e) => {
        const r = rotateAxis(e, k, angle);
        return [0, 1, 2].map((a) => pose.axes[0][a] * r[0] + pose.axes[1][a] * r[1] + pose.axes[2][a] * r[2]) as Vec3;
      });
      return each({ ...pose, axes: turned as Pose['axes'] });
    }
    case 'repeat': {
      const ax = normalize(constant(node, 'axis'));
      const spacing: number = constant(node, 'spacing');
      const n: number = constant(node, 'count');
      if (!containsTimber(node, inside)) return;
      if (n * node.children.length > 2000) throw new Error('Too many timber parts');
      for (let i = 0; i < n; i++) each(move(pose, ax.map((v) => v * spacing * i) as Vec3));
      return;
    }
    case 'box':
      if (inside) {
        if (out.length >= 1500) throw new Error('Too many timber parts (at most 1500 boxes)');
        out.push({ c: pose.o, h: (constant(node, 'size') as Vec3).map((v) => v * pose.s) as Vec3, axes: pose.axes });
      }
      return;
    case 'scene':
    case 'union':
    case 'material':
    case 'refine':
      return each(pose);
    default:
      if (inside) throw new Error(`Timber (brown) can only be boxes that are moved, turned, scaled or repeated, not '${node.type}'`);
      if (containsTimber(node, false)) throw new Error(`Put timber (brown) outside '${node.type}'`);
  }
}

function containsTimber(node: ASTNode, inside: boolean): boolean {
  return inside || isTimber(node) || node.children.some((c) => containsTimber(c, false));
}

/** The pier: slim beams that stand on the seabed and reach out of the water. */
function findPier(beams: Beam[], bed: Terrain['bed']): Structure | undefined {
  const piles: { x: number; z: number }[] = [];
  for (const { c, h, axes } of beams) {
    const half = Math.abs(axes[0][1]) * h[0] + Math.abs(axes[1][1]) * h[1] + Math.abs(axes[2][1]) * h[2];
    const wide = Math.max(Math.abs(axes[0][0]) * h[0] + Math.abs(axes[2][0]) * h[2], Math.abs(axes[0][2]) * h[0] + Math.abs(axes[2][2]) * h[2]);
    if (wide > 1.5 || c[1] + half < 0.5 || c[1] - half > bed(c[0], c[2]) + 1) continue;
    if (c[2] >= 0 && c[2] < 200) piles.push({ x: c[0], z: c[2] });
  }
  if (piles.length < 4) return undefined;
  const xs = piles.map((p) => p.x);
  const zs = piles.map((p) => p.z);
  const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
  const deck = beams.reduce((a, b) => (b.h[0] * b.h[2] > a.h[0] * a.h[2] ? b : a));
  return {
    kind: 'pier',
    tipX: Math.min(...xs),
    endX: Math.max(...xs),
    z: (z0 + z1) / 2,
    footprint: 0,
    piles,
    deckY: deck.c[1],
    halfWidth: Math.max(deck.h[2], (z1 - z0) / 2),
  };
}
