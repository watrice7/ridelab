import { BufferAttribute, BufferGeometry, Color } from 'three';
import { LAYERS, type SignArt } from './cityArt';
import { city, KERB, NX, NZ, TARMAC, type District, type Street } from './city';
import { hash } from './noise';

/** One box, person, lamp or car standing in the city. `y` is its base. */
export interface Spot { x: number; y: number; z: number; r: number; sx: number; sy: number; sz: number; colour?: string }
export interface Tower extends Spot { layer: number; seed: number; from: number; shop: number }
export interface Board extends Spot { art: SignArt }
export interface Glow { x: number; y: number; z: number; size: number; colour: string }
export interface Built { towers: Tower[]; boxes: Spot[]; boards: Board[]; glows: Glow[]; lamps: Spot[]; people: Spot[]; parked: Spot[]; lanterns: Spot[] }

const TINTS: Record<District, string[]> = {
  market: ['#ffffff', '#ffd9d2', '#d6e3ff', '#ffe9c4', '#e3d2ff'], old: ['#ffe4d0', '#ffd2c2', '#f2e6d8', '#ffeccf'],
  finance: ['#d8e6ff', '#cfd8ff', '#e6e9ff', '#c8f0ff'], docks: ['#dfe4f0', '#f0d8c8', '#cfe0e0'],
};
const PAINT = ['#b5394f', '#2f8f8a', '#c9892e', '#3d5fa8', '#7a4a9c', '#4f8f4a'];
const COATS = ['#8a3b4b', '#3a5a86', '#c79a3c', '#4f7a5e', '#d8d3dc', '#5b4a7a', '#2f3446'];
const CARS = ['#c9b24a', '#8c2f3a', '#39517d', '#d9dbe2', '#2d323e', '#3f7d74'];

