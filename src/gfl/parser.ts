/**
 * Parses and expands a program. `let`, `define` and constant arithmetic are
 * resolved here, so the resulting AST holds only schema nodes, and the only
 * expressions left in it are the ones that depend on `time`.
 */
import type { ASTNode } from './types.ts';
import { ParseError, readForms, type List, type Position, type SExpr } from './reader.ts';
import { CONSTANTS, OPS, TIME, applyOp, arityProblem, type Expr } from './expr.ts';
import { COLOR_NAMES } from './palette.ts';
import {
  ROOT_FRAME, addressPoint, isAddress, isPackedSigns, surrealValue, truncateSigns, unpackSigns, type Frame, type Vec3,
} from './surreal.ts';
import { bounds, boundsCenter, type Bounds } from './bounds.ts';
import { focalLength } from './camera.ts';
import {
  NODE_SPECS, canonicalType, checkStructure, checkValue, isGeometry, paramSpec, suggest,
  unknownParamMessage, validateAST, type ParamSpec,
} from './schema.ts';

export { ParseError, tokenize, type Token, type TokenType } from './reader.ts';

/** Limits on the expanded program. They keep a short source from expanding without bound. */
export const LIMITS = { size: 10_000, depth: 400, steps: 200_000 };

interface Func {
  name: string;
  params: string[];
  body: SExpr;
  env: Env;
  used: boolean;
}

type Value =
  | { kind: 'number'; value: Expr }
  | { kind: 'vector'; value: Expr[] }
  | { kind: 'string'; value: string }
  | { kind: 'node'; value: ASTNode }
  | { kind: 'function'; value: Func }
  /** A function's own name inside its body. */
  | { kind: 'self' };

type Env = ReadonlyMap<string, Value>;

const NAME = /^[A-Za-z_][\w-]*$/;

function fail(message: string, at: Position): never {
  throw new ParseError(message, at.line, at.column);
}

function describe(form: SExpr): string {
  if (form.kind === 'list') return form.open === '(' ? 'a (...) form' : 'a [...] vector';
  return form.kind === 'keyword' ? `':${form.value}'` : `'${form.value}'`;
}

/** Position of the name inside a form, which is where problems with a node are reported. */
function headPosition(form: SExpr): Position {
  return form.kind === 'list' && form.items.length > 0 ? form.items[0] : form;
}

function isReserved(name: string): boolean {
  return canonicalType(name) !== undefined || Object.hasOwn(OPS, name) || Object.hasOwn(CONSTANTS, name)
    || COLOR_NAMES.includes(name) || ['time', 'let', 'define', 'frame', 'on', 'fill'].includes(name);
}

function nameOf(form: SExpr): string {
  if (form.kind !== 'symbol' || !NAME.test(form.value)) fail(`Expected a name, got ${describe(form)}`, form);
  if (isReserved(form.value)) fail(`'${form.value}' is a built-in name and cannot be redefined`, form);
  return form.value;
}

export interface ParseOptions {
  /**
   * Refinement level for frame-relative literals: every `~signs` keeps its
   * first `depth` signs (at least one) and every `@digits` its first `depth`
   * digits. Leave it out for full precision. Level 0, 1, 2, ... is the
   * anytime sequence: each level is a coarser program that is still valid.
   */
  depth?: number;
}

class Expander {
  private steps = 0;
  /** Frame that `~` and `@` literals are measured in. Dynamic: a function body uses its caller's frame. */
  private frame: Frame = ROOT_FRAME;
  /** The scene's camera once it has been read, for relations measured in the picture. */
  private camera: { position: Vec3; fov: number } | null = null;
  private readonly depth: number;

  constructor(options: ParseOptions = {}) {
    this.depth = options.depth ?? Infinity;
  }
  /** Size and depth of every tree built so far. Shared subtrees count each time they are used. */
  private extent = new WeakMap<object, { size: number; depth: number }>();

