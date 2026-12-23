import type { GameResult } from '../analysis/types';
import { city, NX, NZ, R, steps, Trip, type Street, type StreetKind, type Turn } from '../world/city';
import { Game, LANE_M, type GamePlan, type GameState, type Lane } from './game';

/** Something on a street, `m` metres from the junction it starts at, in the direction of `street`. */
export interface Thing { street: Street; m: number; lane: Lane; kind: 'coin' | 'crate' | 'taxi'; gone?: boolean; passed?: boolean; /** You were in its way when it was nearly on you. */ faced?: boolean }
export interface Goal { kind: 'parcel' | 'drop' | 'hideout'; i: number; j: number }
export interface Tram { i: number; j: number; /** Street the tram runs along: 0 along z, 1 along x. */ axis: 0 | 1; way: 1 | -1; /** Seconds until it reaches the junction. */ in: number }
export interface Option { turn: Turn; name: string; worth: 1 | 2 | 3; climb: number; kind: StreetKind; blocked: boolean; goal: boolean }
export interface CityState {
  street: string; worth: 1 | 2 | 3; in: number; settled: boolean; turn: Turn; options: Option[];
  goal: Goal['kind'] | null; away: number; tram: number | null;
}
/** What the 3D city draws. */
export interface CityView { things: Thing[]; goal: Goal | null; tram: Tram | null; blocks: Street[]; trip: Trip }

const TRAM_MS = 9;
/** A hideout only works if the cops cannot see you ride in. */
const HIDE_GAP = 35;
const BLOCK_M = 32;

/** Getaway in a city: the same chases, but you choose every turn. */
export class CityGame extends Game {
  readonly trip: Trip;
  things: Thing[] = [];
  goal: Goal | null = null;
  tram: Tram | null = null;
  blocks: Street[] = [];
  readonly seen = new Set<string>();
  protected override words = { go: 'Motorbikes behind you. Go!', all: 'The whole gang is after you', caught: 'Caught' };
  private wasChasing = false;
  private more = { deliveries: 0, hideouts: 0, closeCalls: 0, trams: 0 };

  constructor(trip: Trip, plan: GamePlan, ftp: number, kg: number, seed?: number) {
    super(trip, plan, ftp, kg, seed);
    this.trip = trip;
    this.seen.add(city.key(trip.street));
    this.stock();
    this.goal = this.place('parcel', 2, 3);
  }

  get worth() { return city.worth(this.trip.street); }
  protected override points(n: number) { this.loot += n * (this.escaping ? 1 : this.worth); }
  private escaping = false;
  /** Getting away is worth the same on every street. */
  protected override away(how?: string) { this.escaping = true; super.away(how); this.escaping = false; }

  /** Steering also picks the turn: the lane you are in at the junction is the way you go. */
  override steer(by: 1 | -1) { super.steer(by); this.trip.choose(this.lane); }
  take(turn: Turn) { this.lane = turn; this.trip.choose(turn); }

  protected override split(_from: number, d: number) {
    if (this.chasing !== this.wasChasing) { this.wasChasing = this.chasing; this.chased(); }
    const what = this.trip.advance(d);
    if (what === 'settled') this.lane = 0;
    if (what === 'street') this.arrive();
  }

  /** A junction has been crossed and a new street begun. */
  private arrive() {
    const from = this.trip.legs[this.trip.current - 1];
    const s = this.trip.street;
    const up = Math.max(0, city.hs[s.i][s.j] - city.hs[from.i][from.j]);
    if (up > 2) { this.loot += Math.round(up * 6 * city.worth(from)); if (city.worth(from) === 3) this.tally.hardRoads++; }
    this.trip.choose(this.lane);
    if (!this.seen.has(city.key(s))) { this.seen.add(city.key(s)); this.loot += 10; }
    this.reach(s.i, s.j);
    this.stock();
    this.maybeTram();
    if (this.chasing) this.maybeBlock();
    this.blocks = this.blocks.filter((b) => steps(b, s) < 5);
  }

  private reach(i: number, j: number) {
    const g = this.goal;
    if (!g || g.i !== i || g.j !== j) return;
    if (g.kind === 'parcel') { this.goal = this.place('drop', 4, 6); this.onEvent?.('fork', `Parcel collected. Take it to ${this.where(this.goal)}`); }
    else if (g.kind === 'drop') {
      this.more.deliveries++;
      this.points(300);
      this.onEvent?.('trap', `Delivered. ${300 * this.worth} points`);
      this.goal = this.place('parcel', 2, 4);
    } else if (this.gap >= HIDE_GAP) { this.more.hideouts++; this.loot += 200; this.goal = null; this.away('You slipped into the hideout.'); }
    else { this.onEvent?.('block', 'Too close. They saw you go for the hideout'); this.goal = this.place('hideout', 3, 5); }
  }
  where(g: Goal) { return `${city.name({ i: g.i, j: g.j, dir: 0 })} and ${city.name({ i: g.i, j: g.j, dir: 1 })}`; }

