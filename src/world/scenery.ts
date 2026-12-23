import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, BoxGeometry, type Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, hash } from './noise';
import { alpi, field, italianGeometry, landmarks, toscana, type Landmark } from './italy';
import type { Fork, Land, Route } from './route';

export const TILE = 240;
export const ROAD_HALF = 3.6;
export type PropKind = 'pine' | 'tree' | 'rock' | 'house' | 'tuft' | 'cypress' | 'olive' | 'vine' | 'sunflower' | 'wheat' | 'poppy' | 'bale' | 'farm' | 'chalet' | 'flower' | 'cow';
/** What each kind of country is made of, and the most of each to draw. */
export const STOCK: Record<Land, Partial<Record<PropKind, number>>> = {
  wild: { pine: 1100, tree: 700, rock: 160, house: 60, tuft: 1500 },
  toscana: { cypress: 420, olive: 380, vine: 720, sunflower: 180, wheat: 700, poppy: 180, tree: 130, bale: 60, farm: 26, rock: 20, tuft: 420 },
  alpi: { pine: 900, flower: 420, tuft: 620, rock: 170, chalet: 36, cow: 40, tree: 90 },
};
export interface Prop { kind: PropKind; x: number; y: number; z: number; s: number; r: number; tint: number }

export class Ground {
  readonly water: number;
  readonly landmarks: Landmark[];
  constructor(readonly route: Route) { this.water = -3.2; this.landmarks = landmarks(route); }
  /** Roughly how far the nearest bit of road is, at any distance. */
  away(x: number, z: number) { const c = this.route.coarse; let near = Infinity; for (let i = 0; i < c.length; i += 3) near = Math.min(near, (c[i] - x) ** 2 + (c[i + 1] - z) ** 2); return Math.sqrt(near); }

  height(x: number, z: number): number {
    const { theme, seed } = this.route.def;
    const c = this.route.coarse;
    // Distance-weighted road heights keep far ground continuous between separate parts of the loop.
    let w = 0; let h = 0; let near = Infinity;
    for (let i = 0; i < c.length; i += 3) {
      const q = (c[i] - x) ** 2 + (c[i + 1] - z) ** 2 + 400;
      const k = 1 / (q * q);
      w += k; h += k * c[i + 2];
      if (q < near) near = q;
    }
    const base = h / w;
    const away = Math.sqrt(near);
    const rise = smooth(20, 420, away);
    let y = base + (fbm(x / 210, z / 210, seed) - 0.42) * theme.hills * rise * 1.7 + (fbm(x / 46, z / 46, seed + 3) - 0.5) * 7 * smooth(15, 90, away);
    if (theme.walls) y += theme.walls * smooth(140, 640, away) * (0.55 + fbm(x / 320, z / 320, seed + 50) * 0.9);
    for (const m of this.landmarks) { const d = Math.hypot(m.x - x, m.z - z); if (d < m.radius) y += (this.crown(m, base) - y) * smooth(m.radius, m.radius * 0.24, d); }
    if (theme.lake) {
      const o = this.route.outside(x, z);
      if (o < 0) y = Math.min(y, base + (this.water - 5 - base) * smooth(26, 95, -o) + 0.5);
      else y = Math.max(y, 0.4);
    }
    const n = this.route.nearest(x, z);
    if (n) y = (n.h - 0.5) + (y - (n.h - 0.5)) * smooth(15, 40, n.dist);
    return y;
  }
  /** The level a village stands on. */
  private crown(m: Landmark, base: number) { return base + m.rise; }
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Light worked out once per face and stored in the vertices, so the ground needs no real lights. */
export function bake(geo: BufferGeometry, colour: (x: number, y: number, z: number, ny: number, out: Color) => void, sun: Vector3, light: Color, shade: Color): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const c = new Color();
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i); const ay = p.getY(i); const az = p.getZ(i);
    const ux = p.getX(i + 1) - ax; const uy = p.getY(i + 1) - ay; const uz = p.getZ(i + 1) - az;
    const vx = p.getX(i + 2) - ax; const vy = p.getY(i + 2) - ay; const vz = p.getZ(i + 2) - az;
    let nx = uy * vz - uz * vy; let ny = uz * vx - ux * vz; let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const lit = Math.max(0, nx * sun.x + ny * sun.y + nz * sun.z);
    const sky = 0.5 + 0.5 * ny;
    colour(ax + (ux + vx) / 3, ay + (uy + vy) / 3, az + (uz + vz) / 3, ny, c);
    const r = c.r * (shade.r * 1.15 * sky + light.r * lit * 1.05);
    const gg = c.g * (shade.g * 1.15 * sky + light.g * lit * 1.05);
    const b = c.b * (shade.b * 1.15 * sky + light.b * lit * 1.05);
    for (let k = 0; k < 3; k++) { col[(i + k) * 3] = r; col[(i + k) * 3 + 1] = gg; col[(i + k) * 3 + 2] = b; }
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  return g;
}