  private track<T extends object>(tree: T, parts: unknown[], at: Position): T {
    let size = 1;
    let depth = 0;
    for (const part of parts.flat()) {
      const e = part && typeof part === 'object' ? this.extent.get(part) : undefined;
      size += e?.size ?? 0;
      depth = Math.max(depth, e?.depth ?? 0);
    }
    if (size > LIMITS.size) fail(`Program expands to more than ${LIMITS.size} nodes`, at);
    if (depth >= LIMITS.depth) fail(`Program is nested deeper than ${LIMITS.depth} levels after expansion`, at);
    this.extent.set(tree, { size, depth: depth + 1 });
    return tree;
  }

  evaluate(form: SExpr, env: Env, depth: number): Value {
    if (++this.steps > LIMITS.steps) fail('Program takes too long to expand', form);
    if (depth > LIMITS.depth) fail(`Calls are nested deeper than ${LIMITS.depth} levels`, form);
    switch (form.kind) {
      case 'number': return { kind: 'number', value: form.value };
      case 'string': return { kind: 'string', value: form.value };
      case 'keyword': return fail(`Unexpected ${describe(form)}`, form);
      case 'symbol': return this.lookup(form.value, form, env);
      case 'list': break;
    }
    if (form.open === '[') {
      return { kind: 'vector', value: form.items.map((item) => this.number(item, env, depth + 1)) };
    }
    const [head] = form.items;
    if (!head || head.kind !== 'symbol') {
      return fail(head ? `Expected a name after "(", got ${describe(head)}; vectors are written [x y z]` : 'Empty ()', form);
    }
    const name = head.value;
    if (name === 'let') return this.letForm(form, env, depth);
    if (name === 'frame') return this.frameForm(form, env, depth);
    if (name === 'on') return { kind: 'node', value: this.onForm(form, env, depth) };
    if (name === 'fill') return { kind: 'node', value: this.fillForm(form, env, depth) };
    if (name === 'define') return fail("'define' is only allowed at the top level, before the scene", head);
    const bound = env.get(name);
    if (bound) return this.call(name, bound, form, env, depth);
    if (Object.hasOwn(OPS, name)) {
      const args = form.items.slice(1).map((item) => this.number(item, env, depth + 1));
      const problem = arityProblem(name, args.length);
      if (problem) fail(problem, head);
      const value = applyOp(name, args);
      if (typeof value !== 'number') return { kind: 'number', value: this.track(value, args, form) };
      return Number.isFinite(value) ? { kind: 'number', value } : fail(`(${name} ...) is not a finite number`, form);
    }
    const type = canonicalType(name);
    if (type) return { kind: 'node', value: this.nodeForm(type, form, env, depth) };
    const similar = suggest(name, [...Object.keys(NODE_SPECS), ...Object.keys(OPS), ...env.keys()]);
    return fail(`Unknown node '${name}'${similar}`, head);
  }

  private lookup(name: string, at: Position, env: Env): Value {
    const bound = env.get(name);
    if (bound) {
      if (bound.kind === 'self' || bound.kind === 'function') fail(`'${name}' is a function; call it like (${name} ...)`, at);
      return bound;
    }
    if (name === 'time') return { kind: 'number', value: TIME };
    if (name.startsWith('~')) return { kind: 'number', value: this.surreal(name, at) };
    if (name.startsWith('@')) return { kind: 'vector', value: this.address(name, at) };
    if (Object.hasOwn(CONSTANTS, name)) return { kind: 'number', value: CONSTANTS[name] };
    if (COLOR_NAMES.includes(name)) return { kind: 'string', value: name };
    return fail(`Unknown name '${name}'${suggest(name, ['time', ...Object.keys(CONSTANTS), ...env.keys()])}`, at);
  }

