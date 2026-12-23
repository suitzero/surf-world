import type { ASTNode } from './types.ts';

/**
 * Picks the node that is actually drawn at a budget: follows `:fallback` while
 * the budget is below `:cost`, and looks through `refine` wrappers.
 */
export function activeNode(node: ASTNode, budget: number): ASTNode {
  let current = node;
  for (;;) {
    if (current.params.fallback && budget < current.params.cost) current = current.params.fallback;
    else if (current.type === 'refine') current = current.children[0];
    else return current;
  }
}

const DEFAULT_CAMERA: ASTNode = { type: 'camera', children: [], params: {}, cost: 0 };

/** Splits a program into its camera and a single geometry root (null if there is no geometry). */
export function splitScene(ast: ASTNode): { camera: ASTNode; geometry: ASTNode | null } {
  if (ast.type !== 'scene') return { camera: DEFAULT_CAMERA, geometry: ast };
  const camera = ast.children.find((c) => c.type === 'camera') ?? DEFAULT_CAMERA;
  const geometry = ast.children.filter((c) => c.type !== 'camera' && c.type !== 'light');
  if (geometry.length <= 1) return { camera, geometry: geometry[0] ?? null };
  return { camera, geometry: { type: 'union', children: geometry, params: {}, cost: 0 } };
}