export interface Light { sun: Vector3; light: Color; shade: Color }

export function buildTile(ground: Ground, tx: number, tz: number, cells: number, l: Light): BufferGeometry {
  const { theme, seed } = ground.route.def;
  const n = cells + 1;
  const size = TILE / cells;
  const ys = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) ys[j * n + i] = ground.height(tx * TILE + i * size, tz * TILE + j * size);
  const pos: number[] = [];
  const v = (i: number, j: number, drop = 0) => pos.push(tx * TILE + i * size, ys[j * n + i] - drop, tz * TILE + j * size);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    if ((i + j) & 1) { v(i, j); v(i, j + 1); v(i + 1, j); v(i + 1, j); v(i, j + 1); v(i + 1, j + 1); }
    else { v(i, j); v(i, j + 1); v(i + 1, j + 1); v(i, j); v(i + 1, j + 1); v(i + 1, j); }
  }
  const surface = pos.length;
  // Skirts hide the cracks where fine and coarse tiles meet.
  const drop = 14;
  for (let i = 0; i < cells; i++) {
    v(i, 0); v(i + 1, 0); v(i, 0, drop); v(i + 1, 0); v(i + 1, 0, drop); v(i, 0, drop);
    v(i, cells); v(i, cells, drop); v(i + 1, cells); v(i + 1, cells); v(i, cells, drop); v(i + 1, cells, drop);
    v(0, i); v(0, i, drop); v(0, i + 1); v(0, i + 1); v(0, i, drop); v(0, i + 1, drop);
    v(cells, i); v(cells, i + 1); v(cells, i, drop); v(cells, i + 1); v(cells, i + 1, drop); v(cells, i, drop);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const grass = theme.grass.map((x) => new Color(x));
  const rock = new Color(theme.rock);
  const snow = new Color('#f4f7fa');
  const sand = new Color('#d9cba0');
  bake(g, (x, y, z, ny, out) => {
    const k = fbm(x / 60, z / 60, seed + 21);
    out.copy(grass[k < 0.42 ? 0 : k < 0.58 ? 1 : 2]);
    if (theme.land === 'toscana' && (ground.route.nearest(x, z)?.dist ?? 99) > 11) { const f = field(x, z, seed); if (f.edge > 3) out.set(f.colour); }
    out.multiplyScalar(0.94 + hash(x * 10, z * 10, seed) * 0.12);
    if (ny < 0.8) out.lerp(rock, Math.min(1, (0.8 - ny) * 6));
    if (theme.snowAbove && y > theme.snowAbove + (k - 0.5) * 120 && ny > 0.7) out.copy(snow);
    if (theme.lake && y < ground.water + 1.6) out.copy(sand);
  }, l.sun, l.light, l.shade);
  // Skirts take the colour of neighbouring ground rather than their own steep angle.
  const col = g.getAttribute('color').array as Float32Array;
  for (let i = surface; i < col.length; i += 3) { col[i] = col[0]; col[i + 1] = col[1]; col[i + 2] = col[2]; }
  g.computeBoundingSphere();
  return g;
}

export function placeProps(ground: Ground, tx: number, tz: number): Prop[] {
  const { theme, seed } = ground.route.def;
  const out: Prop[] = [];
  if (theme.land === 'toscana') { toscana(ground, tx, tz, out); return out; }
  if (theme.land === 'alpi') { alpi(ground, tx, tz, out); return out; }
  for (let k = 0; k < 95; k++) {
    const x = (tx + hash(k, tx * 31 + tz, seed + 1)) * TILE;
    const z = (tz + hash(k, tx * 17 - tz, seed + 2)) * TILE;
    const n = ground.route.nearest(x, z);
    if (n && n.dist < 9) continue;
    const roll = hash(k, tx + tz * 53, seed + 3);
    const wood = fbm(x / 130, z / 130, seed + 40);
    const y = ground.height(x, z);
    if (theme.lake && y < ground.water + 1.8) continue;
    const high = theme.snowAbove ? Math.min(1, Math.max(0, (theme.snowAbove - y) / 160)) : 1;
    const s = 0.75 + hash(k, tz - tx, seed + 4) * 0.7;
    const base = { x, y: y - 0.25, z, r: hash(k, tx, seed + 5) * Math.PI * 2, tint: 0.85 + hash(k, tz, seed + 6) * 0.3 };
    if (roll < 0.05) out.push({ ...base, kind: 'rock', s: s * 1.4 });
    else if (wood > 0.46 && roll < 0.05 + theme.pines * high) out.push({ ...base, kind: 'pine', s: s * 1.25 });
    else if (wood > 0.4 && roll > 1 - theme.trees * high) out.push({ ...base, kind: 'tree', s });
    else if (wood < 0.4 && roll > 0.965 && high === 1 && n && n.dist > 22) out.push({ ...base, y: y - 0.6, kind: 'house', s: 1 });
  }
  // Grass tufts beside the road: cheap, close to the camera, and the main sense of speed.
  for (const p of ground.route.along(3.5)) {
    if (Math.floor(p.x / TILE) !== tx || Math.floor(p.z / TILE) !== tz) continue;
    for (const side of [-1, 1]) {
      const a = hash(p.i, side, seed + 8); const b = hash(p.i, side, seed + 9);
      if (a < 0.3) continue;
      const off = side * (6.9 + b * b * 13);
      const x = p.x + Math.cos(p.heading) * off; const z = p.z - Math.sin(p.heading) * off;
      if (ground.route.forks.length && ground.route.nearest(x, z)!.dist < 6.3) continue; // on the other road
      const y = ground.height(x, z);
      if (theme.snowAbove && y > theme.snowAbove - 60) continue;
      out.push({ kind: 'tuft', x, y: y - 0.05, z, s: 0.6 + a * 0.8, r: b * 6, tint: 0.8 + a * 0.35 });
    }
  }
  return out;
}