  /**
   * `~signs`: a length of that surreal number of frame halves. Octal digits stand for three signs each.
   * `~0.6`: the same length written as a decimal (it needs the point). Its digits are its tree path in
   * base ten, so at refinement level k it keeps k digits after the point (at least one).
   */
  private surreal(text: string, at: Position): number {
    const packed = text.slice(1);
    if (packed.includes('.')) {
      if (!/^[+-]?\d+\.\d+$/.test(packed)) fail(`Frame decimal '${text}' must look like ~0.6 or ~-1.25`, at);
      const point = packed.indexOf('.');
      const kept = packed.slice(0, point + 1 + Math.max(1, Math.min(this.depth, packed.length)));
      return this.frame.half * Number(kept);
    }
    if (!isPackedSigns(packed)) fail(`Surreal literal '${text}' may only contain + - and the digits 0 to 7 after the ~`, at);
    return this.frame.half * surrealValue(truncateSigns(unpackSigns(packed), this.depth));
  }

  /** `@digits`: the center of an octree cell of the frame, one octal digit per level. */
  private address(text: string, at: Position): Vec3 {
    const digits = text.slice(1);
    if (!isAddress(digits)) fail(`Address '${text}' may only contain the digits 0 to 7 after the @`, at);
    return addressPoint(digits.slice(0, this.depth), this.frame);
  }

  /** (frame :at place :size half body): measures `~` and `@` literals in body from a new cube. */
  private frameForm(form: List, env: Env, depth: number): Value {
    const [head, ...rest] = form.items;
    const usage = "'frame' is written (frame :at [x y z] :size half body)";
    let center: Vec3 = this.frame.center;
    let half = this.frame.half;
    const seen = new Set<string>();
    let i = 0;
    for (; i < rest.length && rest[i].kind === 'keyword'; i += 2) {
      const key = rest[i] as SExpr & { value: string };
      const valueForm = rest[i + 1];
      if (key.value !== 'at' && key.value !== 'size') fail(`Unknown parameter ':${key.value}' for 'frame' (valid parameters: :at :size)`, key);
      if (seen.has(key.value)) fail(`Duplicate parameter ':${key.value}'`, key);
      seen.add(key.value);
      if (!valueForm || valueForm.kind === 'keyword') fail(`Expected value for parameter ':${key.value}'`, key);
      const v = this.evaluate(valueForm, env, depth + 1);
      if (key.value === 'at') {
        if (v.kind !== 'vector' || !v.value.every((c) => typeof c === 'number')) {
          fail("Parameter ':at' must be a constant place like @35 or [x y z]", valueForm);
        }
        center = v.value as Vec3;
      } else {
        if (v.kind !== 'number' || typeof v.value !== 'number' || !(v.value > 0)) {
          fail("Parameter ':size' must be a constant number greater than 0", valueForm);
        }
        half = v.value;
      }
    }
    const body = rest[i];
    if (!body || rest.length > i + 1) fail(usage, rest[i + 1] ?? head);
    const outer = this.frame;
    this.frame = { center, half };
    try {
      return this.evaluate(body, env, depth + 1);
    } finally {
      this.frame = outer;
    }
  }

  /** Geometry forms after the head of (on ...) or (fill ...), each with the bounds a relation needs. */
  private placed(forms: SExpr[], env: Env, depth: number, what: string): { node: ASTNode; box: Bounds; form: SExpr }[] {
    return forms.map((form) => {
      const node = this.node(form, env, depth + 1);
      if (!isGeometry(NODE_SPECS[node.type])) fail(`'${what}' places geometry, got '${node.type}'`, headPosition(form));
      const box = bounds(node);
      if (!box) {
        fail(`'${what}' needs the size of this shape, which only constant spheres, boxes, floors, moves, `
          + 'scales, materials and CSG of them have (no rotate, repeat or time)', headPosition(form));
      }
      return { node, box, form };
    });
  }

  private wrap(type: string, params: Record<string, any>, children: ASTNode[], at: Position): ASTNode {
    const node: ASTNode = { type, params, children, cost: 1 + children.reduce((n, c) => n + c.cost, 0) };
    return this.track(node, children, at);
  }

