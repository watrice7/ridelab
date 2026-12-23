import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, hash } from './noise';
import type { Route } from './route';
import { bake, tinted, type Ground, type Light, type Prop, type PropKind, TILE } from './scenery';

/* Two Italian landscapes: farmed hills with villages on top, and a green valley between pale peaks. */

export type FieldKind = 'wheat' | 'vine' | 'sunflower' | 'olive' | 'hay' | 'plough' | 'pasture';
const FIELDS: [FieldKind, number, string][] = [['wheat', 0.2, '#e3bd5c'], ['vine', 0.4, '#a39a5a'], ['sunflower', 0.55, '#8f9c42'], ['olive', 0.7, '#b3b070'], ['hay', 0.8, '#e2cf8c'], ['plough', 0.87, '#b98a60'], ['pasture', 1, '#94b05c']];
const FIELD_M = 105;
export interface Field { kind: FieldKind; colour: string; i: number; j: number; x: number; z: number; turn: number; edge: number }

/** Fields are cells round scattered points, so the land reads as a patchwork with crooked hedges. */
export function field(x: number, z: number, seed: number): Field {
  const ci = Math.floor(x / FIELD_M); const cj = Math.floor(z / FIELD_M);
  let a = Infinity; let b = Infinity; let bi = 0; let bj = 0; let bx = 0; let bz = 0;
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    const px = (i + 0.12 + 0.76 * hash(i, j, seed + 61)) * FIELD_M; const pz = (j + 0.12 + 0.76 * hash(i, j, seed + 62)) * FIELD_M;
    const d = Math.hypot(px - x, pz - z);
    if (d < a) { b = a; a = d; bi = i; bj = j; bx = px; bz = pz; } else if (d < b) b = d;
  }
  const roll = hash(bi, bj, seed + 63);
  const [kind, , colour] = FIELDS.find((f) => roll < f[1]) ?? FIELDS[6];
  return { kind, colour, i: bi, j: bj, x: bx, z: bz, turn: hash(bi, bj, seed + 64) * Math.PI, edge: (b - a) / 2 };
}

/** Villages stand on their own hills, well away from every part of the road. */
export interface Landmark { x: number; z: number; rise: number; radius: number; kind: 'borgo' | 'church' }
export function landmarks(route: Route): Landmark[] {
  const { land } = route.def.theme;
  const out: Landmark[] = [];
  const spots: [number, number][] = land === 'toscana' ? [[0.07, 1], [0.27, -1], [0.47, 1], [0.66, -1], [0.86, 1]] : land === 'alpi' ? [[0.1, 1], [0.36, -1], [0.62, 1], [0.84, -1]] : [];
  const far = land === 'toscana' ? 215 : 78;
  for (const [at, side] of spots) for (const s of [side, -side]) {
    const p = route.at(at * route.length);
    const x = p.x + Math.cos(p.heading) * far * s; const z = p.z - Math.sin(p.heading) * far * s;
    let near = Infinity;
    for (let i = 0; i < route.coarse.length; i += 3) near = Math.min(near, Math.hypot(route.coarse[i] - x, route.coarse[i + 1] - z));
    if (near < far * 0.8) continue;
    out.push(land === 'toscana' ? { x, z, rise: 42, radius: 165, kind: 'borgo' } : { x, z, rise: 4, radius: 60, kind: 'church' });
    break;
  }
  return out;
}

