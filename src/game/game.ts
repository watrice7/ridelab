import type { GameResult } from '../analysis/types';
import type { CityState } from './cityGame';
import { CW, stepSpeed } from '../engine/physics';
import type { Fork, Road } from '../world/route';

export type Level = 'easy' | 'normal' | 'hard';
export interface GamePlan { mins: number; level: Level }
export const LEVELS: Record<Level, { name: string; pace: number }> = {
  easy: { name: 'Easy', pace: 0.85 }, normal: { name: 'Normal', pace: 1 }, hard: { name: 'Hard', pace: 1.08 },
};
export const LANE_M = 2.2;
export type Lane = -1 | 0 | 1;
export interface Item { d: number; lane: Lane; kind: 'coin' | 'block'; on: Fork | null; gone?: boolean }

export interface Part { kind: 'warmup' | 'cruise' | 'chase' | 'home'; secs: number; stars: number; pace: number }
/** Chases get longer and faster: [seconds, share of FTP the cops ride at, seconds of rest afterwards] */
const CHASES: [number, number, number][] = [[75, 0.92, 100], [90, 0.97, 110], [120, 1, 130], [150, 1.02, 150], [120, 1.08, 150]];
const START_GAP = 70;
const AWAY = 150;
const COIN = 5;

export function buildParts(plan: GamePlan): Part[] {
  const quick = plan.mins <= 15;
  const warm = quick ? 180 : 240;
  const home = 150;
  let left = plan.mins * 60 - warm - home;
  const out: Part[] = [{ kind: 'warmup', secs: warm, stars: 0, pace: 0 }];
  for (let i = 0; ; i++) {
    const n = i < CHASES.length ? i : 2 + ((i - 2) % 3);
    const [secs, pace, rest] = CHASES[n];
    if (left < secs + 60) break;
    const pause = Math.min(rest, left - secs);
    out.push({ kind: 'chase', secs, stars: n + 1, pace: pace * LEVELS[plan.level].pace }, { kind: 'cruise', secs: pause, stars: 0, pace: 0 });
    left -= secs + pause;
  }
  out.at(-1)!.secs += left;
  out.push({ kind: 'home', secs: home, stars: 0, pace: 0 });
  return out;
}

export type GameEvent = 'coin' | 'block' | 'chase' | 'away' | 'busted' | 'fork' | 'trap' | 'home' | 'done' | 'close';
export interface GameState {
  part: Part['kind'] | 'done'; left: number; stars: number;
  gap: number; copWatts: number; loot: number; stash: number; lane: Lane;
  fork: { in: number; side: 1 | -1 } | null; hard: boolean; trap: { in: number; inside: boolean } | null;
  city?: CityState;
}
interface Input { power: number | null; speed: number; distance: number; grade: number }

/** The rules of the getaway game. It knows nothing about Bluetooth, drawing or the screen. */
export class Game {
  readonly parts: Part[];
  part = 0;
  /** Seconds into the current part. */
  t = 0;
  lane: Lane = 0;
  /** Metres right of the middle of the road, easing towards the chosen lane. */
  x = 0;
  /** The road taken at the last split: the hard one, or null for the main road. */
  on: Fork | null = null;
  items: Item[] = [];
  gap = START_GAP;
  loot = 0;
  stash = 0;
  trap: { from: number; to: number } | null = null;
  onEvent?: (e: GameEvent, text?: string) => void;
  /** Who is chasing, in the game's own words. */
  protected words = { go: 'Cops behind you. Go!', all: 'Every unit in town is after you', caught: 'Busted' };
  /** A chase ended: how long it was, what happened, and the power the cops averaged. */
  onChase?: (secs: number, label: string, watts: number) => void;
  private copSpeed = 0;
  /** The chasers' air drag. */
  cw = CW;
  private copPace = 1;
  private copWatts = 0;
  private copJoules = 0;
  private filled = 250;
  private nextFork: { fork: Fork; at: number } | null;
  protected trapDone = false;
  /** Length of the step being worked out. */
  protected dt = 0;
  protected recent: number[] = [];
  private trapBest = 0;
  private hardUntil = -1;
  protected rnd: () => number;
  protected tally = { escapes: 0, busts: 0, coins: 0, hardRoads: 0, bestSprint: 0 };