  /**
   * (on support item ...): moves each item straight up or down so that its lowest point rests on
   * the support's highest point (the top of a table, a floor plane). The items' own y does not
   * matter; x and z stay as written. Returns the support and the items together.
   */
  private onForm(form: List, env: Env, depth: number): ASTNode {
    const [head, ...rest] = form.items;
    if (rest.length < 2) fail("'on' is written (on support item ...): the items rest on top of the support", head);
    const [support, ...items] = this.placed(rest, env, depth, 'on');
    const top = support.box.max[1];
    if (!Number.isFinite(top)) fail("'on' needs a support with a top, like a box or a floor plane", headPosition(support.form));
    const moved = items.map(({ node, box }) => {
      const dy = top - box.min[1];
      return dy === 0 ? node : this.wrap('translate', { offset: [0, dy, 0] }, [node], head);
    });
    return this.wrap('union', {}, [support.node, ...moved], head);
  }

  /**
   * (fill fraction item): scales the item about the center of its bounds so that its height takes
   * that fraction of the picture height, seen from the camera. The camera must come earlier in the scene.
   */
  private fillForm(form: List, env: Env, depth: number): ASTNode {
    const [head, fractionForm, itemForm, extra] = form.items;
    if (!fractionForm || !itemForm || extra) fail("'fill' is written (fill fraction item), like (fill 0.33 ...) or (fill (/ 1 3) ...)", extra ?? head);
    const fraction = this.number(fractionForm, env, depth + 1);
    if (typeof fraction !== 'number' || !(fraction > 0 && fraction <= 1)) {
      fail("The fraction in 'fill' must be a constant number above 0 and at most 1", fractionForm);
    }
    if (!this.camera) fail("'fill' measures against the camera, so put (camera ...) before it in the scene", head);
    const [{ node, box }] = this.placed([itemForm], env, depth, 'fill');
    const height = box.max[1] - box.min[1];
    if (!(height > 0) || !Number.isFinite(height)) fail("'fill' needs an item with a finite height", headPosition(itemForm));
    const { position, fov } = this.camera;
    const center = boundsCenter(box);
    const length = Math.hypot(...position);
    // The camera looks at the origin; depth is the distance along that direction.
    const along = position.reduce((n, c, a) => n + (center[a] - c) * (-c / length), 0);
    if (!(along > 0)) fail("'fill' needs the item in front of the camera", headPosition(itemForm));
    const focal = focalLength(fov);
    // The picture height at that depth is along / focal, so the item needs that times the fraction.
    const factor = (fraction * along) / (focal * height);
    const minus = center.map((c) => -c) as Vec3;
    const inner = this.wrap('translate', { offset: minus }, [node], head);
    const scaled = this.wrap('scale', { factor }, [inner], head);
    return this.wrap('translate', { offset: center }, [scaled], head);
  }

  private number(form: SExpr, env: Env, depth: number): Expr {
    const v = this.evaluate(form, env, depth);
    return v.kind === 'number' ? v.value : fail(`Expected a number, got ${describe(form)}`, form);
  }

  /** Evaluates a form that must produce a node. */
  node(form: SExpr, env: Env, depth: number): ASTNode {
    const isNodeLike = form.kind === 'symbol' || (form.kind === 'list' && form.open === '(');
    const v = isNodeLike ? this.evaluate(form, env, depth) : undefined;
    return v?.kind === 'node' ? v.value : fail(`Expected a node like (sphere ...), got ${describe(form)}`, form);
  }

  /** (let ((name value) ...) body): later bindings can use earlier ones. */
  private letForm(form: List, env: Env, depth: number): Value {
    const [head, bindings, body, extra] = form.items;
    if (!bindings || bindings.kind !== 'list' || !body || extra) {
      return fail("'let' is written (let ((name value) ...) body)", extra ?? head);
    }
    const inner = new Map(env);
    for (const binding of bindings.items) {
      if (binding.kind !== 'list' || binding.items.length !== 2) {
        fail(`Expected a (name value) pair, got ${describe(binding)}`, binding);
      }
      const name = nameOf(binding.items[0]);
      inner.set(name, this.evaluate(binding.items[1], inner, depth + 1));
    }
    return this.evaluate(body, inner, depth + 1);
  }

