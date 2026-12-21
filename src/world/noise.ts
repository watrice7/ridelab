/** Deterministic value noise, so a route looks the same every time without stored assets. */
export function hash(x: number, z: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function value(x: number, z: number, seed: number) {
  const xi = Math.floor(x); const zi = Math.floor(z);
  const fx = x - xi; const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx); const v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi, seed); const b = hash(xi + 1, zi, seed);
  const c = hash(xi, zi + 1, seed); const d = hash(xi + 1, zi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Roughly 0..1 */
export const fbm = (x: number, z: number, seed: number) =>
  value(x, z, seed) * 0.55 + value(x * 2.1, z * 2.1, seed + 7) * 0.3 + value(x * 4.3, z * 4.3, seed + 13) * 0.15;
