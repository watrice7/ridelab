export interface Theme {
  sky: [string, string]; fog: string; sun: [number, number, number]; light: string; shade: string;
  grass: string[]; rock: string; snowAbove?: number; far: [string, string];
  hills: number; lake: boolean; trees: number; pines: number; water: string;
}
export interface RouteDef {
  id: string; name: string; about: string; km: number; seed: number;
  /** Shape of the loop: [waves around it, size, phase] */
  shape: [number, number, number][];
  /** [km, metres above start], from 0 to km, starting and ending at 0 */
  profile: [number, number][];
  theme: Theme;
}

export const ROUTES: RouteDef[] = [
  {
    id: 'lake', name: 'Lakeside loop', about: 'Flat, fast and good for intervals', km: 6.2, seed: 11,
    shape: [[2, 0.16, 0.4], [3, 0.08, 2.1], [5, 0.035, 4.0], [7, 0.014, 1.2]],
    profile: [[0, 0], [0.8, 2], [1.6, 9], [2.3, 4], [3.2, 1], [4, 12], [4.7, 6], [5.5, 1], [6.2, 0]],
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
    theme: {
      sky: ['#5a7fae', '#f3dcc0'], fog: '#e6d6c4', sun: [-0.7, 0.4, 0.25], light: '#ffe2b4', shade: '#5b6480',
      grass: ['#6f8a42', '#868f45', '#5a7a3d'], rock: '#8b8274', far: ['#8d96a6', '#b7b0ae'],
      hills: 60, lake: false, trees: 0.45, pines: 1, water: '#5d8794',
    },
  },
  {
    id: 'climb', name: 'High pass', about: '9 km up at 6.5% on average, then back down', km: 19, seed: 43,
    shape: [[2, 0.13, 2.6], [3, 0.12, 1.0], [5, 0.055, 0.6], [9, 0.022, 3.3], [14, 0.008, 1.5]],
    profile: [[0, 0], [0.6, 6], [1.8, 74], [3, 158], [4.2, 226], [5.2, 304], [6.2, 366], [7.4, 456], [8.6, 552], [9.6, 591], [10.1, 594], [11.3, 520], [12.6, 420], [13.9, 330], [15.2, 226], [16.5, 128], [17.7, 44], [18.5, 8], [19, 0]],
    theme: {
      sky: ['#2f6db3', '#cfe2ee'], fog: '#c6d8e4', sun: [0.35, 0.75, -0.45], light: '#fffaf0', shade: '#5f7799',
      grass: ['#7f9a57', '#8f9f62', '#6c8850'], rock: '#8d8f93', snowAbove: 440, far: ['#7f9ab6', '#b9cbd9'],
      hills: 120, lake: false, trees: 0.2, pines: 0.7, water: '#4b87a5',
    },
  },
];

const STEP = 5;
export interface RoutePoint { x: number; z: number; heading: number }

/** A closed loop with position, height and grade at any distance along it. */
export class Route {
  readonly length: number;
  readonly count: number;
  private xs: Float32Array; private zs: Float32Array; private hs: Float32Array;
  private radius: number;
  private slopes: number[];
  private grid = new Map<number, number[]>();
  /** Coarse [x, z, height] samples for blending distant ground height. */
  readonly coarse: Float32Array;

  constructor(readonly def: RouteDef) {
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
    this.xs = new Float32Array(this.count); this.zs = new Float32Array(this.count); this.hs = new Float32Array(this.count);
    this.slopes = tangents(def.profile);
    for (let i = 0, j = 0; i < this.count; i++) {
      const want = (i / this.count) * cum[N];
      while (cum[j + 1] < want) j++;
      const k = (want - cum[j]) / (cum[j + 1] - cum[j]);
      this.xs[i] = (px[j] + (px[j + 1] - px[j]) * k) * this.radius;
      this.zs[i] = (pz[j] + (pz[j + 1] - pz[j]) * k) * this.radius;
      this.hs[i] = this.height((i / this.count) * this.length);
      const key = cell(this.xs[i], this.zs[i]);
      const list = this.grid.get(key);
      if (list) list.push(i); else this.grid.set(key, [i]);
    }
    const every = Math.round(100 / STEP);
    const m = Math.floor(this.count / every);
    this.coarse = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) this.coarse.set([this.xs[i * every], this.zs[i * every], this.hs[i * every]], i * 3);
  }

  private unit(a: number) { let r = 1; for (const [k, s, p] of this.def.shape) r += s * Math.cos(k * a + p); return r; }
  private wrap(d: number) { return ((d % this.length) + this.length) % this.length; }

  /** Metres above the start, on a curve that never overshoots the profile's points. */
  height(d: number): number {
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
  grade(d: number): number { return ((this.height(d + 10) - this.height(d - 10)) / 20) * 100; }

  at(d: number): RoutePoint {
    const f = (this.wrap(d) / this.length) * this.count;
    const i = Math.floor(f) % this.count;
    const j = (i + 1) % this.count;
    const k = f - Math.floor(f);
    const h = (i - 1 + this.count) % this.count;
    const g = (j + 1) % this.count;
    const dx = (this.xs[j] - this.xs[h]) * (1 - k) + (this.xs[g] - this.xs[i]) * k;
    const dz = (this.zs[j] - this.zs[h]) * (1 - k) + (this.zs[g] - this.zs[i]) * k;
    return { x: this.xs[i] + (this.xs[j] - this.xs[i]) * k, z: this.zs[i] + (this.zs[j] - this.zs[i]) * k, heading: Math.atan2(dx, dz) };
  }

  /** Distance to the road and its height there, or null beyond 40 m or so. */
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
    for (const n of [(at + 1) % this.count, (at - 1 + this.count) % this.count]) {
      const ex = this.xs[n] - this.xs[at]; const ez = this.zs[n] - this.zs[at];
      const t = ((x - this.xs[at]) * ex + (z - this.zs[at]) * ez) / (ex * ex + ez * ez);
      if (t > 0 && t <= 1) {
        const d = Math.hypot(this.xs[at] + ex * t - x, this.zs[at] + ez * t - z);
        if (d <= dist) { dist = d; h = this.hs[at] + (this.hs[n] - this.hs[at]) * t; }
      }
    }
    return { dist, h };
  }
  /** Evenly spaced points round the loop. */
  *along(every: number): Generator<RoutePoint & { i: number }> {
    for (let d = 0, i = 0; d < this.length; d += every, i++) {
      const k = Math.round((d / this.length) * this.count) % this.count;
      const n = (k + 1) % this.count;
      yield { i, x: this.xs[k], z: this.zs[k], heading: Math.atan2(this.xs[n] - this.xs[k], this.zs[n] - this.zs[k]) };
    }
  }
  /** Below 0 inside the loop, above 0 outside, in metres measured from the centre. */
  outside(x: number, z: number) { return Math.hypot(x, z) - this.unit(Math.atan2(z, x)) * this.radius; }
  get climbing() { let up = 0; for (let i = 1; i < this.count; i++) up += Math.max(0, this.hs[i] - this.hs[i - 1]); return up; }
}
const CELL = 40;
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
export const getRoute = (id: string) => new Route(ROUTES.find((r) => r.id === id) ?? ROUTES[0]);