  private call(name: string, bound: Value, form: List, env: Env, depth: number): Value {
    const head = form.items[0];
    if (bound.kind === 'self') return fail(`Function '${name}' cannot call itself`, head);
    if (bound.kind !== 'function') return fail(`'${name}' is not a function; write it without parentheses`, head);
    const func = bound.value;
    func.used = true;
    const args = form.items.slice(1);
    if (args.length !== func.params.length) {
      fail(`'${name}' takes ${func.params.length} argument(s) (${func.params.join(' ')}), got ${args.length}`, head);
    }
    const inner = new Map(func.env);
    func.params.forEach((param, i) => inner.set(param, this.evaluate(args[i], env, depth + 1)));
    return this.evaluate(func.body, inner, depth + 1);
  }

  /** (define name value) or (define (name param ...) body). Returns the bindings visible after it. */
  define(form: List, env: Env): { env: Env; func?: Func } {
    const [head, target, body, extra] = form.items;
    if (!target || !body || extra) {
      return fail("'define' is written (define name value) or (define (name param ...) body)", extra ?? head);
    }
    const isFunction = target.kind === 'list';
    const nameForm = isFunction ? target.items[0] ?? fail('Expected a function name', target) : target;
    const name = nameOf(nameForm);
    if (env.has(name)) fail(`'${name}' is already defined`, nameForm);
    const outer = new Map(env);
    if (!isFunction) return { env: outer.set(name, this.evaluate(body, env, 0)) };

    const params: string[] = [];
    for (const item of target.items.slice(1)) {
      const param = nameOf(item);
      if (params.includes(param)) fail(`Duplicate parameter name '${param}'`, item);
      params.push(param);
    }
    const func: Func = { name, params, body, env: new Map(env).set(name, { kind: 'self' }), used: false };
    return { env: outer.set(name, { kind: 'function', value: func }), func };
  }

  private param(name: string, spec: ParamSpec, form: SExpr, env: Env, depth: number): unknown {
    if (spec.type === 'node') {
      const node = this.node(form, env, depth);
      if (!isGeometry(NODE_SPECS[node.type])) {
        fail(`Parameter ':${name}' must be geometry, got '${node.type}'`, headPosition(form));
      }
      return node;
    }
    const v = this.evaluate(form, env, depth);
    let value = v.kind === 'self' ? undefined : v.value;
    if (spec.unit === 'point' && v.kind === 'vector' && form.kind === 'list') {
      // In a place written [x y z], a bare ~ literal is measured from the frame's center on its axis,
      // so a point can sit exactly on a symmetry plane: [~ ~-+ ~] is straight below the center.
      value = (value as Expr[]).map((c, a) => {
        const item = form.items[a];
        const isLiteral = item?.kind === 'symbol' && item.value.startsWith('~');
        return isLiteral && typeof c === 'number' ? c + this.frame.center[a] : c;
      });
    }
    const problem = checkValue(spec, value);
    if (problem) fail(`Parameter ':${name}' ${problem}`, form);
    return value;
  }

  /**
   * camera :fill f keeps the direction of :position and picks the distance at
   * which the current frame's cube fills that fraction of the picture height.
   * The camera still looks at the origin, so this is meant for frames centered there.
   */
  private fitCamera(params: Record<string, any>, at: Position): void {
    const position = (params.position ?? NODE_SPECS.camera.params.position.default) as Expr[];
    if (!position.every((c) => typeof c === 'number')) fail("camera :fill needs a :position that does not depend on 'time'", at);
    const fov = (params.fov ?? NODE_SPECS.camera.params.fov.default) as Expr;
    if (typeof fov !== 'number') fail("camera :fill needs a :fov that does not depend on 'time'", at);
    const focal = focalLength(fov);
    // The picture spans v in [-0.5, 0.5], so the visible half height at distance d is 0.5 d / focal.
    const distance = (2 * this.frame.half * focal) / params.fill;
    const length = Math.hypot(...(position as number[]));
    params.position = (position as number[]).map((c) => (c / length) * distance);
  }