export const tinted = (g: BufferGeometry, hex: string, l: Light) => { const c = new Color(hex); return bake(g, (_x, _y, _z, _n, o) => o.copy(c), l.sun, l.light, l.shade); };
export function propGeometry(kind: PropKind, l: Light): BufferGeometry {
  const italian = italianGeometry(kind, l);
  if (italian) return italian;
  const parts: BufferGeometry[] = [];
  if (kind === 'pine') {
    parts.push(tinted(new CylinderGeometry(0.16, 0.24, 1.6, 5, 1, true).translate(0, 0.8, 0), '#6a4f3a', l));
    parts.push(tinted(new ConeGeometry(1.7, 3, 7, 1, true).translate(0, 2.7, 0), '#3f6b45', l));
    parts.push(tinted(new ConeGeometry(1.3, 2.7, 7, 1, true).translate(0, 4.3, 0), '#48774a', l));
    parts.push(tinted(new ConeGeometry(0.85, 2.3, 7, 1, true).translate(0, 5.8, 0), '#548552', l));
  } else if (kind === 'tree') {
    parts.push(tinted(new CylinderGeometry(0.15, 0.26, 2.4, 5, 1, true).translate(0, 1.2, 0), '#75583f', l));
    parts.push(tinted(new IcosahedronGeometry(1.65, 1).scale(1, 0.9, 1).translate(0.1, 3.5, 0), '#6f9a45', l));
    parts.push(tinted(new IcosahedronGeometry(1.1, 0).translate(-0.9, 2.8, 0.5), '#5f8c3f', l));
  } else if (kind === 'tuft') {
    for (const [x, z, h, t] of [[0, 0, 0.75, 0], [0.28, 0.12, 0.5, 0.3], [-0.24, 0.16, 0.55, -0.3], [0.06, -0.26, 0.45, 0.1]]) {
      parts.push(tinted(new ConeGeometry(0.17, h, 3, 1, true).translate(0, h / 2, 0).rotateZ(-t).translate(x, 0, z), '#8fae52', l));
    }
  } else if (kind === 'rock') {
    parts.push(tinted(new IcosahedronGeometry(0.8, 0).scale(1.2, 0.7, 0.95).translate(0, 0.35, 0), '#9a9890', l));
  } else {
    parts.push(tinted(new BoxGeometry(7, 4.2, 5.4).translate(0, 2.1, 0), '#ece2cf', l));
    parts.push(tinted(new ConeGeometry(5.6, 2.6, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 0.8).translate(0, 5.4, 0), '#a8553f', l));
    parts.push(tinted(new BoxGeometry(1, 1.9, 0.1).translate(0.8, 0.95, 2.72), '#54433a', l));
    for (const x of [-2.2, 2.6]) parts.push(tinted(new BoxGeometry(1.1, 1.1, 0.1).translate(x, 2.3, 2.72), '#4e6675', l));
  }
  return mergeGeometries(parts);
}