/** Put up the whole city. The same every time. */
export function build(across: SignArt[], down: SignArt[]): Built {
  const b: Built = { towers: [], boxes: [], boards: [], glows: [], lamps: [], people: [], parked: [], lanterns: [] };
  let n = 0;
  const rnd = () => hash(n++, 7, 1234);
  const some = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];

  /** A row of buildings facing a street. `out` is the way they face, `along` the way the row runs. */
  const row = (ox: number, oz: number, along: [number, number], out: [number, number], length: number, depth: number, height: (m: number) => number, d: District) => {
    const widths: number[] = [];
    let sum = 0;
    while (sum < length - 8) { const w = 3.2 * (d === 'docks' ? 6 + Math.floor(rnd() * 4) : d === 'finance' ? 5 + Math.floor(rnd() * 5) : 3 + Math.floor(rnd() * 4)); widths.push(w); sum += w; }
    let m = 0;
    for (const w0 of widths) {
      const w = (w0 / sum) * length;
      const mid = m + w / 2; m += w;
      const base = Math.max(height(mid - w / 2), height(mid), height(mid + w / 2));
      const low = Math.min(height(mid - w / 2), height(mid + w / 2)) - 3;
      const floors = d === 'docks' ? 2 + Math.floor(rnd() * 3) : d === 'finance' ? 9 + Math.floor(rnd() ** 1.5 * 26) : d === 'old' ? 3 + Math.floor(rnd() * 4) : 4 + Math.floor(rnd() * 8);
      const top = base + 4.2 + floors * 3.4;
      const x = ox + along[0] * mid - out[0] * (depth / 2); const z = oz + along[1] * mid - out[1] * (depth / 2);
      const wide = along[0] !== 0;
      const layer = d === 'docks' ? (rnd() < 0.7 ? LAYERS.shed : LAYERS.brick) : d === 'finance' ? (rnd() < 0.72 ? LAYERS.glass : LAYERS.flats) : d === 'old' ? (rnd() < 0.72 ? LAYERS.brick : LAYERS.flats) : (rnd() < 0.5 ? LAYERS.flats : LAYERS.brick);
      const shop = d === 'docks' ? 3 : d === 'finance' ? 1 : rnd() < 0.42 ? 0 : rnd() < 0.62 ? 1 : 2;
      b.towers.push({ x, y: low, z, r: 0, sx: wide ? w : depth, sy: top - low, sz: wide ? depth : w, layer, seed: Math.floor(rnd() * 64), from: base, shop, colour: some(TINTS[d]) });
      if (d === 'finance' && floors > 20) { const up = 14 + rnd() * 26; b.towers.push({ x, y: top - 1, z, r: 0, sx: (wide ? w : depth) * 0.6, sy: up, sz: (wide ? depth : w) * 0.6, layer, seed: Math.floor(rnd() * 64), from: top - 5.2, shop: -1, colour: '#d8e6ff' }); b.glows.push({ x, y: top + up + 1, z, size: 9, colour: '#ff3048' }); }
      // Roof clutter.
      for (let k = 0; k < (d === 'finance' ? 1 : 2); k++) { const s = 1.4 + rnd() * 2.6; b.boxes.push({ x: x + (rnd() - 0.5) * (wide ? w : depth) * 0.6, y: top, z: z + (rnd() - 0.5) * (wide ? depth : w) * 0.6, r: 0, sx: s, sy: 1 + rnd() * 2.6, sz: s, colour: some(['#565672', '#6b5a68', '#4a4a62']) }); }

      const face = (at: number, push: number): [number, number] => [ox + along[0] * at + out[0] * push, oz + along[1] * at + out[1] * push];
      const turn = Math.atan2(out[0], out[1]);
      if (shop === 0 || (shop === 1 && d !== 'finance')) {
        const [ax, az] = face(mid, 0.75); // awning
        b.boxes.push({ x: ax, y: base + 3.1, z: az, r: turn, sx: w * 0.86, sy: 0.24, sz: 1.5, colour: some(PAINT) });
      }
      if (d !== 'docks' && shop !== 2 && rnd() < (d === 'finance' ? 0.35 : 0.72)) {
        const art = some(across); const sw = Math.min(w * 0.82, 7.2);
        const [sx, sz] = face(mid, d === 'finance' ? 0.2 : 0.3);
        b.boards.push({ x: sx, y: base + 4.35, z: sz, r: turn, sx: sw, sy: sw / 4, sz: 1, art });
        b.glows.push({ x: sx + out[0] * 0.5, y: base + 4.35 + sw / 8, z: sz + out[1] * 0.5, size: sw * 1.7, colour: art.colour });
      }
      if (d !== 'docks' && rnd() < (d === 'market' ? 0.78 : d === 'finance' ? 0.3 : 0.36)) {
        const art = some(down); const h = Math.min(4.2 + rnd() * 4.5, floors * 3.4 - 1);
        const reach = h / 3 / 2 + 0.35;
        const [sx, sz] = face(mid + (rnd() - 0.5) * w * 0.6, reach);
        const y = base + 6.2 + rnd() * Math.max(0.1, Math.min(9, floors * 3.4 - h - 2.4));
        b.boards.push({ x: sx, y, z: sz, r: turn + Math.PI / 2, sx: h / 3, sy: h, sz: 1, art });
        b.glows.push({ x: sx, y: y + h / 2, z: sz, size: h * 1.5, colour: art.colour });
      }
    }
  };

  const heightOf = (i: number, j: number, dir: 0 | 3) => (m: number) => city.height({ i, j, dir }, m, false);
  for (let i = 0; i < NX - 1; i++) for (let j = 0; j < NZ - 1; j++) {
    const x0 = city.xs[i] + KERB; const x1 = city.xs[i + 1] - KERB; const z0 = city.zs[j] + KERB; const z1 = city.zs[j + 1] - KERB;
    const d = city.district(i + 0.5, j + 0.5); const D = 16;
    const south = heightOf(i, j, 3); const north = heightOf(i, j + 1, 3); const west = heightOf(i, j, 0); const east = heightOf(i + 1, j, 0);
    row(x0, z0, [1, 0], [0, -1], x1 - x0, D, (m) => south(m + KERB), d);
    row(x0, z1, [1, 0], [0, 1], x1 - x0, D, (m) => north(m + KERB), d);
    row(x0, z0 + D, [0, 1], [-1, 0], z1 - z0 - D * 2, D, (m) => west(m + KERB + D), d);
    row(x1, z0 + D, [0, 1], [1, 0], z1 - z0 - D * 2, D, (m) => east(m + KERB + D), d);
    const roof = Math.max(city.hs[i][j], city.hs[i + 1][j], city.hs[i][j + 1], city.hs[i + 1][j + 1]) + 6;
    b.towers.push({ x: (x0 + x1) / 2, y: -4, z: (z0 + z1) / 2, r: 0, sx: x1 - x0 - D * 2 + 1, sy: roof + 4, sz: z1 - z0 - D * 2 + 1, layer: LAYERS.shed, seed: 0, from: roof - 1, shop: -1, colour: '#8a8aa0' });
  }
  // The edge of town: buildings all the way round, except along the harbour.
  for (let j = 0; j < NZ - 1; j++) for (const i of [0, NX - 1]) { const o = i ? 1 : -1; const h = heightOf(i, j, 0); row(city.xs[i] + KERB * o, city.zs[j], [0, 1], [-o, 0], city.length({ i, j, dir: 0 }), 18, h, city.district(i, j + 0.5)); }
  for (let i = 0; i < NX - 1; i++) row(city.xs[i], city.zs[NZ - 1] + KERB, [1, 0], [0, -1], city.length({ i, j: NZ - 1, dir: 3 }), 18, heightOf(i, NZ - 1, 3), city.district(i + 0.5, NZ - 1));

  // Along the pavements.
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) for (const dir of [0, 3] as const) {
    const s: Street = { i, j, dir };
    if (!city.exists(s)) continue;
    const L = city.length(s); const kind = city.kind(s); const d = city.district(i, j);
    const put = (m: number, right: number) => { const p = city.at(s, m, right); return { x: p.x, z: p.z, y: city.height(s, m, false) + 0.16, r: p.heading }; };
    for (const side of [-1, 1]) {
      for (let m = side > 0 ? 24 : 36; m < L - 18; m += 25) {
        const p = put(m, side * 7.1);
        b.lamps.push({ ...p, r: p.r + (side > 0 ? 0 : Math.PI), sx: 1, sy: 1, sz: 1 });
        const q = put(m, side * 5.4);
        b.glows.push({ x: q.x, y: q.y + 5.75, z: q.z, size: 5.4, colour: d === 'finance' ? '#cfe4ff' : '#ffb869' });
      }
      for (let m = 16; m < L - 14; m += 5 + rnd() * (kind === 'market' ? 5 : d === 'docks' ? 40 : 15)) { const p = put(m, side * (7.9 + rnd() * 1.4)); const t = 0.92 + rnd() * 0.16; b.people.push({ ...p, r: rnd() * 6.3, sx: t, sy: t, sz: t, colour: some(COATS) }); }
      if (kind === 'street') for (let m = 22; m < L - 26; m += 6.4 + rnd() * 9) if (rnd() < 0.5) { const p = put(m, side * 4.95); b.parked.push({ ...p, y: p.y - 0.16, r: p.r + (side > 0 ? 0 : Math.PI), sx: 1, sy: 1, sz: 1, colour: some(CARS) }); }
      if (kind === 'market') for (let m = 20; m < L - 18; m += 8) { const p = put(m, side * 6.2); b.boxes.push({ ...p, sx: 1.7, sy: 0.95, sz: 3.2, colour: some(['#7a4f3a', '#5f4a56', '#4f5f5a']) }, { ...p, y: p.y + 2.25, sx: 2.6, sy: 0.14, sz: 3.8, colour: some(PAINT) }); for (const e of [-1.6, 1.6]) { const q = put(m + e, side * 5.3); b.boxes.push({ ...q, sx: 0.09, sy: 2.3, sz: 0.09, colour: '#3b3646' }); } b.glows.push({ x: p.x, y: p.y + 1.9, z: p.z, size: 4.6, colour: '#ffc46b' }); }
      else for (let m = 19; m < L - 18; m += 21 + rnd() * 26) { const p = put(m, side * 9.2); const v = rnd() < 0.4; b.boxes.push({ ...p, sx: 0.8, sy: v ? 1.9 : 1.05, sz: v ? 1.2 : 0.7, colour: v ? '#7fe0ff' : '#3f4a58' }); }
    }
    if (kind === 'market' || (d === 'market' && hash(i, j, 61 + dir) < 0.3)) for (let m = 24; m < L - 20; m += 14) for (let k = -3; k <= 3; k++) { const p = put(m, k * 2.7); b.lanterns.push({ ...p, y: p.y + 6.1 + k * k * 0.17, sx: 0.42, sy: 0.52, sz: 0.42 }); if (k % 2 === 0) b.glows.push({ x: p.x, y: p.y + 6.1 + k * k * 0.17, z: p.z, size: 3, colour: '#ff5436' }); }
  }
  return b;
}

