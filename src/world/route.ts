/** What the country is planted and built with. */
export type Land = 'wild' | 'toscana' | 'alpi';
export interface Theme {
  sky: [string, string]; fog: string; sun: [number, number, number]; light: string; shade: string;
  grass: string[]; rock: string; snowAbove?: number; far: [string, string];
  hills: number; lake: boolean; trees: number; pines: number; water: string;
  land?: Land; verge?: string;
  /** Extra height of the valley sides, and of the mountains on the skyline. */
  walls?: number; peaks?: number;
}
export interface RouteDef {
  id: string; name: string; about: string; km: number; seed: number;
  /** Shape of the loop: [waves around it, size, phase] */
  shape: [number, number, number][];
  /** [km, metres above start], from 0 to km, starting and ending at 0 */
  profile: [number, number][];
  theme: Theme;
  /** Where the road splits in the game: [km, metres long, extra metres of climbing, side to leave on] */
  forks: [number, number, number, 1 | -1][];
}
/** A second road that leaves the main one, climbs a hill and joins it again. side is 1 for right. */
export interface Fork { from: number; to: number; rise: number; side: 1 | -1 }

export const ROUTES: RouteDef[] = [
  {
    id: 'toscana', name: 'Tuscan hills', about: 'Vineyards, sunflowers and hilltop villages in the evening sun', km: 14, seed: 58,
    shape: [[2, 0.18, 0.9], [3, 0.1, 3.4], [5, 0.06, 1.1], [8, 0.026, 2.8], [13, 0.009, 0.4]],
    profile: [[0, 0], [1.1, 10], [2, 38], [3, 16], [4.1, 26], [5.2, 64], [6.3, 40], [7.3, 50], [8.5, 22], [9.6, 46], [10.7, 18], [12, 26], [13.1, 6], [14, 0]],
    forks: [[0.9, 800, 20, 1], [3.4, 850, 22, -1], [6.4, 850, 24, 1], [9.8, 850, 22, -1], [12.2, 800, 20, 1]],
    theme: {
      sky: ['#2a7bcb', '#ffe2b6'], fog: '#f8dfb8', sun: [-0.62, 0.46, 0.38], light: '#ffe4b0', shade: '#8a89a8',
      grass: ['#a8b464', '#bdbb6c', '#94a857'], rock: '#c7a97e', far: ['#9fa9bd', '#cdbfb4'],
      hills: 46, lake: false, trees: 0, pines: 0, water: '#5d8794', land: 'toscana', verge: '#d8c69c',
    },
  },
  {
    id: 'dolomiti', name: 'Dolomite valley', about: 'An easy road through alpine meadows under giant pale peaks', km: 15.5, seed: 74,
    shape: [[2, 0.22, 0.3], [3, 0.08, 1.7], [5, 0.045, 4.4], [9, 0.018, 0.7], [14, 0.008, 2.6]],
    profile: [[0, 0], [1.5, 18], [3, 44], [4.4, 62], [5.6, 96], [7, 118], [8.2, 104], [9.6, 116], [11, 78], [12.6, 40], [14.2, 14], [15.5, 0]],
    forks: [[1.2, 800, 20, 1], [3.8, 850, 20, -1], [7, 850, 24, 1], [10.2, 850, 22, -1], [13, 800, 20, 1]],
    theme: {
      sky: ['#2c74bd', '#dcecf5'], fog: '#d5e4ec', sun: [0.55, 0.52, -0.4], light: '#fff2dc', shade: '#6a7fa6',
      grass: ['#84b257', '#98bd60', '#72a34e'], rock: '#b8aca0', snowAbove: 420, far: ['#9db4cb', '#c4d3de'],
      hills: 34, lake: false, trees: 0, pines: 0, water: '#4bb0b5', land: 'alpi', walls: 210, peaks: 620,
    },
  },
  {
    id: 'lake', name: 'Lakeside loop', about: 'Flat, fast and good for intervals', km: 6.2, seed: 11,
    shape: [[2, 0.16, 0.4], [3, 0.08, 2.1], [5, 0.035, 4.0], [7, 0.014, 1.2]],
    profile: [[0, 0], [0.8, 2], [1.6, 9], [2.3, 4], [3.2, 1], [4, 12], [4.7, 6], [5.5, 1], [6.2, 0]],
    forks: [[0.75, 800, 24, -1], [2.35, 850, 27, -1], [4.45, 850, 25, -1]],
    theme: {
      sky: ['#3d86c6', '#d6e9f2'], fog: '#cfe3ec', sun: [0.55, 0.62, 0.35], light: '#fff3da', shade: '#6d86a8',
      grass: ['#7fa650', '#93b45a', '#6b9548'], rock: '#9c9a8c', far: ['#8fb2c4', '#adc8d4'],
      hills: 34, lake: true, trees: 0.55, pines: 0.25, water: '#3f8fb0',
    },
  },
  {
    id: 'forest', name: 'Timber rollers', about: 'Short climbs and descents through forest', km: 12.4, seed: 27,
    shape: [[2, 0.2, 1.4], [3, 0.09, 0.2], [5, 0.05, 3.1], [8, 0.02, 5.0], [11, 0.009, 2.2]],
    profile: [[0, 0], [0.9, 14], [1.7, 58], [2.5, 28], [3.3, 74], [4.2, 36], [5.4, 92], [6.3, 60], [7.2, 112], [8.4, 54], [9.3, 82], [10.4, 30], [11.4, 22], [12.4, 0]],
    forks: [[0.8, 800, 20, 1], [3.2, 900, 22, -1], [5.3, 800, 20, 1], [7.5, 850, 24, -1], [10.3, 900, 26, 1]],
    theme: {
      sky: ['#5a7fae', '#f3dcc0'], fog: '#e6d6c4', sun: [-0.7, 0.4, 0.25], light: '#ffe2b4', shade: '#5b6480',
      grass: ['#6f8a42', '#868f45', '#5a7a3d'], rock: '#8b8274', far: ['#8d96a6', '#b7b0ae'],
      hills: 60, lake: false, trees: 0.45, pines: 1, water: '#5d8794',
    },
  },
  {
    id: 'climb', name: 'High pass', about: 'Over 5 miles up at 6.5% on average, then back down', km: 19, seed: 43,
    shape: [[2, 0.13, 2.6], [3, 0.12, 1.0], [5, 0.055, 0.6], [9, 0.022, 3.3], [14, 0.008, 1.5]],
    profile: [[0, 0], [0.6, 6], [1.8, 74], [3, 158], [4.2, 226], [5.2, 304], [6.2, 366], [7.4, 456], [8.6, 552], [9.6, 591], [10.1, 594], [11.3, 520], [12.6, 420], [13.9, 330], [15.2, 226], [16.5, 128], [17.7, 44], [18.5, 8], [19, 0]],
    forks: [[1.2, 700, 11, 1], [3.6, 750, 12, -1], [6.1, 700, 11, 1], [9.5, 800, 18, -1], [12, 800, 14, 1], [15, 800, 16, -1], [17.7, 750, 20, 1]],
    theme: {
      sky: ['#2f6db3', '#cfe2ee'], fog: '#c6d8e4', sun: [0.35, 0.75, -0.45], light: '#fffaf0', shade: '#5f7799',
      grass: ['#7f9a57', '#8f9f62', '#6c8850'], rock: '#8d8f93', snowAbove: 440, far: ['#7f9ab6', '#b9cbd9'],
      hills: 120, lake: false, trees: 0.2, pines: 0.7, water: '#4b87a5', land: 'alpi', peaks: 520,
    },
  },
];

