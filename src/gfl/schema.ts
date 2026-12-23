/**
 * Single source of truth for the GFL language: every node, its parameters,
 * their types, defaults and limits. The parser, the compiler, the mock
 * generator and the VLM prompt all read from here.
 */
import type { ASTNode } from './types.ts';
import { COLOR_NAMES } from './palette.ts';
import { CONSTANTS, OPS, applyOp, isExpr, type Expr } from './expr.ts';

export type ParamType = 'number' | 'vec3' | 'color' | 'node';

export interface ParamSpec {
  type: ParamType;
  doc: string;
  default?: number | string | readonly number[];
  integer?: boolean;
  /** The value may not depend on `time`. Integers and colors never may. */
  constant?: boolean;
  /** Smallest allowed value (applies to each component of a vec3). */
  min?: number;
  max?: number;
  /** The value must be strictly greater than 0 (each component of a vec3). */
  positive?: boolean;
  /** The vector must not be [0 0 0]. */
  nonZero?: boolean;
  /** Accepted, but has no effect on the render yet. Left out of the grammar summary. */
  inert?: boolean;
  /**
   * Range the random program generator draws from: one for a number or for every
   * component, or three for a vec3. Directions and colors have their own rules.
   */
  sample?: readonly [number, number] | readonly (readonly [number, number])[];
  /** The random program generator leaves this parameter out. */
  noSample?: boolean;
  /**
   * What the number measures in space, for frame-relative literals: a `point`
   * can be written as an octree address `@digits`, a `length` as `~signs`.
   */
  unit?: 'point' | 'length';
}

export type NodeCategory = 'primitive' | 'transform' | 'csg' | 'modifier' | 'scene' | 'scene-item';

export interface NodeSpec {
  category: NodeCategory;
  doc: string;
  /** [minimum, maximum] number of geometry children. */
  children: readonly [number, number];
  params: Record<string, ParamSpec>;
  aliases?: readonly string[];
  /** Accepted, but has no effect on the render yet. Left out of the grammar summary. */
  inert?: boolean;
}

/** Parameters allowed on every geometry node. */
export const LOD_PARAMS: Record<string, ParamSpec> = {
  cost: { type: 'number', min: 0, constant: true, doc: 'budget needed to draw this node' },
  fallback: { type: 'node', doc: 'cheaper geometry to draw when the budget is below :cost' },
};

const axis = (def: readonly number[]): ParamSpec => ({
  type: 'vec3', default: def, nonZero: true, doc: 'direction, need not be unit length',
});