/** Everything growing or standing on one tile of farmland. */
export function toscana(ground: Ground, tx: number, tz: number, out: Prop[]) {
  const { seed, theme } = ground.route.def;
  const sunward = Math.atan2(theme.sun[0], theme.sun[2]);
  const inside = (x: number, z: number) => Math.floor(x / TILE) === tx && Math.floor(z / TILE) === tz;
  const put = (kind: PropKind, x: number, z: number, s: number, r: number, sink = 0.15) => out.push({ kind, x, y: ground.height(x, z) - sink, z, s, r, tint: 0.88 + hash(x * 7, z * 7, seed) * 0.24 });
  const road = (x: number, z: number) => ground.route.nearest(x, z)?.dist ?? Infinity;
  // Crops in rows, following each field's own direction.
  const rows: Partial<Record<FieldKind, { along: number; across: number; reach: number; kind: PropKind }>> = {
    vine: { along: 4.8, across: 4.2, reach: 125, kind: 'vine' }, sunflower: { along: 2.3, across: 2.5, reach: 38, kind: 'sunflower' },
    olive: { along: 9.5, across: 9.5, reach: 240, kind: 'olive' }, wheat: { along: 5, across: 1.7, reach: 62, kind: 'wheat' }, hay: { along: 21, across: 17, reach: 200, kind: 'bale' },
  };
  const from = (t: number) => Math.floor((t * TILE) / FIELD_M) - 1; const to = (t: number) => Math.floor(((t + 1) * TILE) / FIELD_M) + 1;
  for (let i = from(tx); i <= to(tx); i++) for (let j = from(tz); j <= to(tz); j++) {
    const cx = (i + 0.12 + 0.76 * hash(i, j, seed + 61)) * FIELD_M; const cz = (j + 0.12 + 0.76 * hash(i, j, seed + 62)) * FIELD_M;
    const f = field(cx, cz, seed); const row = rows[f.kind];
    if (!row) continue;
    const c = Math.cos(f.turn); const s = Math.sin(f.turn); const R = 84;
    for (let u = -R; u < R; u += row.along) for (let v = -R; v < R; v += row.across) {
      const k = hash(u * 10, v * 10, seed + i * 7 + j);
      const x = cx + u * c + v * s; const z = cz - u * s + v * c;
      if (!inside(x, z)) continue;
      const away = ground.away(x, z);
      if (away > row.reach + 60) continue;
      const near = road(x, z);
      if (near < 10 || (near === Infinity ? away > row.reach : near > row.reach)) continue;
      if (f.kind === 'hay' && k < 0.62) continue;
      if (f.kind === 'olive' && k < 0.12) continue;
      const g = field(x, z, seed);
      if (g.i !== f.i || g.j !== f.j || g.edge < 3.5) continue;
      if (row.kind === 'olive') put('olive', x + (k - 0.5) * 2, z + (0.5 - k) * 2, 0.8 + k * 0.45, k * 6);
      else put(row.kind, x, z, 0.9 + k * 0.22, row.kind === 'sunflower' ? sunward + (k - 0.5) * 0.5 : row.kind === 'bale' ? k * 6 : f.turn);
    }
  }
  // Farmhouses with a stand of cypresses, trees in the hedges, and stones.
  for (let k = 0; k < 90; k++) {
    const x = (tx + hash(k, tx * 31 + tz, seed + 1)) * TILE; const z = (tz + hash(k, tx * 17 - tz, seed + 2)) * TILE;
    const roll = hash(k, tx + tz * 53, seed + 3); const near = road(x, z); const f = field(x, z, seed);
    if (near < 10) continue;
    if (k < 3 && roll > 0.35 && near > 26 && ground.away(x, z) < 330) {
      const turn = roll * 6; put('farm', x, z, 1, turn, 0.7);
      for (let n = 0; n < 5; n++) { const a = turn + 0.5 + n * 0.32; put('cypress', x + Math.cos(a) * 14, z + Math.sin(a) * 14, 0.8 + hash(n, k, seed) * 0.5, n); }
    } else if (f.edge < 5) put(roll < 0.45 ? 'cypress' : 'tree', x, z, 0.75 + roll * 0.5, roll * 6);
    else if (f.kind === 'pasture' && roll < 0.25) put('tree', x, z, 0.8 + roll, roll * 9);
    else if (f.kind === 'plough' && roll < 0.1) put('rock', x, z, 0.7, roll * 9);
  }
  // Avenues of cypresses, and poppies on the verge.
  for (const p of ground.route.along(3)) {
    if (!inside(p.x, p.z)) continue;
    const avenue = fbm(p.i / 90, 3, seed + 70) > 0.55;
    for (const side of [-1, 1]) {
      const place = (off: number): [number, number] => [p.x + Math.cos(p.heading) * off * side, p.z - Math.sin(p.heading) * off * side];
      const a = hash(p.i, side, seed + 8); const b = hash(p.i, side, seed + 9);
      if (avenue && p.i % 4 === 0) { const [x, z] = place(9.2); if (road(x, z) > 8) put('cypress', x, z, 1.05 + a * 0.35, a * 6); }
      const [x, z] = place(6.8 + b * b * 9);
      if (road(x, z) < 6.3) continue;
      if (fbm(p.i / 26, side * 5, seed + 71) > 0.52) { if (a > 0.25) put('poppy', x, z, 0.7 + b * 0.6, b * 6, 0.05); } else if (a > 0.45) put('tuft', x, z, 0.5 + a * 0.6, b * 6, 0.05);
    }
  }
}