/** Streets and junctions near one another, as one mesh. Each point carries [metres across, metres along, metres from the nearer end, kind]. */
export const GROUND = { road: 0, path: 1, junction: 2, market: 3, wall: 4, ramp: 5 } as const;
export function buildStreets(i0: number, j0: number, n: number): BufferGeometry {
  const pos: number[] = []; const info: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { for (const v of [a, b, c, a, c, d]) { pos.push(v[0], v[1], v[2]); info.push(v[3], v[4], v[5], v[6]); } };
  for (let i = i0; i < Math.min(NX, i0 + n); i++) for (let j = j0; j < Math.min(NZ, j0 + n); j++) {
    for (const dir of [0, 3] as const) {
      const s: Street = { i, j, dir };
      if (!city.exists(s)) continue;
      const L = city.length(s); const kind = city.kind(s);
      const level = kind !== 'ramp' && Math.abs(city.climb(s)) < 0.4;
      const cuts = level ? [KERB, L - KERB] : Array.from({ length: 15 }, (_, k) => KERB + ((L - KERB * 2) * k) / 14);
      const at = (m: number, right: number, up: number, k: number, deck: boolean) => { const p = city.at(s, m, right); return [p.x, city.height(s, m, deck) + up, p.z, right, m, Math.min(m, L - m), k]; };
      const tarmac = kind === 'market' ? GROUND.market : kind === 'ramp' ? GROUND.ramp : GROUND.road;
      const half = kind === 'ramp' ? 4.4 : TARMAC;
      for (let q = 0; q < cuts.length - 1; q++) {
        const [a, c] = [cuts[q], cuts[q + 1]];
        quad(at(a, half, 0, tarmac, true), at(c, half, 0, tarmac, true), at(c, -half, 0, tarmac, true), at(a, -half, 0, tarmac, true));
        for (const o of [-1, 1]) {
          const flip = (w: number[], x: number[], y: number[], z: number[]) => (o > 0 ? quad(w, x, y, z) : quad(z, y, x, w));
          flip(at(a, o * KERB, 0.16, GROUND.path, false), at(c, o * KERB, 0.16, GROUND.path, false), at(c, o * TARMAC, 0.16, GROUND.path, false), at(a, o * TARMAC, 0.16, GROUND.path, false));
          flip(at(a, o * TARMAC, 0.16, GROUND.wall, false), at(c, o * TARMAC, 0.16, GROUND.wall, false), at(c, o * TARMAC, -0.02, GROUND.wall, false), at(a, o * TARMAC, -0.02, GROUND.wall, false));
          if (kind === 'ramp') {
            // The deck's sides, a low rail, and the tarmac left beside it.
            const rail = (w: number[], x: number[], y: number[], z: number[]) => { quad(w, x, y, z); quad(z, y, x, w); };
            rail(at(a, o * half, 0.5, GROUND.wall, true), at(c, o * half, 0.5, GROUND.wall, true), at(c, o * half, -0.4, GROUND.wall, false), at(a, o * half, -0.4, GROUND.wall, false));
            flip(at(a, o * TARMAC, 0, GROUND.path, false), at(c, o * TARMAC, 0, GROUND.path, false), at(c, o * half, 0, GROUND.path, false), at(a, o * half, 0, GROUND.path, false));
          }
        }
      }
    }
    const x = city.xs[i]; const z = city.zs[j]; const y = city.hs[i][j];
    const patch = (x0: number, z0: number, x1: number, z1: number, up: number, k: number) => { const p = (px: number, pz: number) => [x + px, y + up, z + pz, px, pz, 0, k]; quad(p(x0, z0), p(x0, z1), p(x1, z1), p(x1, z0)); };
    patch(-KERB, -KERB, KERB, KERB, 0, GROUND.junction);
    for (const a of [-1, 1]) for (const c of [-1, 1]) patch(a > 0 ? TARMAC : -KERB, c > 0 ? TARMAC : -KERB, a > 0 ? KERB : -TARMAC, c > 0 ? KERB : -TARMAC, 0.16, GROUND.path);
    // Pavement across the side of a junction where no street leaves.
    if (i === 0) patch(-KERB, -TARMAC, -TARMAC, TARMAC, 0.16, GROUND.path);
    if (i === NX - 1) patch(TARMAC, -TARMAC, KERB, TARMAC, 0.16, GROUND.path);
    if (j === 0) patch(-TARMAC, -KERB, TARMAC, -TARMAC, 0.16, GROUND.path);
    if (j === NZ - 1) patch(-TARMAC, TARMAC, TARMAC, KERB, 0.16, GROUND.path);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('info', new BufferAttribute(new Float32Array(info), 4));
  g.computeBoundingSphere();
  return g;
}
export const rgb = (hex: string) => new Color(hex);