export const NODE_SPECS: Record<string, NodeSpec> = {
  sphere: {
    category: 'primitive', children: [0, 0], doc: 'ball',
    params: {
      radius: { type: 'number', default: 1, positive: true, unit: 'length', sample: [0.2, 1.5], doc: 'radius' },
      center: { type: 'vec3', default: [0, 0, 0], unit: 'point', sample: [-1.5, 1.5], doc: 'center point' },
    },
  },
  box: {
    category: 'primitive', children: [0, 0], doc: 'axis-aligned box at the origin',
    params: { size: { type: 'vec3', default: [1, 1, 1], positive: true, unit: 'length', sample: [0.1, 1.5], doc: 'HALF extents' } },
  },
  plane: {
    category: 'primitive', children: [0, 0], doc: 'infinite half-space below the surface dot(p, normal) = -offset',
    params: {
      normal: { type: 'vec3', default: [0, 1, 0], nonZero: true, doc: 'surface normal' },
      offset: { type: 'number', default: 0, unit: 'length', sample: [0.5, 2], doc: 'a floor at height y needs offset -y' },
    },
  },
  translate: {
    category: 'transform', children: [1, 1], doc: 'move the child',
    params: { offset: { type: 'vec3', default: [0, 0, 0], unit: 'point', sample: [-2, 2], doc: 'displacement' } },
  },
  rotate: {
    category: 'transform', children: [1, 1], doc: 'turn the child about an axis through the origin',
    params: {
      axis: axis([0, 1, 0]),
      angle: { type: 'number', default: 0, sample: [-3.1, 3.1], doc: 'radians, counter-clockwise' },
    },
  },
  scale: {
    category: 'transform', children: [1, 1], doc: 'resize the child uniformly',
    params: { factor: { type: 'number', default: 1, positive: true, sample: [0.4, 1.6], doc: 'scale factor' } },
  },
  repeat: {
    category: 'transform', children: [1, 1], doc: 'copies of the child in a row, starting at the origin',
    params: {
      count: { type: 'number', default: 1, integer: true, min: 1, sample: [2, 6], doc: 'number of copies' },
      axis: axis([1, 0, 0]),
      spacing: { type: 'number', default: 1, positive: true, unit: 'length', sample: [0.5, 2], doc: 'distance between copies' },
    },
  },
  mirror: {
    category: 'transform', children: [1, 1], doc: 'reflect the half of the child on the +axis side onto the other side',
    params: { axis: axis([1, 0, 0]) },
  },
  'radial-repeat': {
    category: 'transform', children: [1, 1], doc: 'copies of the child around an axis; place the child off the axis, along +x for a y axis and along +y for an x or z axis',
    aliases: ['radialRepeat'],
    params: {
      count: { type: 'number', default: 1, integer: true, min: 1, sample: [2, 6], doc: 'number of copies' },
      axis: axis([0, 1, 0]),
    },
  },
  union: { category: 'csg', children: [1, Infinity], doc: 'all children together', params: {} },
  intersect: { category: 'csg', children: [1, Infinity], doc: 'only where all children overlap', params: {} },
  subtract: { category: 'csg', children: [1, Infinity], doc: 'first child minus all the others', params: {} },
  'smooth-union': {
    category: 'csg', children: [1, Infinity], doc: 'union with a rounded seam',
    params: { k: { type: 'number', default: 0.1, positive: true, unit: 'length', sample: [0.1, 0.8], doc: 'blend width' } },
  },
  material: {
    category: 'modifier', children: [1, 1], doc: 'color the child; the innermost material wins',
    params: {
      color: { type: 'color', default: 'white', doc: 'palette name, or [r g b] in 0..1' },
      roughness: { type: 'number', default: 0.5, min: 0, max: 1, inert: true, doc: 'surface roughness' },
    },
  },
  refine: {
    category: 'modifier', children: [1, 1], doc: 'level-of-detail switch between the child and :fallback',
    params: {},
  },
  scene: { category: 'scene', children: [0, Infinity], doc: 'root of a program with a camera', params: {} },
  camera: {
    category: 'scene-item', children: [0, 0], doc: 'viewpoint, looks at the origin; at most one, directly in scene',
    params: {
      position: { type: 'vec3', default: [0, 0, 2.5], nonZero: true, sample: [[-1.5, 1.5], [-1, 2], [2, 3.5]], doc: 'eye position' },
      fov: { type: 'number', default: 45, min: 1, max: 179, sample: [35, 60], doc: 'vertical field of view in degrees, top of the picture to the bottom' },
      fill: {
        type: 'number', positive: true, max: 1, constant: true, noSample: true,
        doc: 'move the camera along :position until the frame fills this fraction of the picture height',
      },
    },
  },
  light: {
    category: 'scene-item', children: [0, 0], inert: true, doc: 'light source, directly in scene',
    params: {
      color: { type: 'color', default: 'white', doc: 'light color' },
      intensity: { type: 'number', default: 1, min: 0, doc: 'brightness' },
    },
  },
};

const ALIASES = new Map<string, string>(
  Object.entries(NODE_SPECS).flatMap(([name, spec]) => (spec.aliases ?? []).map((a) => [a, name] as const)),
);

/** Resolves aliases; returns undefined for names that are not nodes. */
export function canonicalType(name: string): string | undefined {
  if (Object.hasOwn(NODE_SPECS, name)) return name;
  return ALIASES.get(name);
}

export function isGeometry(spec: NodeSpec): boolean {
  return spec.category !== 'scene' && spec.category !== 'scene-item';
}

export function paramSpec(type: string, name: string): ParamSpec | undefined {
  const canonical = canonicalType(type);
  if (!canonical) return undefined;
  const spec = NODE_SPECS[canonical];
  if (Object.hasOwn(spec.params, name)) return spec.params[name];
  if (isGeometry(spec) && Object.hasOwn(LOD_PARAMS, name)) return LOD_PARAMS[name];
  return undefined;
}