const STEP = 5;
export interface RoutePoint { x: number; z: number; heading: number }

/** What the ride, the game and the 3D world need from anything that can be ridden along. */
export interface Road {
  readonly def: RouteDef; readonly length: number; readonly forks: Fork[];
  at(d: number, on?: Fork | null): RoutePoint;
  height(d: number, on?: Fork | null): number;
  grade(d: number, on?: Fork | null): number;
  along01(d: number, f: Fork): number;
  nextFork(d: number): { fork: Fork; at: number } | null;
}

/** A closed loop with position, height and grade at any distance along it. */
export class Route implements Road {
  readonly length: number;
  readonly count: number;
  private radius: number;
  private slopes: number[];
  private main: Points;
  readonly forks: Fork[];
  private side?: Points;
  /** Coarse [x, z, height] samples for blending distant ground height. */
  readonly coarse: Float32Array;

  constructor(readonly def: RouteDef, withForks = false) {
    this.length = def.km * 1000;
    this.count = Math.round(this.length / STEP);
    // Measure the shape at unit size, scale to length, then resample evenly.
    const N = 6000;
    const px = new Float64Array(N + 1); const pz = new Float64Array(N + 1); const cum = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const r = this.unit(a);
      px[i] = Math.cos(a) * r; pz[i] = Math.sin(a) * r;
      if (i) cum[i] = cum[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]);
    }
    this.radius = this.length / cum[N];
    this.main = new Points(this.count, true);
    this.forks = withForks ? def.forks.map(([km, m, rise, side]) => ({ from: km * 1000, to: km * 1000 + m, rise, side })) : [];
    this.slopes = tangents(def.profile);
    for (let i = 0, j = 0; i < this.count; i++) {
      const want = (i / this.count) * cum[N];
      while (cum[j + 1] < want) j++;
      const k = (want - cum[j]) / (cum[j + 1] - cum[j]);
      this.main.set(i, (px[j] + (px[j + 1] - px[j]) * k) * this.radius, (pz[j] + (pz[j + 1] - pz[j]) * k) * this.radius, this.height((i / this.count) * this.length));
    }
    if (this.forks.length) {
      const all = this.forks.flatMap((f) => Array.from({ length: Math.floor((f.to - f.from) / STEP) + 1 }, (_, i) => ({ d: f.from + i * STEP, f })));
      this.side = new Points(all.length, false);
      all.forEach(({ d, f }, i) => { const p = this.at(d, f); this.side!.set(i, p.x, p.z, this.height(d, f)); });
    }
    const every = Math.round(100 / STEP);
    const m = Math.floor(this.count / every);
    const extra: number[] = [];
    for (let i = 0; this.side && i < this.side.n; i += 12) extra.push(this.side.xs[i], this.side.zs[i], this.side.hs[i]);
    this.coarse = new Float32Array(m * 3 + extra.length);
    const { xs, zs, hs } = this.main;
    for (let i = 0; i < m; i++) this.coarse.set([xs[i * every], zs[i * every], hs[i * every]], i * 3);
    this.coarse.set(extra, m * 3);
  }

  private unit(a: number) { let r = 1; for (const [k, s, p] of this.def.shape) r += s * Math.cos(k * a + p); return r; }
  /** How far along a fork a distance is, 0 to 1, or -1 when it is not on it. */
  along01(d: number, f: Fork) { const w = this.wrap(d); return w >= f.from && w <= f.to ? (w - f.from) / (f.to - f.from) : -1; }
  /** Metres between the centres of the two roads. */
  gap(d: number, f: Fork) { const u = this.along01(d, f); return u < 0 ? 0 : SPREAD * ease(Math.min(u, 1 - u) / 0.34); }
  /** The next place the road splits, measured in total distance ridden. */
  nextFork(d: number): { fork: Fork; at: number } | null {
    let best: { fork: Fork; at: number } | null = null;
    for (const fork of this.forks) {
      let at = Math.floor(d / this.length) * this.length + fork.from;
      if (at <= d) at += this.length;
      if (!best || at < best.at) best = { fork, at };
    }
    return best;
  }
  wrap(d: number) { return ((d % this.length) + this.length) % this.length; }

  /** Metres above the start, on a curve that never overshoots the profile's points. */
  height(d: number, on?: Fork | null): number {
    if (on) {
      const u = this.along01(d, on);
      return this.height(d) + (u < 0 ? 0 : on.rise * 0.5 * (1 - Math.cos(Math.PI * 2 * Math.min(1, Math.max(0, (u - 0.1) / 0.8)))));
    }
    const p = this.def.profile;
    const km = this.wrap(d) / 1000;
    let i = 0;
    while (i < p.length - 2 && p[i + 1][0] <= km) i++;
    const h = p[i + 1][0] - p[i][0];
    const t = (km - p[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * this.slopes[i]
      + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * this.slopes[i + 1];
  }
  /** Percent. */
  grade(d: number, on?: Fork | null): number { return ((this.height(d + 10, on) - this.height(d - 10, on)) / 20) * 100; }

  at(d: number, on?: Fork | null): RoutePoint {
    if (on && this.along01(d, on) >= 0) {
      const p = this.at(d);
      const off = this.gap(d, on) * on.side;
      const turn = ((this.gap(d + 2, on) - this.gap(d - 2, on)) / 4) * on.side;
      return { x: p.x - Math.cos(p.heading) * off, z: p.z + Math.sin(p.heading) * off, heading: p.heading - Math.atan(turn) };
    }
    const { xs, zs } = this.main;
    const f = (this.wrap(d) / this.length) * this.count;
    const i = Math.floor(f) % this.count;
    const j = (i + 1) % this.count;
    const k = f - Math.floor(f);
    const h = (i - 1 + this.count) % this.count;
    const g = (j + 1) % this.count;
    const dx = (xs[j] - xs[h]) * (1 - k) + (xs[g] - xs[i]) * k;
    const dz = (zs[j] - zs[h]) * (1 - k) + (zs[g] - zs[i]) * k;
    return { x: xs[i] + (xs[j] - xs[i]) * k, z: zs[i] + (zs[j] - zs[i]) * k, heading: Math.atan2(dx, dz) };
  }

  /** Distance to the closest road and the ground height it asks for, or null beyond 40 m or so. */
  nearest(x: number, z: number): { dist: number; h: number } | null {
    const a = this.main.nearest(x, z);
    const b = this.side?.nearest(x, z);
    if (!a || !b) return a ?? b ?? null;
    // Between the two roads, ease from one height to the other.
    const wa = 1 / (a.dist * a.dist + 0.5); const wb = 1 / (b.dist * b.dist + 0.5);
    return { dist: Math.min(a.dist, b.dist), h: (a.h * wa + b.h * wb) / (wa + wb) };
  }
  /** Evenly spaced points round the loop. */
  *along(every: number): Generator<RoutePoint & { i: number }> {
    let i = 0;
    for (let d = 0; d < this.length; d += every, i++) {
      const { xs, zs } = this.main;
      const k = Math.round((d / this.length) * this.count) % this.count;
      const n = (k + 1) % this.count;
      yield { i, x: xs[k], z: zs[k], heading: Math.atan2(xs[n] - xs[k], zs[n] - zs[k]) };
    }
    for (const f of this.forks) for (let d = f.from; d < f.to; d += every, i++) yield { i, ...this.at(d, f) };
  }
  /** Below 0 inside the loop, above 0 outside, in metres measured from the centre. */
  outside(x: number, z: number) { return Math.hypot(x, z) - this.unit(Math.atan2(z, x)) * this.radius; }
  get climbing() { let up = 0; for (let i = 1; i < this.count; i++) up += Math.max(0, this.main.hs[i] - this.main.hs[i - 1]); return up; }
}
/** How far apart the two roads get at a fork. */
const SPREAD = 46;
const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

const CELL = 40;
/** Road points in a grid, so the closest one is quick to find. */
class Points {
  readonly xs: Float32Array; readonly zs: Float32Array; readonly hs: Float32Array;
  private grid = new Map<number, number[]>();
  constructor(readonly n: number, private loop: boolean) { this.xs = new Float32Array(n); this.zs = new Float32Array(n); this.hs = new Float32Array(n); }
  set(i: number, x: number, z: number, h: number) {
    this.xs[i] = x; this.zs[i] = z; this.hs[i] = h;
    const key = cell(this.xs[i], this.zs[i]);
    const list = this.grid.get(key);
    if (list) list.push(i); else this.grid.set(key, [i]);
  }
  nearest(x: number, z: number): { dist: number; h: number } | null {
    let best = Infinity;
    let at = -1;
    const cx = Math.floor(x / CELL); const cz = Math.floor(z / CELL);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) {
      for (const i of this.grid.get(a * 100_003 + b) ?? []) {
        const q = (this.xs[i] - x) ** 2 + (this.zs[i] - z) ** 2;
        if (q < best) { best = q; at = i; }
      }
    }
    if (at < 0) return null;
    // Project onto the neighbouring segments so height varies smoothly.
    let h = this.hs[at];
    let dist = Math.sqrt(best);
    for (let n of [at + 1, at - 1]) {
      if (this.loop) n = (n + this.n) % this.n; else if (n < 0 || n >= this.n) continue;
      const ex = this.xs[n] - this.xs[at]; const ez = this.zs[n] - this.zs[at];
      const len = ex * ex + ez * ez;
      if (len > 400) continue; // the end of one fork and the start of another
      const t = ((x - this.xs[at]) * ex + (z - this.zs[at]) * ez) / len;
      if (t > 0 && t <= 1) {
        const d = Math.hypot(this.xs[at] + ex * t - x, this.zs[at] + ez * t - z);
        if (d <= dist) { dist = d; h = this.hs[at] + (this.hs[n] - this.hs[at]) * t; }
      }
    }
    return { dist, h };
  }
}
const cell = (x: number, z: number) => Math.floor(x / CELL) * 100_003 + Math.floor(z / CELL);

