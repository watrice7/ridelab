import { hash } from './noise';
import type { Fork, Road, RouteDef, RoutePoint } from './route';

/** Directions run clockwise seen from above when heading along +z: ahead, right, back, left. */
export type Dir = 0 | 1 | 2 | 3;
export type Turn = -1 | 0 | 1;
export const STEP: [number, number][] = [[0, 1], [-1, 0], [0, -1], [1, 0]];
export const turned = (d: Dir, t: Turn) => ((d + t + 4) % 4) as Dir;
export const headingOf = (d: Dir) => (-d * Math.PI) / 2;

/** One street between two junctions, in the direction it is ridden. */
export interface Street { i: number; j: number; dir: Dir }
export type StreetKind = 'street' | 'market' | 'ramp';
export type District = 'docks' | 'market' | 'finance' | 'old';

export const NX = 12;
export const NZ = 11;
/** Half the width of the tarmac, and of the whole gap between buildings. */
export const TARMAC = 6;
export const KERB = 10;
/** Distance from the middle of a junction to where a turn starts. */
export const R = 10;
const FLAT = 14;
const RAMP_M = 3.4;

const AVENUES = ['Quay', 'Copper', 'Lantern', 'Ladder', 'Mercer', 'Saffron', 'Orchard', 'Union', 'Exchange', 'Summit', 'Foundry', 'Eastgate'];
const ROWS = ['Harbour', 'Ropewalk', 'Canal', 'Tanner', 'Night Market', 'Saltlamp', 'Temple', 'Kestrel', 'Clocktower', 'Terrace', 'Skyline'];

/** The city map. The same every time, so it can be learned. */
export const city = (() => {
  const steps = (n: number, seed: number, lo: number, hi: number) => { const out = [0]; for (let i = 1; i < n; i++) out.push(out[i - 1] + Math.round(lo + hash(i, seed, 11) * (hi - lo))); const mid = out[n - 1] / 2; return out.map((x) => x - mid); };
  const xs = steps(NX, 1, 94, 128);
  const zs = steps(NZ, 2, 88, 118);
  const bump = (i: number, j: number, ci: number, cj: number, a: number, s: number) => a * Math.exp(-((i - ci) ** 2 + (j - cj) ** 2) / (2 * s * s));
  const hs = Array.from({ length: NX }, (_, i) => Array.from({ length: NZ }, (_, j) => (j === 0 ? 0 : Math.max(0, bump(i, j, 2.6, 8, 33, 2.9) + bump(i, j, 9.4, 6.4, 17, 1.5) - 1.5 + hash(i, j, 21) * 1.4))));
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < NX && j < NZ;
  const end = (s: Street) => ({ i: s.i + STEP[s.dir][0], j: s.j + STEP[s.dir][1] });
  const exists = (s: Street) => { const e = end(s); return inside(s.i, s.j) && inside(e.i, e.j); };
  const length = (s: Street) => { const e = end(s); return Math.abs(xs[e.i] - xs[s.i]) + Math.abs(zs[e.j] - zs[s.j]); };
  /** The same for both directions of a street. */
  const key = (s: Street) => { const e = end(s); return `${Math.min(s.i, e.i)},${Math.min(s.j, e.j)},${s.dir % 2}`; };
  const kind = (s: Street): StreetKind => {
    const e = end(s);
    const i = Math.min(s.i, e.i); const j = Math.min(s.j, e.j);
    if (s.dir % 2 === 1 && (j === 4 || j === 5) && i >= 3 && i <= 7) return 'market';
    if (j > 0 && Math.abs(hs[s.i][s.j] - hs[e.i][e.j]) < 1.6 && hash(i * 2 + (s.dir % 2), j, 33) < 0.16) return 'ramp';
    return 'street';
  };
  const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); const e = 0.2; const k = 1 / (1 - e); return x < e ? (k * x * x) / (2 * e) : x > 1 - e ? 1 - (k * (1 - x) ** 2) / (2 * e) : k * (x - e / 2); };
  /** Height `m` metres from the middle of the first junction. Junctions themselves are flat. */
  const height = (s: Street, m: number, onRamp = true) => {
    const e = end(s); const L = length(s);
    const t = (m - FLAT) / (L - FLAT * 2);
    const y = hs[s.i][s.j] + (hs[e.i][e.j] - hs[s.i][s.j]) * ease(t);
    return onRamp && t > 0 && t < 1 && kind(s) === 'ramp' ? y + RAMP_M * 0.5 * (1 - Math.cos(Math.PI * 2 * t)) : y;
  };
  const at = (s: Street, m: number, right = 0): RoutePoint => {
    const [x, z] = STEP[s.dir];
    return { x: xs[s.i] + x * m - z * right, z: zs[s.j] + z * m + x * right, heading: headingOf(s.dir) };
  };
  /** Percent, averaged over the street in the direction it is ridden. */
  const climb = (s: Street) => { const e = end(s); return ((hs[e.i][e.j] - hs[s.i][s.j]) / (length(s) - FLAT * 2)) * 100; };
  /** What points are worth here. Climbs and streets that take some riding pay more. */
  const worth = (s: Street): 1 | 2 | 3 => { const c = climb(s); return c >= 6.5 ? 3 : c >= 2.8 || kind(s) !== 'street' ? 2 : 1; };
  const name = (s: Street) => (s.dir % 2 ? `${ROWS[s.j]} ${s.j === 4 ? '' : s.j > 6 ? 'Road' : 'Row'}`.trim() : `${AVENUES[s.i]} ${s.i === 3 ? 'Steps' : 'Street'}`);
  const district = (i: number, j: number): District => (j < 2 ? 'docks' : hs[Math.min(NX - 1, Math.max(0, Math.round(i)))][Math.min(NZ - 1, Math.max(0, Math.round(j)))] > 9 ? 'old' : i >= 7.5 ? 'finance' : 'market');
  return { xs, zs, hs, inside, end, exists, length, key, kind, height, at, climb, worth, name, district };
})();