/** Value of a parameter, or its schema default when the program leaves it out. */
export function getParam(node: ASTNode, name: string): any {
  return node.params[name] ?? paramSpec(node.type, name)?.default;
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

export function suggest(name: string, options: readonly string[]): string {
  let best: string | undefined;
  let bestDist = 3;
  for (const option of options) {
    const dist = editDistance(name.slice(0, 40).toLowerCase(), option.toLowerCase());
    if (dist < bestDist) {
      best = option;
      bestDist = dist;
    }
  }
  return best ? `. Did you mean '${best}'?` : '';
}

function unknownNodeMessage(name: string): string {
  return `Unknown node '${name}'${suggest(name, Object.keys(NODE_SPECS))}`;
}

export function unknownParamMessage(type: string, name: string): string {
  const spec = NODE_SPECS[type];
  const names = [...Object.keys(spec.params), ...(isGeometry(spec) ? Object.keys(LOD_PARAMS) : [])];
  const list = names.length ? `valid parameters: ${names.map((n) => `:${n}`).join(' ')}` : 'it takes no parameters';
  return `Unknown parameter ':${name}' for '${type}' (${list})`;
}

/** Smallest value a `positive` parameter can take once it is clamped. */
const POSITIVE_FLOOR = 1e-3;

/**
 * Value of a parameter as the backends must use it. Constants were checked when
 * the program was parsed. Values that depend on `time` cannot be, so they are
 * clamped into the parameter's range instead.
 */
export function resolveParam(node: ASTNode, name: string): any {
  const spec = paramSpec(node.type, name);
  const value = getParam(node, name);
  if (!spec) return value;
  const clamp = (expr: Expr): Expr => {
    if (typeof expr === 'number') return expr;
    let e: Expr = expr;
    if (spec.positive) e = applyOp('max', [e, POSITIVE_FLOOR]);
    if (spec.min !== undefined) e = applyOp('max', [e, spec.min]);
    if (spec.max !== undefined) e = applyOp('min', [e, spec.max]);
    return e;
  };
  if (spec.type === 'number') return clamp(value);
  return spec.type === 'vec3' ? (value as Expr[]).map(clamp) : value;
}

function checkNumber(spec: ParamSpec, value: Expr): string | null {
  if (typeof value !== 'number') return spec.integer || spec.constant ? "must not depend on 'time'" : null;
  if (!Number.isFinite(value)) return 'must be a finite number';
  if (spec.integer && !Number.isInteger(value)) return `must be a whole number, got ${value}`;
  if (spec.positive && value <= 0) return `must be greater than 0, got ${value}`;
  if (spec.min !== undefined && value < spec.min) return `must be at least ${spec.min}, got ${value}`;
  if (spec.max !== undefined && value > spec.max) return `must be at most ${spec.max}, got ${value}`;
  return null;
}

/** Returns what is wrong with a non-node parameter value, or null if it is fine. */
export function checkValue(spec: ParamSpec, value: unknown): string | null {
  const isVec = Array.isArray(value) && value.length === 3 && value.every(isExpr);
  switch (spec.type) {
    case 'number':
      return isExpr(value) ? checkNumber(spec, value) : 'must be a number';
    case 'vec3': {
      if (!isVec) return 'must be a vector of 3 numbers like [x y z]';
      const vec = value as Expr[];
      for (const v of vec) {
        const problem = checkNumber(spec, v);
        if (problem) return problem;
      }
      return spec.nonZero && vec.every((v) => v === 0) ? 'must not be the zero vector' : null;
    }
    case 'color':
      if (typeof value === 'string') {
        return COLOR_NAMES.includes(value) ? null
          : `has unknown color '${value}' (palette: ${COLOR_NAMES.join(' ')})`;
      }
      if (!isVec) return 'must be a palette name or [r g b]';
      return (value as Expr[]).every((v) => typeof v === 'number' && v >= 0 && v <= 1) ? null
        : 'must have constant r g b between 0 and 1';
    case 'node':
      return 'must be a node';
  }
}

/** Rules about a node as a whole. `childIndex` points at the offending child, if there is one. */
export function checkStructure(node: ASTNode): { message: string; childIndex?: number } | null {
  const spec = NODE_SPECS[node.type];
  const [min, max] = spec.children;
  let cameras = 0;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i];
    const childSpec = NODE_SPECS[child.type];
    if (childSpec.category === 'scene') return { message: "'scene' is only allowed at the root", childIndex: i };
    if (childSpec.category === 'scene-item' && node.type !== 'scene') {
      return { message: `'${child.type}' is only allowed directly inside 'scene'`, childIndex: i };
    }
    if (child.type === 'camera' && ++cameras > 1) {
      return { message: "'scene' takes at most one camera", childIndex: i };
    }
  }
  if (node.children.length > max) {
    const hint = max === 1 ? '; wrap them in (union ...)' : '';
    return { message: `'${node.type}' takes at most ${max} child node(s)${hint}`, childIndex: max };
  }
  if (node.children.length < min) return { message: `'${node.type}' needs at least ${min} child node(s)` };
  if ((node.params.cost === undefined) !== (node.params.fallback === undefined)) {
    return { message: `'${node.type}' needs :cost and :fallback together` };
  }
  return null;
}