/** Monotone cubic tangents, matched across the loop's join. */
function tangents(p: [number, number][]): number[] {
  const n = p.length;
  const d = Array.from({ length: n - 1 }, (_, i) => (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const mid = (a: number, b: number) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b));
  const m = [mid(d[n - 2], d[0])];
  for (let i = 1; i < n - 1; i++) m.push(mid(d[i - 1], d[i]));
  m.push(m[0]);
  return m;
}
/** The same road at sundown, with forks, for the game. */
export const atDusk = (d: RouteDef): RouteDef => ({
  ...d,
  theme: { ...d.theme, sky: ['#2c3566', '#f0946b'], fog: '#c48a86', sun: [d.theme.sun[0] * 1.5, 0.3, d.theme.sun[2] * 1.5], light: '#ffc08a', shade: '#666a9e', far: ['#5b5a86', '#8d7391'], water: '#7a6f95' },
});
export const getRoute = (id: string, game = false) => { const d = ROUTES.find((r) => r.id === id) ?? ROUTES[0]; return game ? new Route(atDusk(d), true) : new Route(d); };

/** The hill you are on, or the next one within 5 km: metres to its foot (0 once on it), to its top, and how steep it is. */
export function climbAhead(r: Road, d: number): { in: number; left: number; grade: number; done: number } | null {
  const S = 25; const steep = (x: number) => (r.height(x + S) - r.height(x)) / S;
  let foot = d; const far = d + 5000;
  while (foot < far) {
    if (steep(foot) < 0.018) { foot += S; continue; }
    // Carry on over flat spots shorter than 150 m, so a climb reads as one climb.
    let top = foot; for (let x = foot, flat = 0; flat < 150 && x - foot < 15_000; x += S) { if (steep(x) > 0.008) { flat = 0; top = x + S; } else flat += S; }
    const up = r.height(top) - r.height(foot);
    if (up < 12 && foot > d) { foot = top + S; continue; }
    if (foot > d + S) return { in: foot - d, left: top - foot, grade: (up / (top - foot)) * 100, done: 0 };
    let start = foot; while (start > d - 12_000 && steep(start - S) > 0.008) start -= S;
    const left = top - d;
    if (left <= S) { foot = top + S; continue; }
    return { in: 0, left, grade: ((r.height(top) - r.height(d)) / left) * 100, done: (d - start) / (top - start) };
  }
  return null;
}
