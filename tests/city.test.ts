import { describe, expect, it } from 'vitest';
import { stepSpeed } from '../src/engine/physics';
import { CityGame } from '../src/game/cityGame';
import type { GameEvent, GamePlan } from '../src/game/game';
import { city, NX, NZ, steps, STEP, Trip, turned, type Dir, type Street, type Turn } from '../src/world/city';

const FTP = 240; const KG = 83;
const all: Street[] = [];
for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) for (const dir of [0, 1, 2, 3] as Dir[]) if (city.exists({ i, j, dir })) all.push({ i, j, dir });

type Pick = (g: CityGame) => Turn;
const wander: Pick = (g) => { const o = g.trip.options(g.trip.street).filter((x) => !g.blocks.some((b) => b.i === x.street.i && b.j === x.street.j && b.dir === x.street.dir)); return o[(g.trip.current * 7) % o.length].turn; };
/** Head for whatever the map points at, round any roadblock. */
const seek: Pick = (g) => { const o = g.state(0).city!.options.filter((x) => !x.blocked); return (o.find((x) => x.goal) ?? o[0]).turn; };
const steep: Pick = (g) => g.state(0).city!.options.find((x) => x.worth === 3)?.turn ?? wander(g);
function play(plan: GamePlan, power: (g: CityGame) => number, pick: Pick, opts: { dt?: number; seed?: number; dodge?: boolean } = {}) {
  const g = new CityGame(new Trip(), plan, FTP, KG, opts.seed ?? 4);
  const events: [GameEvent, string | undefined][] = [];
  g.onEvent = (e, t) => events.push([e, t]);
  const dt = opts.dt ?? 0.25;
  let d = 0; let v = 7; let t = 0; let work = 0;
  while (!g.done && t < 5000) {
    const w = power(g) * FTP; const grade = g.trip.grade(d);
    v = stepSpeed(v, w, grade, KG, dt);
    const next = d + v * dt;
    if (g.trip.toJunction(d) < 32 && !g.trip.settled) g.take(pick(g));
    else if (opts.dodge !== false && !g.trip.settled) {
      // Someone paying attention: into the lane with a coin, never into one with something in the way.
      const s = g.trip.street; const m = d - s.start + 10;
      const near = g.things.filter((x) => !x.gone && x.m > m + 1 && x.m < m + (x.kind === 'taxi' ? 60 : 28) && x.street.dir === s.dir && x.street.i === s.i && x.street.j === s.j);
      const first = Math.min(...near.filter((x) => x.kind === 'crate').map((x) => x.m));
      const bad = new Set(near.filter((x) => (x.kind === 'taxi' || (x.kind === 'crate' && x.m < first + 6))).map((x) => x.lane));
      const want = near.find((x) => x.kind === 'coin' && !bad.has(x.lane))?.lane ?? g.lane;
      g.take(bad.has(want) ? ([0, 1, -1] as Turn[]).find((l) => !bad.has(l))! : want);
    }
    v *= g.step(dt, d, { power: w, speed: v, distance: next, grade });
    d = next; t += dt; work += w * dt;
  }
  return { g, r: g.result(), events, d, t, watts: work / t };
}
const smart = (g: CityGame) => (g.chasing ? Math.max(0.8, g.state(0).copWatts / FTP) + 0.05 : 0.62);
const plan = { mins: 30, level: 'normal' } as const;

describe('the city map', () => {
  it('has streets that can be ridden, with flat junctions and hills worth taking', () => {
    const worth = { 1: 0, 2: 0, 3: 0 };
    for (const s of all) {
      worth[city.worth(s)]++;
      const L = city.length(s);
      expect(L).toBeGreaterThan(80);
      for (let m = 0; m < L; m += 4) { const g = ((city.height(s, m + 4) - city.height(s, m)) / 4) * 100; expect(Math.abs(g), `${city.name(s)} at ${m}`).toBeLessThan(19); }
      expect(city.height(s, 12)).toBeCloseTo(city.height(s, 0)); expect(city.height(s, L - 12)).toBeCloseTo(city.height(s, L));
      const back: Street = { ...city.end(s), dir: turned(turned(s.dir, 1), 1) };
      expect(city.key(back)).toBe(city.key(s));
      expect(city.height(back, 30)).toBeCloseTo(city.height(s, L - 30));
    }
    expect(worth[3]).toBeGreaterThan(12); expect(worth[2]).toBeGreaterThan(40); expect(worth[1]).toBeGreaterThan(worth[2]);
  });
  it('never leaves you without a way on', () => { for (const s of all) expect(new Trip(s).options(s).length).toBeGreaterThan(0); });
});

describe('riding through it', () => {
  it('turns smoothly in the direction asked for', () => {
    const t = new Trip();
    let seed = 1;
    let last = t.at(0); let lastH = t.height(0);
    const turns = { '-1': 0, 0: 0, 1: 0 };
    for (let d = 0.5; d < 12_000; d += 0.5) {
      if (d % 5 === 0) { seed = (seed * 16807) % 2147483647; t.choose(((seed % 3) - 1) as Turn); }
      const before = t.street;
      if (t.advance(d) === 'street') {
        const s = t.street;
        turns[before.turn]++;
        expect(s.dir).toBe(turned(before.dir, before.turn));
        expect({ i: s.i, j: s.j }).toEqual(city.end(before));
        // A right turn really is to the right.
        const [fx, fz] = STEP[before.dir]; const [gx, gz] = STEP[s.dir];
        expect(-fz * gx + fx * gz).toBe(before.turn);
      }
      const p = t.at(d); const h = t.height(d);
      expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeCloseTo(0.5, 1);
      expect(Math.abs(Math.sin(p.heading - last.heading))).toBeLessThan(0.06);
      expect(Math.sin(p.heading) * (p.x - last.x) + Math.cos(p.heading) * (p.z - last.z)).toBeGreaterThan(0.45);
      expect(Math.abs(h - lastH)).toBeLessThan(0.1);
      last = p; lastH = h;
    }
    expect(Math.min(...Object.values(turns))).toBeGreaterThan(15);
  });
  it('does not change the road under the wheels once a turn is settled', () => {
    const t = new Trip();
    const edge = t.toJunction(0);
    t.choose(1); t.advance(edge - 5);
    const p = t.at(edge + 8); t.choose(-1);
    expect(t.at(edge + 8)).toEqual(p);
  });
});