/** Checks an AST that did not come from the parser. Throws with the path of the bad node. */
export function validateAST(node: ASTNode, path = 'root', isRoot = true): void {
  const fail = (message: string, at = path): never => {
    throw new Error(`Invalid GFL AST at ${at}: ${message}`);
  };
  if (!node || typeof node !== 'object' || typeof node.type !== 'string'
    || !Array.isArray(node.children) || !node.params || typeof node.params !== 'object') {
    fail('not a node');
  }
  const type = canonicalType(node.type) ?? fail(unknownNodeMessage(node.type));
  if (isRoot && NODE_SPECS[type].category === 'scene-item') fail(`'${type}' cannot be the root`);
  for (const [name, value] of Object.entries(node.params)) {
    if (value === undefined) continue;
    const spec = paramSpec(type, name) ?? fail(unknownParamMessage(type, name));
    if (spec.type === 'node') {
      validateAST(value, `${path}.${name}`, false);
      const childType = canonicalType(value.type)!;
      if (!isGeometry(NODE_SPECS[childType])) fail(`:${name} must be geometry, got '${childType}'`);
    } else {
      const problem = checkValue(spec, value);
      if (problem) fail(`Parameter ':${name}' ${problem}`);
    }
  }
  node.children.forEach((child, i) => validateAST(child, `${path}.${i}`, false));
  const canonical = { ...node, type, children: node.children.map((c) => ({ ...c, type: canonicalType(c.type)! })) };
  const problem = checkStructure(canonical);
  if (problem) fail(problem.message, problem.childIndex === undefined ? path : `${path}.${problem.childIndex}`);
}

/** Pulls a mutated number back inside the limits of its parameter. */
export function clampParam(type: string, name: string, value: number): number {
  const spec = paramSpec(type, name);
  if (!spec || spec.type !== 'number') return value;
  let v = spec.integer ? Math.round(value) : value;
  if (spec.positive) v = Math.max(v, POSITIVE_FLOOR);
  if (spec.min !== undefined) v = Math.max(v, spec.min);
  if (spec.max !== undefined) v = Math.min(v, spec.max);
  return v;
}

function describeParam(name: string, spec: ParamSpec): string {
  const type = spec.type === 'vec3' ? '[x y z]' : spec.integer ? 'integer' : spec.type;
  const limits = [
    spec.positive ? '> 0' : '',
    spec.min !== undefined ? `>= ${spec.min}` : '',
    spec.max !== undefined ? `<= ${spec.max}` : '',
  ].filter(Boolean).join(', ');
  const def = Array.isArray(spec.default) ? `[${spec.default.join(' ')}]` : spec.default;
  return `    :${name} ${type}${limits ? ` (${limits})` : ''}${def === undefined ? '' : `, default ${def}`} - ${spec.doc}`;
}

/** Grammar description for prompts, generated from the schema. */
export function grammarSummary(): string {
  const lines = [
    'A program is any number of definitions followed by one node: (node :param value ... child ...).',
    '  (define name value) names a number, vector, color or node.',
    '  (define (name param ...) body) is a function, called as (name arg ...). No recursion.',
    '  (let ((name value) ...) body) names values locally.',
    'Vectors are written [x y z]. Colors are palette names in quotes or [r g b].',
    'Any number can be an expression such as (* 0.5 time); time is in seconds.',
    `Operators: ${Object.entries(OPS).map(([op, o]) => (o.doc === op ? op : `${op} (${o.doc})`)).join(', ')}.`,
    `Constants: ${Object.keys(CONSTANTS).join(' ')}. Counts, costs and colors must not depend on time.`,
    'Unknown nodes, unknown parameters and wrong types are errors.',
    'Relations, solved by the parser (prefer them to working out numbers):',
    '  (on support item...) moves each item up or down until its lowest point rests on the support\'s top; returns support and items together.',
    '  (fill fraction item) scales item about its center so its height is that fraction of the picture height; needs the camera before it.',
    '',
    'Nodes:',
  ];
  for (const [name, spec] of Object.entries(NODE_SPECS)) {
    if (spec.inert) continue;
    const [min, max] = spec.children;
    const children = max === 0 ? '' : max === 1 ? ' child' : min === 0 ? ' item...' : ' child...';
    lines.push(`  (${name}${children}) - ${spec.doc}`);
    for (const [param, p] of Object.entries(spec.params)) {
      if (!p.inert) lines.push(describeParam(param, p));
    }
  }
  lines.push('', 'Any geometry node also takes, always together:');
  for (const [param, p] of Object.entries(LOD_PARAMS)) lines.push(describeParam(param, p));
  lines.push('', `Palette: ${COLOR_NAMES.join(' ')}`);
  return lines.join('\n');
}