/** Meadows, chalets and grazing cows on the valley floor, with woods above. */
export function alpi(ground: Ground, tx: number, tz: number, out: Prop[]) {
  const { seed, theme } = ground.route.def;
  const put = (kind: PropKind, x: number, y: number, z: number, s: number, r: number) => out.push({ kind, x, y, z, s, r, tint: 0.86 + hash(x * 7, z * 7, seed) * 0.28 });
  for (let k = 0; k < 130; k++) {
    const x = (tx + hash(k, tx * 31 + tz, seed + 1)) * TILE; const z = (tz + hash(k, tx * 17 - tz, seed + 2)) * TILE;
    const near = ground.route.nearest(x, z)?.dist ?? Infinity;
    if (near < 9.5) continue;
    const roll = hash(k, tx + tz * 53, seed + 3); const y = ground.height(x, z);
    const slope = Math.hypot(ground.height(x + 4, z) - y, ground.height(x, z + 4) - y) / 4;
    const away = ground.away(x, z); const wood = fbm(x / 130, z / 130, seed + 40) + Math.min(0.25, Math.max(0, away - 90) / 700);
    const high = theme.snowAbove ? Math.min(1, Math.max(0, (theme.snowAbove - y) / 160)) : 1;
    if (roll < 0.05 + (slope > 0.6 ? 0.1 : 0)) put('rock', x, y - 0.3, z, 1 + roll * 22, roll * 90);
    else if (wood > 0.5 && slope < 0.95 && roll < 0.95 * high) put('pine', x, y - 0.25, z, 0.95 + hash(k, tz, seed + 4) * 0.95, roll * 6);
    else if (wood < 0.47 && slope < 0.25 && high === 1) {
      if (roll > 0.955 && near > 20) put('chalet', x, y - 0.5, z, 1, roll * 60);
      else if (roll > 0.88) for (let n = 0; n < 3; n++) { const a = hash(k, n, seed + 6); const q = hash(k, n, seed + 7); const cx = x + (a - 0.5) * 18; const cz = z + (q - 0.5) * 18; if ((ground.route.nearest(cx, cz)?.dist ?? 99) > 11) put('cow', cx, ground.height(cx, cz) - 0.03, cz, 0.9 + a * 0.25, q * 6); }
      else if (roll < 0.09) put('tree', x, y - 0.2, z, 0.8 + roll * 5, roll * 60);
    }
  }
  for (const p of ground.route.along(3)) {
    if (Math.floor(p.x / TILE) !== tx || Math.floor(p.z / TILE) !== tz) continue;
    for (const side of [-1, 1]) for (let n = 0; n < 2; n++) {
      const a = hash(p.i, side + n * 3, seed + 8); const b = hash(p.i, side + n * 3, seed + 9);
      const off = side * (6.9 + b * b * 17);
      const x = p.x + Math.cos(p.heading) * off; const z = p.z - Math.sin(p.heading) * off;
      if (a < 0.25 || (ground.route.nearest(x, z)?.dist ?? 9) < 6.3) continue;
      const y = ground.height(x, z);
      if (theme.snowAbove && y > theme.snowAbove - 60) continue;
      put(fbm(x / 22, z / 22, seed + 71) > 0.47 ? 'flower' : 'tuft', x, y - 0.05, z, 0.55 + a * 0.6, b * 6);
    }
  }
}