  constructor(readonly route: Road, readonly plan: GamePlan, protected ftp: number, private kg: number, seed = Math.random() * 2 ** 31) {
    this.parts = buildParts(plan);
    this.nextFork = route.nextFork(0);
    let a = seed >>> 0;
    this.rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  get now(): Part | undefined { return this.parts[this.part]; }
  get chasing() { return this.now?.kind === 'chase'; }
  get done() { return this.part >= this.parts.length; }
  steer(by: 1 | -1) { this.lane = Math.max(-1, Math.min(1, this.lane + by)) as Lane; }

  /** Move the game on. Returns what to multiply the rider's speed by: below 1 after hitting a barrier. */
  step(dt: number, from: number, i: Input): number {
    this.dt = dt;
    this.x += Math.max(-5 * dt, Math.min(5 * dt, this.lane * LANE_M - this.x));
    this.recent.push(i.power ?? 0);
    while (this.recent.length * dt > 3) this.recent.shift();
    this.split(from, i.distance);
    this.fill(i.distance);
    const scale = this.collide(from, i.distance);
    this.sprint(from, i.distance);
    this.chase(dt, i);
    this.t += dt;
    const p = this.now;
    if (p && this.t >= p.secs) {
      if (p.kind === 'chase') this.away(); else this.next();
    }
    return scale;
  }

  protected points(n: number) { this.loot += n * (this.on && this.hardUntil > 0 ? 2 : 1); }
  protected bank() { this.stash += this.loot; this.loot = 0; }
  protected next(carry = 0) {
    this.part++;
    this.t = 0;
    this.trapDone = false;
    const p = this.now;
    if (!p) { this.finishLine(); return; }
    p.secs += carry;
    if (p.kind === 'chase') { this.gap = START_GAP; this.copSpeed = 0; this.copJoules = 0; this.onEvent?.('chase', p.stars > 3 ? this.words.all : this.words.go); }
    if (p.kind === 'home') this.onEvent?.('home', 'The hideout is close. Spin easy.');
  }
  private finishLine() {
    const clean = this.tally.busts === 0 && this.tally.escapes > 0;
    if (clean) this.loot += 500;
    this.bank();
    this.onEvent?.('done', clean ? 'Clean getaway. 500 bonus points.' : 'You made it to the hideout.');
  }

  protected away(how = 'You lost them.') {
    const p = this.now!;
    const n = 250 * p.stars;
    this.tally.escapes++;
    this.points(n);
    const text = `${how} ${this.loot.toLocaleString('en-GB')} points stashed.`;
    this.bank();
    this.copPace = Math.min(1.12, this.copPace + (this.gap > 110 ? 0.03 : 0.01));
    this.endChase('got away', 'away', text);
  }
  protected endChase(how: string, e: GameEvent, text: string) {
    const left = Math.max(0, this.now!.secs - this.t);
    this.onChase?.(Math.round(this.t), `Chase ${this.tally.escapes + this.tally.busts}, ${how}`, Math.round(this.copJoules / Math.max(1, this.t)));
    this.onEvent?.(e, text);
    this.next(left);
  }

  /** The cops ride like a person would at their power, on your road, so hills slow them as they slow you. */
  private chase(dt: number, i: Input) {
    const p = this.now;
    if (p?.kind !== 'chase') return;
    this.copWatts = p.pace * this.copPace * (1 + 0.07 * Math.sin((this.t / 45) * Math.PI * 2)) * this.ftp;
    this.copJoules += this.copWatts * dt;
    if (i.power === null) return; // the trainer dropped out: nobody gets caught by a Bluetooth fault
    if (this.copSpeed === 0) this.copSpeed = i.speed;
    this.copSpeed = stepSpeed(this.copSpeed, this.copWatts, i.grade, this.kg, dt, this.cw);
    this.gap += (i.speed - this.copSpeed) * dt;
    if (this.gap >= AWAY) this.away();
    else if (this.gap <= 0) {
      this.tally.busts++;
      const lost = this.loot;
      this.loot = 0;
      this.copPace = Math.max(0.8, this.copPace - 0.06);
      this.endChase('busted', 'busted', lost ? `${this.words.caught}. They took ${lost.toLocaleString('en-GB')} points.` : `${this.words.caught}. Nothing on you this time.`);
    }
  }

  /** At a split, the lane you are in decides the road. */
  protected split(from: number, to: number) {
    const f = this.nextFork;
    if (f && to >= f.at && from < f.at) {
      this.on = this.lane === f.fork.side ? f.fork : null;
      if (this.on) { this.hardUntil = f.at + f.fork.to - f.fork.from; this.onEvent?.('fork', 'Hard road. Double points until the bottom.'); }
      this.nextFork = this.route.nextFork(to);
    }
    if (this.hardUntil > 0 && to >= this.hardUntil) {
      this.points(75);
      this.hardUntil = -1;
      this.tally.hardRoads++;
      this.onEvent?.('fork', '150 points for the hard road');
    }
  }

  protected fill(d: number) {
    this.items = this.items.filter((i) => i.d > d - 12);
    const lane = () => (Math.floor(this.rnd() * 3) - 1) as Lane;
    const add = (at: number, l: Lane, kind: Item['kind'], on: Fork | null = null) => this.items.push({ d: at, lane: l, kind, on });
    while (this.filled < d + 450 && !this.done) {
      const at = this.filled;
      const f = this.route.nextFork(at - 1);
      if (f && f.at < at + 130) {
        // The hard road is where the good stuff is. The main road stays bare.
        let l = lane();
        const end = f.at + f.fork.to - f.fork.from;
        for (let k = f.at + 110; k < end - 60; k += 14) { if (this.rnd() < 0.2) l = Math.max(-1, Math.min(1, l + (this.rnd() < 0.5 ? 1 : -1))) as Lane; add(k, l, 'coin', f.fork); }
        this.filled = end + 60;
        continue;
      }
      const l = lane();
      const blocks = this.part > 0 && this.now?.kind !== 'home' && this.rnd() < 0.45;
      if (blocks) {
        const free = lane();
        for (const x of [-1, 0, 1] as Lane[]) if (x !== free && (this.rnd() < 0.75 || x === l)) add(at + 30, x, 'block');
        for (let k = 0; k < 4; k++) add(at + 30 + k * 8, free, 'coin');
      } else {
        const to = lane();
        for (let k = 0; k < 7; k++) add(at + k * 9, k < 4 ? l : to, 'coin');
      }
      this.filled = at + 110 + this.rnd() * 90;
    }
  }

  protected collide(from: number, to: number): number {
    let scale = 1;
    for (const i of this.items) {
      if (i.gone || i.d <= from || i.d > to) continue;
      const mine = this.on && this.route.along01(i.d, this.on) >= 0 ? this.on : null;
      if (i.on !== mine || Math.abs(this.x - i.lane * LANE_M) > 1.15) continue;
      i.gone = true;
      if (i.kind === 'coin') { this.tally.coins++; this.points(COIN); this.onEvent?.('coin'); } else { scale = 0.88; this.onEvent?.('block', 'You clipped a barrier'); }
    }
    return scale;
  }

  /** Once per quiet stretch, a speed camera worth sprinting for. */
  protected sprint(from: number, to: number) {
    const p = this.now;
    if (!this.trap && p?.kind === 'cruise' && !this.trapDone && this.t > p.secs * 0.35 && p.secs - this.t > 40) {
      const f = this.route.nextFork(to);
      if ((!f || f.at > to + 480) && !(this.on && this.route.along01(to + 220, this.on) >= 0)) { this.trap = { from: to + 220, to: to + 370 }; this.trapDone = true; this.trapBest = 0; }
    }
    const z = this.trap;
    if (!z) return;
    if (to >= z.from) this.trapBest = Math.max(this.trapBest, this.recent.reduce((a, b) => a + b, 0) / Math.max(1, this.recent.length));
    if (to >= z.to && from < z.to) {
      const n = Math.round(Math.max(0, Math.min(1.5, this.trapBest / this.ftp - 1)) * 300);
      this.tally.bestSprint = Math.max(this.tally.bestSprint, Math.round(this.trapBest));
      this.points(n);
      this.trap = null;
      this.onEvent?.('trap', n ? `Sprint: ${Math.round(this.trapBest)} W, ${n} points` : 'Sprint above your FTP to score here');
    }
  }

  state(distance: number): GameState {
    const f = this.nextFork;
    const away = f ? f.at - distance : Infinity;
    const p = this.now;
    return {
      part: p?.kind ?? 'done', left: p ? Math.max(0, p.secs - this.t) : 0, stars: p?.stars ?? 0,
      gap: this.gap, copWatts: this.copWatts, loot: this.loot, stash: this.stash, lane: this.lane,
      fork: f && away < 280 ? { in: away, side: f.fork.side } : null, hard: this.hardUntil > 0,
      trap: this.trap ? { in: Math.max(0, this.trap.from - distance), inside: distance >= this.trap.from } : null,
    };
  }

  /** What the ride is worth if it ended now. Points in hand are lost if you stop in the middle of a chase. */
  result(): GameResult {
    return { points: this.stash + (this.chasing ? 0 : this.loot), mins: this.plan.mins, level: this.plan.level, finished: this.done, ...this.tally };
  }
}