  private nodeForm(type: string, form: List, env: Env, depth: number): ASTNode {
    const [head, ...rest] = form.items;
    const params: Record<string, any> = {};
    const children: ASTNode[] = [];
    const childForms: SExpr[] = [];

    for (let i = 0; i < rest.length; i++) {
      const item = rest[i];
      if (item.kind === 'keyword') {
        const name = item.value;
        const spec = paramSpec(type, name) ?? fail(unknownParamMessage(type, name), item);
        if (Object.hasOwn(params, name)) fail(`Duplicate parameter ':${name}'`, item);
        const valueForm = rest[++i];
        if (!valueForm || valueForm.kind === 'keyword') fail(`Expected value for parameter ':${name}'`, item);
        params[name] = this.param(name, spec, valueForm, env, depth + 1);
      } else if (item.kind === 'number' || item.kind === 'string') {
        fail(`Unexpected ${describe(item)} in '${type}'; parameters are written :name value`, item);
      } else {
        children.push(this.node(item, env, depth + 1));
        childForms.push(item);
      }
    }

    const node: ASTNode = {
      type,
      children,
      params,
      // Cost model estimation stub (+1 per node)
      cost: 1 + children.reduce((acc, c) => acc + c.cost, 0),
      qualityLevel: undefined,
      fallback: undefined,
      errorEstimate: undefined,
    };
    if (type === 'camera' && params.fill !== undefined) this.fitCamera(params, head);
    if (type === 'camera') {
      const position = (params.position ?? NODE_SPECS.camera.params.position.default) as Expr[];
      const fov = (params.fov ?? NODE_SPECS.camera.params.fov.default) as Expr;
      if (position.every((c) => typeof c === 'number') && typeof fov === 'number') {
        this.camera = { position: position as Vec3, fov };
      }
    }
    const problem = checkStructure(node);
    if (problem) {
      fail(problem.message, problem.childIndex === undefined ? head : headPosition(childForms[problem.childIndex]));
    }
    return this.track(node, [...Object.values(params), ...children], head);
  }
}

function isDefine(form: SExpr): form is List {
  return form.kind === 'list' && form.items[0]?.kind === 'symbol' && form.items[0].value === 'define';
}

/** Parses, expands and validates a program. Every problem is a ParseError with a line and column. */
export function parseGFL(input: string, options: ParseOptions = {}): ASTNode {
  const forms = readForms(input);
  const expander = new Expander(options);
  let env: Env = new Map();
  const functions: { func: Func; at: Position }[] = [];

  let i = 0;
  for (; i < forms.length; i++) {
    const form = forms[i];
    if (!isDefine(form)) break;
    const result = expander.define(form, env);
    env = result.env;
    if (result.func) functions.push({ func: result.func, at: headPosition(form.items[1]) });
  }
  const root = forms[i] ?? fail('Expected a scene after the definitions', forms[forms.length - 1]);
  const node = expander.node(root, env, 0);
  const extra = forms[i + 1];
  if (extra) fail(`Unexpected ${describe(extra)} after root node`, extra);
  if (NODE_SPECS[node.type].category === 'scene-item') fail(`'${node.type}' cannot be the root`, headPosition(root));
  // The body of a function is only checked when it is called.
  const unused = functions.find(({ func }) => !func.used);
  if (unused) fail(`Function '${unused.func.name}' is never used`, unused.at);
  return node;
}

export function serializeGFL(node: ASTNode): string {
  return JSON.stringify(node, null, 2);
}

export function deserializeGFL(json: string): ASTNode {
  const node = JSON.parse(json) as ASTNode;
  validateAST(node);
  return node;
}