  /** The chase has begun or ended: swap what the map is pointing at. */
  private chased() {
    if (this.chasing) {
      // Far enough that reaching it is most of a chase's work.
      const secs = this.now!.secs;
      const n = Math.max(4, Math.round((secs * 0.65 * 8.5) / 106));
      this.goal = this.place('hideout', n, n + 2);
      this.tram = null;
    } else {
      this.blocks = [];
      this.goal = this.done ? null : this.place('parcel', 2, 4);
    }
  }

  private place(kind: Goal['kind'], min: number, max: number): Goal {
    const here = city.end(this.trip.street);
    const all: Goal[] = [];
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const n = steps(here, { i, j }); if (n >= min && n <= max) all.push({ kind, i, j }); }
    // Hideouts and drops lean uphill, where the points are.
    const pick = () => all[Math.floor(this.rnd() * all.length)];
    const a = pick(); const b = pick();
    return city.hs[a.i][a.j] > city.hs[b.i][b.j] ? a : b;
  }

  /** Put coins and trouble on this street, if it is new, and on every street you could turn into. */
  private stock() {
    const s = this.trip.street;
    const near = [s as Street, ...this.trip.options(s).map((o) => o.street)];
    const same = (a: Street, b: Street) => a.i === b.i && a.j === b.j && a.dir === b.dir;
    this.things = this.things.filter((t) => near.some((n) => same(n, t.street)) && !(t.kind === 'taxi' && !same(t.street, s)));
    for (const street of near) if (!this.things.some((t) => same(t.street, street))) this.fillStreet({ i: street.i, j: street.j, dir: street.dir });
    if (!this.blocks.some((b) => same(b, s)) && city.kind(s) !== 'market' && this.rnd() < 0.55) this.things.push({ street: { i: s.i, j: s.j, dir: s.dir }, m: city.length(s) - R, lane: -1, kind: 'taxi' });
  }
  private fillStreet(street: Street) {
    const L = city.length(street);
    const lane = () => (Math.floor(this.rnd() * 3) - 1) as Lane;
    const add = (m: number, l: Lane, kind: Thing['kind']) => this.things.push({ street, m, lane: l, kind });
    const market = city.kind(street) === 'market';
    const worth = city.worth(street);
    let l = lane();
    if (market) {
      // Stalls spill into the road: weave through them.
      for (let m = 26; m < L - 34; m += 17) { const free = lane(); for (const x of [-1, 0, 1] as Lane[]) if (x !== free && this.rnd() < 0.7) add(m, x, 'crate'); add(m - 4, free, 'coin'); add(m, free, 'coin'); add(m + 4, free, 'coin'); }
      return;
    }
    if (worth === 1 && this.rnd() < 0.35) return;
    if (this.part > 0 && worth === 1 && this.rnd() < 0.4) { const m = L / 2; const free = lane(); for (const x of [-1, 0, 1] as Lane[]) if (x !== free) add(m, x, 'crate'); l = free; }
    // Nothing near the junction, so chasing a coin never turns you by accident.
    for (let m = 24; m < L - 38; m += worth > 1 ? 9 : 12) { if (this.rnd() < 0.15) l = Math.max(-1, Math.min(1, l + (this.rnd() < 0.5 ? 1 : -1))) as Lane; if (!this.things.some((t) => t.street === street && t.kind === 'crate' && t.lane === l && Math.abs(t.m - m) < 6)) add(m, l, 'coin'); }
  }
  protected override fill() {}

  protected override collide(from: number, to: number): number {
    const leg = this.trip.street;
    const a = from - leg.start + R; const b = to - leg.start + R;
    let scale = 1;
    for (const t of this.things) {
      if (t.gone || t.street.i !== leg.i || t.street.j !== leg.j || t.street.dir !== leg.dir) continue;
      const off = Math.abs(this.x - t.lane * LANE_M);
      if (t.kind === 'taxi') {
        if (!t.passed && off < 1.3 && t.m > b + 1.5 && t.m < b + 30) t.faced = true;
        if (t.passed || t.m > b + 1.5) continue;
        t.passed = true;
        if (off < 1.3) { scale = 0.84; this.onEvent?.('block', 'You hit a taxi'); } else if (t.faced) { this.more.closeCalls++; this.points(10); this.onEvent?.('close', 'Close call'); }
        continue;
      }
      if (t.m <= a || t.m > b || off > 1.15) continue;
      t.gone = true;
      if (t.kind === 'coin') { this.tally.coins++; this.points(5); this.onEvent?.('coin'); } else { scale = 0.88; this.onEvent?.('block', 'You clipped a market stall'); }
    }
    const block = this.blocks.find((x) => x.i === leg.i && x.j === leg.j && x.dir === leg.dir);
    if (block && a <= BLOCK_M && b > BLOCK_M) {
      this.blocks = this.blocks.filter((x) => x !== block);
      if (this.chasing) { this.gap = Math.max(1, this.gap - 25); scale = 0.6; this.onEvent?.('block', 'Roadblock. They gained 25 metres on you'); }
    }
    const stop = leg.straight + R - 4;
    if (this.tram && this.tram.in <= 0 && this.tram.in > -1.6 && a <= stop && b > stop && steps(this.tram, city.end(leg)) === 0) scale = Math.min(scale, 0.5);
    return scale;
  }

  /** Close one way out of the next junction, never all of them. */
  private maybeBlock() {
    const o = this.trip.options(this.trip.street).filter(({ street: s }) => !this.blocks.some((b) => b.i === s.i && b.j === s.j && b.dir === s.dir));
    if (o.length < 2 || this.rnd() > 0.25 + 0.06 * this.now!.stars) return;
    const { street } = o[Math.floor(this.rnd() * o.length)];
    if (this.goal && street.i === this.goal.i && street.j === this.goal.j) return;
    this.blocks.push(street);
    this.things = this.things.filter((t) => !(t.street.i === street.i && t.street.j === street.j && t.street.dir === street.dir && t.m > BLOCK_M - 8 && t.m < BLOCK_M + 8));
  }

  /** Once per quiet stretch, a tram heads for the junction in front of you. */
  private maybeTram() {
    const p = this.now;
    if (this.tram || p?.kind !== 'cruise' || this.trapDone || this.t < p.secs * 0.25 || p.secs - this.t < 25) return;
    const s = this.trip.street;
    const e = city.end(s);
    const axis = (s.dir % 2 ? 0 : 1) as 0 | 1;
    if (axis ? e.i < 1 || e.i > NX - 2 : e.j < 1 || e.j > NZ - 2) return;
    // Holding your speed is just too slow.
    this.tram = { ...e, axis, way: this.rnd() < 0.5 ? 1 : -1, in: (s.straight / Math.max(5, this.speed)) * 0.94 };
    this.trapDone = true;
    this.onEvent?.('trap', 'Tram coming. Beat it to the junction');
  }
  private speed = 0;
  protected override sprint(from: number, to: number) {
    // Called every step, so it also moves the traffic and keeps the speed for the next tram.
    const dt = this.dt;
    if (dt > 0) this.speed += ((to - from) / dt - this.speed) * Math.min(1, dt);
    for (const t of this.things) if (t.kind === 'taxi') { t.m -= 7 * dt; if (t.m < R) t.gone = true; }
    if (!this.tram) return;
    const before = this.tram.in;
    this.tram.in -= dt;
    const s = this.trip.street;
    const e = city.end(s);
    const line = s.start + s.straight;
    if (this.tram.in > 0 && from < line && to >= line && steps(this.tram, e) === 0) {
      this.more.trams++;
      this.points(150);
      this.tally.bestSprint = Math.max(this.tally.bestSprint, Math.round(this.recent.reduce((a, b) => a + b, 0) / Math.max(1, this.recent.length)));
      this.onEvent?.('trap', `You beat the tram. ${150 * this.worth} points`);
      this.tram.in = -0.01; // it carries on behind you
      return;
    }
    if (before > 0 && this.tram.in <= 0 && e.i === this.tram.i && e.j === this.tram.j) { this.onEvent?.('fork', 'The tram got there first'); }
    if (this.tram.in < -12) this.tram = null;
  }

  override state(distance: number): GameState {
    const t = this.trip;
    const s = t.street;
    const g = this.goal;
    const e = city.end(s);
    const now = g ? steps(e, g) : 0;
    return {
      ...super.state(distance), hard: this.worth > 1,
      city: {
        street: city.name(s), worth: this.worth, in: Math.max(0, t.toJunction(distance)), settled: t.settled, turn: s.turn,
        options: t.options(s).map(({ turn, street }) => ({
          turn, name: city.name(street), worth: city.worth(street), climb: city.climb(street), kind: city.kind(street),
          blocked: this.blocks.some((b) => b.i === street.i && b.j === street.j && b.dir === street.dir), goal: !!g && now > 0 && steps(city.end(street), g) < now,
        })),
        goal: g?.kind ?? null, away: g ? now + 1 : 0, tram: this.tram && this.tram.in > 0 ? this.tram.in : null,
      },
    };
  }
  view(): CityView { return { things: this.things, goal: this.goal, tram: this.tram, blocks: this.blocks, trip: this.trip }; }
  override result(): GameResult { return { ...super.result(), ...this.more }; }
}
export { TRAM_MS, BLOCK_M };