const roof = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, l: Light) => {
  // A plain gable: two slopes and the triangles at the ends, with the ridge along x.
  const [a, b, e] = [w / 2, h, d / 2]; const v = [[-a, 0, e], [a, 0, e], [a, b, 0], [-a, b, 0], [-a, 0, -e], [a, 0, -e]];
  const f = [[0, 1, 2], [0, 2, 3], [5, 4, 3], [5, 3, 2], [1, 5, 2], [4, 0, 3]]; const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(f.flat().flatMap((i) => v[i])), 3));
  return tinted(g.translate(x, y, z), c, l);
};
const block = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, l: Light) => tinted(new BoxGeometry(w, h, d).translate(x, y + h / 2, z), c, l);

export function italianGeometry(kind: PropKind, l: Light): BufferGeometry | null {
  const p: BufferGeometry[] = [];
  if (kind === 'cypress') {
    p.push(tinted(new CylinderGeometry(0.12, 0.16, 0.8, 3, 1, true).translate(0, 0.4, 0), '#6a5138', l));
    for (const [r1, r0, from, to, c] of [[0.7, 0.42, 0.6, 2.5, '#44663a'], [0.46, 0.7, 2.5, 5.7, '#4c6f3e'], [0, 0.46, 5.7, 8.3, '#567a44']] as const) p.push(tinted(new CylinderGeometry(r1, r0, to - from, 6, 1, true).translate(0, (from + to) / 2, 0), c, l));
  } else if (kind === 'olive') {
    p.push(tinted(new CylinderGeometry(0.14, 0.26, 1.5, 5, 1, true).rotateZ(0.15).translate(0, 0.75, 0), '#7d6b54', l));
    p.push(tinted(new IcosahedronGeometry(1.25, 0).scale(1.15, 0.8, 1).translate(0.25, 2.1, 0), '#aab88c', l), tinted(new IcosahedronGeometry(0.95, 0).translate(-0.75, 1.9, 0.3), '#98a87c', l));
  } else if (kind === 'vine') {
    p.push(tinted(new CylinderGeometry(0.52, 0.42, 4.4, 5).rotateZ(Math.PI / 2).scale(1, 1, 0.75).translate(0, 1.15, 0), '#6d8f3c', l));
    p.push(tinted(new ConeGeometry(0.5, 0.75, 4, 1, true).translate(0.9, 1.85, 0), '#8bac4b', l), tinted(new CylinderGeometry(0.06, 0.06, 2, 3, 1, true).translate(-2.3, 1, 0), '#8d7558', l));
  } else if (kind === 'sunflower') {
    for (const [x, z, h] of [[-0.75, 0.1, 1.5], [0, -0.15, 1.75], [0.75, 0.12, 1.6]]) {
      p.push(tinted(new CylinderGeometry(0.03, 0.04, h, 3, 1, true).translate(x, h / 2, z), '#6f9040', l), tinted(new ConeGeometry(0.42, 0.75, 4, 1, true).rotateX(Math.PI).translate(x, 0.75, z), '#6c9440', l));
      p.push(tinted(new ConeGeometry(0.32, 0.12, 6).rotateX(-Math.PI / 2 + 0.25).translate(x, h, z + 0.08), '#ffc61a', l), tinted(new ConeGeometry(0.14, 0.1, 5, 1, true).rotateX(Math.PI / 2 - 0.25).translate(x, h, z + 0.17), '#6b4423', l));
    }
  } else if (kind === 'wheat') {
    // One long tuft of standing corn: rows of these close up into a field.
    const v = (x: number, y: number, z: number) => [x, y, z]; const f: number[] = [];
    for (let i = 0; i < 4; i++) { const x = -2.5 + i * 1.25; const e = x + 1.25; const y = [0.95, 1.12, 0.9, 1.08, 0.95]; const z = [0.1, -0.12, 0.14, -0.08, 0.1]; for (const s of [1, -1]) { const [a, b, c, d] = [v(x, 0, 0.78 * s), v(e, 0, 0.78 * s), v(e, y[i + 1], z[i + 1]), v(x, y[i], z[i])]; f.push(...(s > 0 ? [...a, ...b, ...c, ...a, ...c, ...d] : [...b, ...a, ...c, ...a, ...d, ...c])); } }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(f), 3)); p.push(tinted(g, '#e8bd55', { ...l, sun: new Vector3(0, 1, 0) })); // both sides alike, whichever way the row runs
  } else if (kind === 'poppy') {
    p.push(tinted(new ConeGeometry(0.3, 0.4, 4, 1, true).translate(0, 0.2, 0), '#8aa550', l));
    for (const [x, z, h] of [[0.12, 0.1, 0.5], [-0.24, 0.05, 0.42], [0.06, -0.26, 0.46], [0.34, -0.12, 0.38]]) p.push(tinted(new ConeGeometry(0.11, 0.1, 4).rotateX(Math.PI).translate(x, h, z), '#ea3a26', l));
  } else if (kind === 'flower') {
    p.push(tinted(new ConeGeometry(0.34, 0.36, 4, 1, true).translate(0, 0.18, 0), '#86b04f', l));
    for (const [x, z, h, c] of [[0.12, 0.1, 0.44, '#ffffff'], [-0.24, 0.05, 0.36, '#ffd34a'], [0.06, -0.26, 0.4, '#b58cf0'], [0.34, -0.1, 0.32, '#ffffff']] as const) p.push(tinted(new ConeGeometry(0.09, 0.08, 5).rotateX(Math.PI).translate(x, h, z), c, l));
  } else if (kind === 'bale') {
    p.push(tinted(new CylinderGeometry(0.75, 0.75, 1.3, 10).rotateZ(Math.PI / 2).translate(0, 0.78, 0), '#e8c873', l));
  } else if (kind === 'farm') {
    p.push(block(12, 5.6, 7, 0, 0, 0, '#e2c596', l), roof(13, 2, 8, 0, 5.6, 0, '#c26a45', l), block(6, 3.8, 5.5, 8.4, 0, 0.8, '#d5b382', l), roof(6.8, 1.6, 6.5, 8.4, 3.8, 0.8, '#b85f3e', l));
    p.push(block(3.8, 9, 3.8, -4.6, 0, -3, '#e8cfa6', l), tinted(new ConeGeometry(3.2, 1.5, 4, 1, true).rotateY(Math.PI / 4).translate(-4.6, 9.75, -3), '#c26a45', l));
    for (const x of [-4, 0, 4]) p.push(block(1, 1.4, 0.12, x, 3.4, 3.52, '#5d7a62', l));
    p.push(block(1.5, 2.3, 0.12, 0, 0, 3.52, '#6b4a33', l)); for (const x of [-4, 4]) p.push(block(1, 1.4, 0.12, x, 0.9, 3.52, '#5d7a62', l));
  } else if (kind === 'chalet') {
    p.push(block(9, 2.6, 7.4, 0, 0, 0, '#f1eadc', l), block(9.2, 2.6, 7.6, 0, 2.6, 0, '#8a5c39', l), roof(10.6, 3, 10.4, 0, 5.1, 0, '#6d5748', l), block(9.4, 0.35, 1.2, 0, 2.5, 4.2, '#6e4528', l), block(9.4, 0.4, 0.14, 0, 3.1, 4.75, '#d8432f', l));
    for (const x of [-2.8, 0, 2.8]) p.push(block(1.1, 1.1, 0.1, x, 3.5, 3.82, '#f7e7b0', l), block(1.1, 1.1, 0.1, x, 0.9, 3.72, '#54616b', l));
  } else if (kind === 'cow') {
    p.push(block(0.62, 0.72, 1.6, 0, 0.72, 0, '#b98a60', l), block(0.64, 0.34, 0.5, 0, 1.08, -0.2, '#f3ece0', l), block(0.34, 0.42, 0.55, 0, 1.12, 1, '#b98a60', l), block(0.36, 0.2, 0.2, 0, 1.12, 1.25, '#f3ece0', l));
    for (const x of [-0.2, 0.2]) for (const z of [-0.62, 0.62]) p.push(block(0.15, 0.75, 0.15, x, 0, z, '#a07550', l));
  } else return null;
  return mergeGeometries(p);
}

