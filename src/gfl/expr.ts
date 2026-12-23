/** Number expressions. Constant parts are folded away, so an Expr object always depends on `time`. */

export type Expr = number | { op: string; args: Expr[] };

interface OpSpec {
  /** [minimum, maximum] number of arguments. */
  arity: readonly [number, number];
  doc: string;
  eval(args: number[]): number;
  glsl(args: string[]): string;
}

const fn = (name: string, f: (x: number) => number, doc = name): OpSpec => ({
  arity: [1, 1], doc, eval: ([x]) => f(x), glsl: ([x]) => `${name}(${x})`,
});
const infix = (symbol: string, f: (a: number, b: number) => number, doc: string): OpSpec => ({
  arity: [2, Infinity], doc,
  eval: (args) => args.reduce((a, b) => f(a, b)),
  glsl: (args) => `(${args.join(` ${symbol} `)})`,
});
const nested = (name: string, f: (a: number, b: number) => number): OpSpec => ({
  arity: [2, Infinity], doc: name,
  eval: (args) => args.reduce((a, b) => f(a, b)),
  glsl: (args) => args.reduce((a, b) => `${name}(${a}, ${b})`),
});

export const OPS: Record<string, OpSpec> = {
  '+': infix('+', (a, b) => a + b, 'sum'),
  '-': {
    arity: [1, Infinity], doc: 'difference; negation with one argument',
    eval: (args) => (args.length === 1 ? -args[0] : args.reduce((a, b) => a - b)),
    glsl: (args) => (args.length === 1 ? `(-${args[0]})` : `(${args.join(' - ')})`),
  },
  '*': infix('*', (a, b) => a * b, 'product'),
  '/': infix('/', (a, b) => a / b, 'quotient'),
  mod: {
    arity: [2, 2], doc: 'remainder with the sign of the divisor',
    eval: ([x, y]) => x - y * Math.floor(x / y),
    glsl: ([x, y]) => `mod(${x}, ${y})`,
  },
  min: nested('min', Math.min),
  max: nested('max', Math.max),
  sin: fn('sin', Math.sin, 'sine of radians'),
  cos: fn('cos', Math.cos, 'cosine of radians'),
  tan: fn('tan', Math.tan, 'tangent of radians'),
  abs: fn('abs', Math.abs),
  sqrt: fn('sqrt', Math.sqrt),
  floor: fn('floor', Math.floor),
};

export const CONSTANTS: Record<string, number> = { pi: Math.PI, tau: 2 * Math.PI };

export const TIME: Expr = { op: 'time', args: [] };

export function arityProblem(op: string, count: number): string | null {
  const [min, max] = OPS[op].arity;
  if (count >= min && count <= max) return null;
  const wanted = min === max ? `${min}` : `at least ${min}`;
  return `'${op}' takes ${wanted} argument(s), got ${count}`;
}

/** Applies an operator, computing the result right away when every argument is a number. */
export function applyOp(op: string, args: Expr[]): Expr {
  if (args.every((a) => typeof a === 'number')) return OPS[op].eval(args as number[]);
  return { op, args };
}

export function evalExpr(expr: Expr, time: number): number {
  if (typeof expr === 'number') return expr;
  if (expr.op === 'time') return time;
  return OPS[expr.op].eval(expr.args.map((a) => evalExpr(a, time)));
}

/** True for numbers and well-formed expression trees, including ones read from JSON. */
export function isExpr(value: unknown): value is Expr {
  if (typeof value === 'number') return true;
  if (!value || typeof value !== 'object') return false;
  const { op, args } = value as { op?: unknown; args?: unknown };
  if (typeof op !== 'string' || !Array.isArray(args)) return false;
  if (op === 'time') return args.length === 0;
  return Object.hasOwn(OPS, op) && arityProblem(op, args.length) === null && args.every(isExpr);
}

export function formatExpr(expr: Expr): string {
  if (typeof expr === 'number') return String(expr);
  return expr.op === 'time' ? 'time' : `(${expr.op} ${expr.args.map(formatExpr).join(' ')})`;
}