export const steps = (a: { i: number; j: number }, b: { i: number; j: number }) => Math.abs(a.i - b.i) + Math.abs(a.j - b.j);

const DEF: RouteDef = {
  id: 'city', name: 'Saltlamp City', about: 'Neon, rain and a way out down every street', km: 1, seed: 7, shape: [], profile: [[0, 0], [1, 0]], forks: [],
  theme: { sky: ['#0b0d24', '#3b2350'], fog: '#2a2145', sun: [0.4, 0.7, -0.5], light: '#a9b4ff', shade: '#6a6aa6', grass: ['#1b2030', '#1b2030'], hills: 0, far: ['#1a1838', '#241f45'], water: '#0d1428' },
} as unknown as RouteDef;

export interface Leg extends Street { start: number; straight: number; turn: Turn; turnM: number }
/** Turns are settled this far before the junction, so nothing jumps under the wheels. */
export const LOCK = 10;
const START: Street = { i: 5, j: 1, dir: 0 };

/**
 * A ride through the city. The road ahead is made up as you choose it: each leg is a street
 * followed by the turn at its end, and everything past the next junction can still change.
 */
export class Trip implements Road {
  readonly def = DEF;
  readonly length = 1000;
  readonly forks: Fork[] = [];
  readonly climbing = 0;
  legs: Leg[] = [];
  /** The street being ridden. Legs after it are only a guess until the turn is settled. */
  current = 0;
  settled = false;
  constructor(start: Street = START) { this.legs = [this.leg(start, 0)]; this.guess(); }

  private leg(s: Street, start: number, turn: Turn = 0): Leg {
    const want = this.pick(s, turn);
    return { ...s, start, straight: city.length(s) - R * 2, turn: want, turnM: want ? (R * Math.PI) / 2 : R * 2 };
  }
  /** The ways out of the junction at the end of a street. */
  options(s: Street): { turn: Turn; street: Street }[] {
    const e = city.end(s);
    return ([-1, 0, 1] as Turn[]).map((turn) => ({ turn, street: { ...e, dir: turned(s.dir, turn) } })).filter((o) => city.exists(o.street));
  }
  /** The turn asked for, or the closest one that has a street. */
  private pick(s: Street, turn: Turn): Turn {
    const have = this.options(s).map((o) => o.turn);
    return have.includes(turn) ? turn : have.includes(0) ? 0 : have[have.length - 1];
  }
  private guess() {
    this.legs.length = this.current + 1;
    while (this.legs.length < this.current + 4) { const l = this.legs.at(-1)!; this.legs.push(this.leg({ ...city.end(l), dir: turned(l.dir, l.turn) }, l.start + l.straight + l.turnM)); }
  }
  get street(): Leg { return this.legs[this.current]; }
  /** Metres to the junction at the end of the street, measured to where the turn starts. */
  toJunction(d: number) { const l = this.street; return l.start + l.straight - d; }

  choose(turn: Turn) {
    if (this.settled) return;
    const l = this.street;
    const t = this.pick(l, turn);
    if (t === l.turn) return;
    this.legs[this.current] = this.leg(l, l.start, t);
    this.guess();
  }
  /** Move on to `d`. Says when a turn has just been settled, and when a new street has just begun. */
  advance(d: number): 'settled' | 'street' | null {
    const l = this.street;
    if (!this.settled && d >= l.start + l.straight - LOCK) { this.settled = true; return 'settled'; }
    if (this.settled && d >= l.start + l.straight + l.turnM) { this.current++; this.settled = false; this.guess(); return 'street'; }
    return null;
  }

  private find(d: number): Leg { let k = this.legs.length - 1; while (k > 0 && this.legs[k].start > d) k--; return this.legs[k]; }
  at(d: number): RoutePoint {
    const l = this.find(d);
    const u = d - l.start;
    if (u <= l.straight) return city.at(l, u + R);
    const e = city.end(l);
    const next: Street = { ...e, dir: turned(l.dir, l.turn) };
    const v = Math.min(u - l.straight, l.turnM + 400);
    if (!l.turn) return city.at(l, l.straight + R + v);
    if (v >= l.turnM) return city.at(next, v - l.turnM + R);
    const a = v / R;
    const [fx, fz] = STEP[l.dir];
    const rx = -fz * l.turn; const rz = fx * l.turn;
    const p = city.at(l, l.straight + R);
    return { x: p.x + rx * R * (1 - Math.cos(a)) + fx * R * Math.sin(a), z: p.z + rz * R * (1 - Math.cos(a)) + fz * R * Math.sin(a), heading: headingOf(l.dir) - a * l.turn };
  }
  height(d: number) {
    const l = this.find(d);
    const u = d - l.start;
    const e = city.end(l);
    return u <= l.straight ? city.height(l, u + R) : city.hs[e.i][e.j];
  }
  grade(d: number) { return ((this.height(d + 6) - this.height(d - 6)) / 12) * 100; }
  along01() { return -1; }
  nextFork() { return null; }
}
