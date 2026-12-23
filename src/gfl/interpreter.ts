/**
 * Reference interpreter: evaluates a program's distance field directly on the CPU.
 * This file defines what a GFL program means; the GLSL compiler is tested against it.
 */
import type { ASTNode } from './types.ts';
import { resolveParam, validateAST } from './schema.ts';
import { evalExpr, isExpr } from './expr.ts';
import { activeNode, splitScene } from './budget.ts';
import { DEFAULT_MATERIAL, colorToPaletteIndex } from './palette.ts';

export type Vec3 = [number, number, number];

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: Vec3): Vec3 => {
  const len = Math.sqrt(dot(a, a));
  return [a[0] / len, a[1] / len, a[2] / len];
};
/** a + b * s */
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

/** Right-handed rotation about a unit axis. */
export function rotateAxis(p: Vec3, k: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  return addScaled(addScaled([p[0] * c, p[1] * c, p[2] * c], cross(k, p), Math.sin(angle)), k, dot(k, p) * (1 - c));
}

export interface Field {
  /** Signed distance from p to the surface. */
  dist(p: Vec3): number;
  /** Material number (palette index) of the surface nearest to p. */
  material(p: Vec3): number;
  /**
   * Where the surface point p of this field sits in `other`, which must be the
   * same program built for another time.
   */
  moveTo(p: Vec3, other: Field): Vec3;
}

export interface CompiledScene {
  /** Null when the program has no geometry. */
  field: Field | null;
  camera: { position: Vec3; fov: number };
}

export interface EvalOptions {
  budget?: number;
  /** Value of `time`, in seconds. */
  time?: number;
}

/**
 * A primitive. `toUnit` maps a surface point to coordinates that stay put while
 * the parameters animate, and `fromUnit` maps them back.
 */
interface Primitive extends Field {
  fromUnit(u: Vec3): Vec3;
}

function primitive(
  material: number, dist: (p: Vec3) => number, toUnit: (p: Vec3) => Vec3, fromUnit: (u: Vec3) => Vec3,
): Primitive {
  return {
    dist,
    material: () => material,
    fromUnit,
    moveTo: (p, other) => (other as Primitive).fromUnit(toUnit(p)),
  };
}

/** A field that evaluates its child at a moved point. */
interface Transformed extends Field {
  child: Field;
  toWorld(q: Vec3, copy: number): Vec3;
}

/**
 * `toWorld` undoes `toLocal`. Repetitions fold many places onto one, so `copyAt`
 * tells which copy a point belongs to.
 */
function transformed(
  child: Field, toLocal: (p: Vec3) => Vec3, toWorld: (q: Vec3, copy: number) => Vec3,
  { distScale = 1, copyAt = () => 0 }: { distScale?: number; copyAt?: (p: Vec3) => number } = {},
): Transformed {
  return {
    dist: (p) => child.dist(toLocal(p)) * distScale,
    material: (p) => child.material(toLocal(p)),
    child,
    toWorld,
    moveTo: (p, other) => {
      const o = other as Transformed;
      return o.toWorld(child.moveTo(toLocal(p), o.child), copyAt(p));
    },
  };
}

function evalParam(node: ASTNode, name: string, time: number): any {
  const value = resolveParam(node, name);
  if (Array.isArray(value)) return value.map((v) => evalExpr(v, time));
  return isExpr(value) ? evalExpr(value, time) : value;
}

