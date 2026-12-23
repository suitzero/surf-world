/**
 * Axis-aligned bounding boxes of geometry, worked out from the parameters
 * instead of by sampling the field. Relations like `on` and `fill` need them:
 * "on top of the table" is the table's highest y, "a third of the picture"
 * is the object's height seen from the camera.
 *
 * Only shapes whose extent follows directly from constant parameters have
 * bounds here. A rotation, a repetition or a parameter that depends on `time`
 * gives `null`, and the caller reports that the relation cannot be solved.
 */
import type { ASTNode } from './types.ts';
import { getParam } from './schema.ts';
import type { Vec3 } from './surreal.ts';

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

const isConstant = (v: unknown): v is number => typeof v === 'number';
const constantVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(isConstant);

function unionOf(boxes: Bounds[]): Bounds {
  return {
    min: [0, 1, 2].map((a) => Math.min(...boxes.map((b) => b.min[a]))) as Vec3,
    max: [0, 1, 2].map((a) => Math.max(...boxes.map((b) => b.max[a]))) as Vec3,
  };
}

function intersectionOf(boxes: Bounds[]): Bounds {
  return {
    min: [0, 1, 2].map((a) => Math.max(...boxes.map((b) => b.min[a]))) as Vec3,
    max: [0, 1, 2].map((a) => Math.min(...boxes.map((b) => b.max[a]))) as Vec3,
  };
}

/** Bounds of a geometry node, or null when they cannot be read off its parameters. */
export function bounds(node: ASTNode): Bounds | null {
  const children = (): Bounds[] | null => {
    const all = node.children.map(bounds);
    return all.every((b) => b !== null) ? (all as Bounds[]) : null;
  };
  switch (node.type) {
    case 'sphere': {
      const c = getParam(node, 'center');
      const r = getParam(node, 'radius');
      if (!constantVec(c) || !isConstant(r)) return null;
      return { min: c.map((x) => x - r) as Vec3, max: c.map((x) => x + r) as Vec3 };
    }
    case 'box': {
      const s = getParam(node, 'size');
      if (!constantVec(s)) return null;
      return { min: s.map((x) => -x) as Vec3, max: [...s] as Vec3 };
    }
    case 'plane': {
      // Only a horizontal floor has a top; everything else is unbounded in a way relations cannot use.
      const n = getParam(node, 'normal');
      const offset = getParam(node, 'offset');
      if (!constantVec(n) || !isConstant(offset) || n[0] !== 0 || n[2] !== 0 || !(n[1] > 0)) return null;
      const top = -offset / n[1];
      return { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, top, Infinity] };
    }
    case 'translate': {
      const o = getParam(node, 'offset');
      const b = bounds(node.children[0]);
      if (!constantVec(o) || !b) return null;
      return { min: b.min.map((x, a) => x + o[a]) as Vec3, max: b.max.map((x, a) => x + o[a]) as Vec3 };
    }
    case 'scale': {
      const f = getParam(node, 'factor');
      const b = bounds(node.children[0]);
      if (!isConstant(f) || !b) return null;
      return { min: b.min.map((x) => x * f) as Vec3, max: b.max.map((x) => x * f) as Vec3 };
    }
    case 'material':
      return bounds(node.children[0]);
    case 'refine': {
      // The detailed child is what is drawn when the budget allows it.
      return bounds(node.children[0]);
    }
    case 'union':
    case 'smooth-union': {
      const all = children();
      return all && unionOf(all);
    }
    case 'intersect': {
      const all = children();
      return all && intersectionOf(all);
    }
    case 'subtract':
      return bounds(node.children[0]);
    default:
      return null;
  }
}

export const boundsCenter = (b: Bounds): Vec3 => b.min.map((x, a) => (x + b.max[a]) / 2) as Vec3;
export const boundsSize = (b: Bounds): Vec3 => b.min.map((x, a) => b.max[a] - x) as Vec3;
