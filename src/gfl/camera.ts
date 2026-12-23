/**
 * What `camera :fov` means, in one place. The picture spans one unit of height
 * (v from -0.5 to 0.5), so for a vertical field of view `fov` the focal length,
 * in picture heights, is 0.5 / tan(fov / 2). Every part that turns a camera
 * into rays or sizes (the CPU renderer, the GLSL shader, `camera :fill`,
 * `fill`, the compactor) uses this, so `:fov 45` draws 45 degrees top to bottom.
 *
 * Before December 2026 the factor 0.5 was missing, and a camera drew about
 * half the angle it named (23.4 degrees for `:fov 45`).
 */
export function focalLength(fov: number): number {
  return 0.5 / Math.tan((fov * Math.PI) / 360);
}

/** GLSL for the same focal length, given a GLSL expression for the field of view in degrees. */
export const focalLengthGLSL = (fov: string) => `(0.5 / tan(${fov} * 0.5 * 3.14159265359 / 180.0))`;