/** A walled village round its bell tower, or an alpine church with a few houses. */
export function landmarkGeometry(m: Landmark, y: number, l: Light, seed: number): BufferGeometry {
  const p: BufferGeometry[] = [];
  const walls = ['#ecd5aa', '#e0bd8c', '#f3e2c0', '#d9ae80', '#e9c9a0'];
  if (m.kind === 'borgo') {
    p.push(tinted(new CylinderGeometry(33, 34.5, 9, 20, 1, true).translate(0, -1.5, 0), '#cdb089', l));
    p.push(tinted(new CylinderGeometry(33, 33, 0.5, 20).translate(0, 2.8, 0), '#d9c6a0', l));
    for (const [n, r, up] of [[13, 25, 2.5], [8, 14.5, 4.5]]) for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r; const k = hash(i, r, seed); const w = 6.5 + k * 3; const h = 7 + hash(r, i, seed) * 5 + up; const d = 7;
      const g = mergeGeometries([block(w, h, d, 0, 0, 0, walls[(i + r) % 5 | 0], l), roof(w + 0.8, 2, d + 1, 0, h, 0, i % 3 ? '#c76f49' : '#b5603f', l), ...[0.35, 0.68].flatMap((f) => [-1.7, 1.7].map((x) => block(0.9, 1.3, 0.1, x, h * f, d / 2 + 0.03, '#665647', l)))]);
      p.push(g.rotateY(-a + Math.PI / 2).translate(Math.cos(a) * r, 2.8, Math.sin(a) * r));
    }
    p.push(block(5.6, 32, 5.6, 0, 2.8, 0, '#e2c297', l), block(6.6, 1, 6.6, 0, 30, 0, '#d0ab7c', l), tinted(new ConeGeometry(4.6, 6.5, 4, 1, true).rotateY(Math.PI / 4).translate(0, 38, 0), '#c76f49', l));
    for (const [x, z, w, d] of [[0, 2.85, 1.8, 0.1], [0, -2.85, 1.8, 0.1], [2.85, 0, 0.1, 1.8], [-2.85, 0, 0.1, 1.8]]) p.push(block(w, 3.6, d, x, 25, z, '#4f4238', l));
    for (let i = 0; i < 14; i++) { const a = i * 0.45 + 0.2; const k = hash(i, 5, seed); p.push(tinted(new ConeGeometry(1.6, 9 + k * 6, 6, 1, true).translate(Math.cos(a) * (38 + k * 9), 1, Math.sin(a) * (38 + k * 9)), '#476a3d', l)); }
  } else {
    p.push(block(8, 7, 15, 0, 0, 0, '#f6f1e6', l), roof(16, 5, 9.4, 0, 7, 0, '#6b5648', l).rotateY(Math.PI / 2), block(4.4, 20, 4.4, 0, 0, 9, '#f6f1e6', l), tinted(new ConeGeometry(3.4, 12, 8, 1, true).translate(0, 26, 9), '#a4553f', l));
    for (const [x, z] of [[0, 11.25], [2.25, 9], [-2.25, 9]]) p.push(block(x ? 0.1 : 1.3, 2.4, x ? 1.3 : 0.1, x, 15.5, z, '#5a4d44', l));
    for (const [x, z, r] of [[22, 6, 0.4], [-20, -8, 1.8], [18, -20, 2.7], [-24, 16, 0.9]]) p.push(italianGeometry('chalet', l)!.rotateY(r).translate(x, 0, z));
  }
  return mergeGeometries(p).translate(m.x, y, m.z);
}