/** One stretch of road: verge, tarmac, edge lines, centre dashes and marker posts. */
export function buildRoad(route: Route, from: number, to: number, l: Light): BufferGeometry {
  const pos: number[] = [];
  const colours: string[] = [];
  let on: Fork | null = null;
  const at = (d: number, off: number, y: number): [number, number, number] => {
    const p = route.at(d, on);
    return [p.x + Math.cos(p.heading) * off, route.height(d, on) + y, p.z - Math.sin(p.heading) * off];
  };
  const strip = (d0: number, d1: number, a: number, b: number, ya: number, yb: number, c: string) => {
    const p = at(d0, a, ya); const q = at(d0, b, yb); const r = at(d1, a, ya); const s = at(d1, b, yb);
    pos.push(...p, ...q, ...r, ...q, ...s, ...r);
    colours.push(c, c);
  };
  // Positive offsets are left of centre. Where two roads overlap, the lines between them are left out.
  const verge = route.def.theme.verge ?? '#a59c82';
  const lay = (a: number, b: number, noLeft: (d: number) => boolean, noRight: (d: number) => boolean, y = 0) => { for (let d = a; d < b; d += 5) {
    const e = Math.min(b, d + 5);
    if (!noLeft(d)) strip(d, e, 6.4, ROAD_HALF, -0.75, 0, verge);
    if (!noRight(d)) strip(d, e, -ROAD_HALF, -6.4, 0, -0.75, verge);
    strip(d, e, ROAD_HALF, -ROAD_HALF, y, y, '#62676d');
    if (!noLeft(d)) strip(d, e, ROAD_HALF - 0.2, ROAD_HALF - 0.34, 0.015, 0.015, '#f2f2ec');
    if (!noRight(d)) strip(d, e, -ROAD_HALF + 0.34, -ROAD_HALF + 0.2, 0.015, 0.015, '#f2f2ec');
    if (Math.round(d / 5) % 3 === 0 && (!y || !(noLeft(d) || noRight(d)))) strip(d, d + 4, 0.07, -0.07, 0.015, 0.015, '#f2f2ec');
  } };
  const lap = Math.floor(from / route.length) * route.length;
  const forks = route.forks.flatMap((f) => [0, route.length].map((k) => ({ f, a: Math.max(from, lap + k + f.from), b: Math.min(to, lap + k + f.to) }))).filter((x) => x.b > x.a);
  const shared = (d: number, f: Fork) => route.along01(d + 2, f) >= 0 && route.gap(d + 2, f) < ROAD_HALF * 2;
  const near = (side: number) => (d: number) => forks.some(({ f }) => f.side === side && shared(d, f));
  lay(from, to, near(-1), near(1));
  for (const { f, a, b } of forks) {
    on = f;
    const inner = (d: number) => shared(d, f);
    // The fork's surface sits a touch lower until it is clear of the main road, so the two never flicker.
    lay(a, b, f.side === 1 ? inner : () => false, f.side === -1 ? inner : () => false, -0.012);
  }
  on = null;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const c = new Color();
  let face = 0;
  bake(g, (_x, _y, _z, _n, o) => { o.copy(c.set(colours[Math.floor(face++)])); }, l.sun, l.light, l.shade);
  const posts: BufferGeometry[] = [];
  const clear = (d: number, side: number) => { const [x, , z] = at(d, side, 0); const c = route.at(d, on ? null : route.forks.find((f) => route.along01(d, f) >= 0)); return Math.hypot(x - c.x, z - c.z) > ROAD_HALF + 0.8; };
  for (const { a, b, f } of [{ a: from, b: to, f: null }, ...forks]) for (let d = Math.ceil(a / 50) * 50; d < b; d += 50) for (const side of [5.2, -5.2]) {
    on = f;
    if (!clear(d, side)) continue;
    const [x, y, z] = at(d, side, -0.4);
    posts.push(tinted(new BoxGeometry(0.12, 1.1, 0.12).translate(x, y + 0.55, z), '#f6f6f2', l));
    posts.push(tinted(new BoxGeometry(0.13, 0.16, 0.13).translate(x, y + 0.92, z), '#c8443a', l));
  }
  const out = posts.length ? mergeGeometries([g, ...posts]) : g;
  out.computeBoundingSphere();
  return out;
}

export function buildArch(route: Route, l: Light): BufferGeometry {
  const p = route.at(0);
  const parts = [
    tinted(new BoxGeometry(0.7, 6.4, 0.7).translate(5.4, 3, 0), '#f5c400', l),
    tinted(new BoxGeometry(0.7, 6.4, 0.7).translate(-5.4, 3, 0), '#f5c400', l),
    tinted(new BoxGeometry(11.5, 1.5, 0.75).translate(0, 6.6, 0), '#22282d', l),
  ];
  for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) parts.push(tinted(new BoxGeometry(0.6, 0.02, 0.6).translate(-3.3 + i * 0.6, 0.03, -0.3 + j * 0.6), '#f6f6f2', l));
  return mergeGeometries(parts).rotateY(p.heading).translate(p.x, route.height(0), p.z);
}