function build(input: ASTNode, budget: number, time: number, material: number): Field {
  const node = activeNode(input, budget);
  const param = (name: string) => evalParam(node, name, time);
  const child = () => build(node.children[0], budget, time, material);

  switch (node.type) {
    case 'sphere': {
      const [cx, cy, cz] = param('center') as Vec3;
      const r: number = param('radius');
      return primitive(
        material,
        (p) => {
          const x = p[0] - cx, y = p[1] - cy, z = p[2] - cz;
          return Math.sqrt(x * x + y * y + z * z) - r;
        },
        (p) => [(p[0] - cx) / r, (p[1] - cy) / r, (p[2] - cz) / r],
        (u) => [u[0] * r + cx, u[1] * r + cy, u[2] * r + cz],
      );
    }
    case 'box': {
      const [bx, by, bz] = param('size') as Vec3;
      return primitive(
        material,
        (p) => {
          const qx = Math.abs(p[0]) - bx, qy = Math.abs(p[1]) - by, qz = Math.abs(p[2]) - bz;
          const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
          return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0);
        },
        (p) => [p[0] / bx, p[1] / by, p[2] / bz],
        (u) => [u[0] * bx, u[1] * by, u[2] * bz],
      );
    }
    case 'plane': {
      const n = normalize(param('normal'));
      const h: number = param('offset');
      // An infinite plane has no landmarks: only its shift along the normal is tracked.
      return primitive(material, (p) => dot(p, n) + h, (p) => addScaled(p, n, h), (u) => addScaled(u, n, -h));
    }
    case 'translate': {
      const o: Vec3 = param('offset');
      return transformed(child(), (p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]], (q) => addScaled(q, o, 1));
    }
    case 'scale': {
      const f: number = param('factor');
      return transformed(child(), (p) => [p[0] / f, p[1] / f, p[2] / f], (q) => [q[0] * f, q[1] * f, q[2] * f], { distScale: f });
    }
    case 'rotate': {
      const axis = normalize(param('axis'));
      const angle: number = param('angle');
      return transformed(child(), (p) => rotateAxis(p, axis, -angle), (q) => rotateAxis(q, axis, angle));
    }
    case 'repeat': {
      const ax = normalize(param('axis'));
      const spacing: number = param('spacing');
      const last: number = param('count') - 1;
      const copyAt = (p: Vec3) => Math.min(Math.max(Math.floor(dot(p, ax) / spacing + 0.5), 0), last);
      return transformed(
        child(),
        (p) => addScaled(p, ax, -copyAt(p) * spacing),
        (q, copy) => addScaled(q, ax, copy * spacing),
        { copyAt },
      );
    }
    case 'mirror': {
      const ax = normalize(param('axis'));
      const reflect = (p: Vec3) => addScaled(p, ax, -2 * dot(p, ax));
      return transformed(
        child(),
        (p) => (dot(p, ax) < 0 ? reflect(p) : p),
        (q, copy) => (copy ? reflect(q) : q),
        { copyAt: (p) => (dot(p, ax) < 0 ? 1 : 0) },
      );
    }
    case 'radial-repeat': {
      const ax = normalize(param('axis'));
      const right = normalize(cross(Math.abs(ax[1]) < 0.999 ? [0, 1, 0] : [1, 0, 0], ax));
      const fwd = cross(ax, right);
      const sector = (2 * Math.PI) / param('count');
      // atan2 here grows clockwise about the axis, hence the flipped signs below.
      const copyAt = (p: Vec3) => Math.floor(Math.atan2(dot(p, right), dot(p, fwd)) / sector + 0.5);
      return transformed(
        child(),
        (p) => rotateAxis(p, ax, copyAt(p) * sector),
        (q, copy) => rotateAxis(q, ax, -copy * sector),
        { copyAt },
      );
    }
    case 'material':
      return build(node.children[0], budget, time, colorToPaletteIndex(param('color')));
    case 'union':
    case 'intersect':
    case 'subtract':
    case 'smooth-union':
      return node.children.map((c) => build(c, budget, time, material)).reduce(COMBINE[node.type](param('k')));
    default:
      throw new Error(`No interpretation for node '${node.type}'`);
  }
}

interface Combined extends Field {
  a: Field;
  b: Field;
}

/** Combines two fields. `takeB` decides whose surface is visible, and so whose material is used. */
const combine = (dist: (a: number, b: number) => number, takeB: (a: number, b: number) => boolean) =>
  (a: Field, b: Field): Combined => {
    const seesB = (p: Vec3) => takeB(a.dist(p), b.dist(p));
    return {
      a,
      b,
      dist: (p) => dist(a.dist(p), b.dist(p)),
      material: (p) => (seesB(p) ? b : a).material(p),
      moveTo: (p, other) => (seesB(p) ? b.moveTo(p, (other as Combined).b) : a.moveTo(p, (other as Combined).a)),
    };
  };

const COMBINE = {
  union: () => combine((a, b) => Math.min(a, b), (a, b) => b < a),
  intersect: () => combine((a, b) => Math.max(a, b), (a, b) => b > a),
  subtract: () => combine((a, b) => Math.max(a, -b), (a, b) => -b > a),
  'smooth-union': (k: number) => combine((a, b) => {
    const h = Math.min(Math.max(0.5 + (0.5 * (b - a)) / k, 0), 1);
    return b * (1 - h) + a * h - k * h * (1 - h);
  }, (a, b) => b < a),
};

/** Prepares a program for evaluation at one moment. */
export function interpret(ast: ASTNode, { budget = Infinity, time = 0 }: EvalOptions = {}): CompiledScene {
  validateAST(ast);
  const { camera, geometry } = splitScene(ast);
  return {
    field: geometry && build(geometry, budget, time, DEFAULT_MATERIAL),
    camera: { position: evalParam(camera, 'position', time), fov: evalParam(camera, 'fov', time) },
  };
}