describe('city escape', () => {
  it('is won by outriding the cops and lost by slacking', () => {
    const win = play(plan, smart, wander); const lose = play(plan, () => 0.62, wander);
    expect(win.r.busts).toBe(0); expect(win.r.escapes).toBeGreaterThanOrEqual(4); expect(win.r.finished).toBe(true);
    expect(lose.r.busts).toBeGreaterThanOrEqual(3);
    expect(win.r.points).toBeGreaterThan(lose.r.points * 1.5);
  });
  it('pays for choosing well, and still asks for work when chases end at a hideout', () => {
    const mean = (pick: Pick) => { const all = [1, 2, 3, 4, 5, 6].map((seed) => play(plan, smart, pick, { seed })); const avg = (f: (x: (typeof all)[0]) => number) => all.reduce((a, x) => a + f(x), 0) / all.length; return { points: avg((x) => x.r.points), hard: avg((x) => x.r.hardRoads), drops: avg((x) => x.r.deliveries!), hides: avg((x) => x.r.hideouts!), busts: avg((x) => x.r.busts), watts: avg((x) => x.watts) }; };
    const a = mean(wander); const b = mean(seek); const c = mean(steep);
    expect(b.drops).toBeGreaterThan(2); expect(b.hides).toBeGreaterThan(1.5);
    expect(b.points).toBeGreaterThan(a.points); expect(c.hard).toBeGreaterThan(a.hard * 1.5);
    expect(b.watts).toBeGreaterThan(a.watts * 0.9);
    for (const x of [a, b, c]) { expect(x.busts).toBeLessThan(1.5); expect(x.points).toBeGreaterThan(6000); expect(x.points).toBeLessThan(18_000); }
  });
  it('plays the same however long each step is', () => {
    const a = play(plan, smart, seek, { dt: 0.1 }); const b = play(plan, smart, seek, { dt: 0.5 });
    expect(b.r.busts).toBe(0); expect(a.r.busts).toBe(0); expect(b.r.escapes).toBe(a.r.escapes);
  });
  it('can be beaten to the junction by a tram, or not', () => {
    const fast = play(plan, (g) => (g.tram ? 2.2 : smart(g)), wander); const slow = play(plan, smart, wander);
    expect(fast.r.trams).toBeGreaterThan(1); expect(slow.r.trams).toBeLessThan(fast.r.trams!);
  });
  it('always leaves one open way out, and never fills all three lanes', () => {
    for (const seed of [1, 2, 3]) {
      const g = new CityGame(new Trip(), { mins: 45, level: 'normal' }, FTP, KG, seed);
      let blocked = 0;
      for (let d = 0; d < 16_000; d += 4) {
        if (!g.chasing) { g.part = 1; } g.t = 0; g.gap = 80;
        g.step(0.4, d, { power: 230, speed: 10, distance: d + 4, grade: 0 });
        const o = g.state(d + 4).city!.options;
        blocked += o.filter((x) => x.blocked).length;
        expect(o.some((x) => !x.blocked)).toBe(true);
        const rows = new Map<string, Set<number>>();
        for (const t of g.things) if (t.kind === 'crate') { const k = `${t.street.i},${t.street.j},${t.street.dir},${t.m}`; rows.set(k, (rows.get(k) ?? new Set()).add(t.lane)); }
        for (const r of rows.values()) expect(r.size).toBeLessThan(3);
        expect(g.things.length).toBeLessThan(140);
      }
      expect(blocked).toBeGreaterThan(20);
    }
  });
  it('can be ridden up every street on an easy spin', () => {
    for (const s of all) {
      const t = new Trip(s); let v = 0; let d = 0; let secs = 0;
      while (t.toJunction(d) > 0 && secs < 400) { v = stepSpeed(v, 70, t.grade(d), 95, 0.1); d += v * 0.1; secs += 0.1; }
      expect(secs, `${city.name(s)} ${s.i},${s.j},${s.dir}`).toBeLessThan(400);
    }
  });
  it('counts a close call only when you dodge a taxi late', () => {
    const meet = (dodgeAt: number | null, start: -1 | 0) => {
      const g = new CityGame(new Trip(), plan, 240, 83, 5);
      g.things = [{ street: g.trip.street, m: 80, lane: -1, kind: 'taxi' }];
      g.take(start); g.x = start * 2.2;
      let hit = false; g.onEvent = (_e, text) => { if (text === 'You hit a taxi') hit = true; };
      for (let d = 0; d < 70; d += 0.8) { const taxi = g.things[0]; if (dodgeAt !== null && taxi && taxi.m - (d + 10) < dodgeAt) g.take(0); g.step(0.1, d, { power: 200, speed: 8, distance: d + 0.8, grade: 0 }); }
      return [g.result().closeCalls, hit];
    };
    expect(meet(null, 0)).toEqual([0, false]);
    expect(meet(null, -1)).toEqual([0, true]);
    expect(meet(20, -1)).toEqual([1, false]);
  });
  it('never puts a goal on top of you', () => { const g = play(plan, smart, seek).g; expect(g.goal === null || steps(g.goal, g.trip.street) >= 0).toBe(true); });
});