/** Far mountains as real, lit faces with snow on the tops, fading into the haze towards their feet. */
export function peaks(radius: number, height: number, seed: number, haze: Color, fade: number, l: Light): BufferGeometry {
  const N = 132; const ROWS = 6; const pos: number[] = [];
  const crest = (k: number) => {
    const a = ((k % N) / N) * 12;
    const big = 1 - Math.abs(fbm(a, 2, seed) * 2 - 1) * 1.5;
    return height * Math.max(0.22, big * 0.72 + hash(k % N, 9, seed) * 0.38);
  };
  const at = (k: number, r: number): [number, number, number] => {
    const t = r / (ROWS - 1); const h = crest(k); const a = ((k + (hash(k % N, r, seed + 2) - 0.5) * 0.7 * (r ? 1 : 0)) / N) * Math.PI * 2;
    // Leaning back as they rise gives the faces something to catch the light.
    const out = radius + t * height * 0.75 + (hash(k % N, r, seed + 4) - 0.5) * height * 0.34 * (r > 0 && r < ROWS - 1 ? 1 : 0.2);
    return [Math.cos(a) * out, -60 + (h + 60) * t ** 0.85, Math.sin(a) * out];
  };
  for (let k = 0; k < N; k++) for (let r = 0; r < ROWS - 1; r++) { const [a, b, c, d] = [at(k, r), at(k + 1, r), at(k, r + 1), at(k + 1, r + 1)]; if ((k + r) % 2) pos.push(...a, ...b, ...c, ...b, ...d, ...c); else pos.push(...a, ...b, ...d, ...a, ...d, ...c); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const pale = new Color('#d8c8bb'); const rose = new Color('#c9aa9c'); const green = new Color('#76905f'); const snow = new Color('#ffffff');
  const ys: number[] = [];
  bake(g, (x, y, z, ny, o) => { ys.push(y); const n = hash(x, z, seed); o.copy(pale).lerp(rose, n * 0.8); if (y < height * 0.2) o.lerp(green, 0.75); else if (y > height * 0.5 && ny > 0.36 - n * 0.2) o.copy(snow); }, l.sun, l.light, l.shade);
  const c = g.getAttribute('color'); const mix = new Color();
  for (let i = 0; i < c.count; i++) { const y = g.getAttribute('position').getY(i); mix.setRGB(c.getX(i), c.getY(i), c.getZ(i)).lerp(haze, Math.min(1, fade + (1 - fade) * Math.max(0, 1 - y / (height * 0.42)) ** 1.5)); c.setXYZ(i, mix.r, mix.g, mix.b); }
  return g;
}

/** Soft rolling skyline in one hazy colour. */
export function ridge(radius: number, low: number, high: number, seed: number): BufferGeometry {
  const N = 150; const pos: number[] = [];
  const top = (k: number) => { const a = (k / N) * Math.PI * 2; return low + (high - low) * Math.max(0, fbm(Math.cos(a) * 3.4 + 9, Math.sin(a) * 3.4 + 9, seed) * 1.7 - 0.35); };
  const v = (k: number, y: number) => { const a = (k / N) * Math.PI * 2; return [Math.cos(a) * radius, y, Math.sin(a) * radius]; };
  for (let k = 0; k < N; k++) pos.push(...v(k, -400), ...v(k + 1, -400), ...v(k, top(k)), ...v(k + 1, -400), ...v(k + 1, top(k + 1)), ...v(k, top(k)));
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  return g;
}
