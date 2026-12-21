import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Activity } from '../src/analysis/types';
import { steadySpeed, stepSpeed } from '../src/engine/physics';
import { buildParts, Game, LANE_M, type GameEvent, type GamePlan, type Lane } from '../src/game/game';
import { getRoute, ROUTES } from '../src/world/route';

const saved = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) });
const { BIKES, buy, currentBike, gains, garage, payIn } = await import('../src/game/garage');

const FTP = 240; const KG = 83;
/** Ride a whole game at a share of FTP, steering for coins or for the hard road. */
function play(route: string, plan: GamePlan, power: (g: Game, t: number) => number, opts: { hard?: boolean; steer?: boolean; dt?: number; seed?: number } = {}) {
  const r = getRoute(route, true);
  const g = new Game(r, plan, FTP, KG, opts.seed ?? 5);
  const events: [GameEvent, string | undefined][] = [];
  const laps: { label: string; watts: number }[] = [];
  g.onEvent = (e, t) => { if (e !== 'coin') events.push([e, t]); };
  g.onChase = (_s, label, watts) => laps.push({ label, watts });
  let d = 0; let v = 7; let t = 0;
  const dt = opts.dt ?? 0.25;
  while (!g.done && t < 5000) {
    const w = power(g, t) * FTP;
    const grade = r.grade(d, g.on);
    v = stepSpeed(v, w, grade, KG, dt);
    const next = d + v * dt;
    const s = g.state(d);
    if (opts.hard && s.fork) g.lane = s.fork.side;
    else if (opts.steer) { const i = g.items.find((x) => !x.gone && x.d > d + 4 && x.kind === 'coin' && x.on === (g.on && r.along01(x.d, g.on) >= 0 ? g.on : null)); if (i) g.lane = i.lane; }
    v *= g.step(dt, d, { power: w, speed: v, distance: next, grade });
    d = next; t += dt;
  }
  return { g, events, laps, t, d, r: g.result() };
}
/** Someone reading the cops' pace off the screen and riding just above it. */
const smart = (g: Game) => (g.chasing ? Math.max(0.8, g.state(0).copWatts / FTP) + 0.05 : 0.62);

describe('forks', () => {
  it.each(ROUTES.map((r) => r.id))('leave and rejoin the main road smoothly on %s', (id) => {
    const r = getRoute(id, true);
    expect(r.forks.length).toBeGreaterThan(2);
    for (const f of r.forks) {
      expect(f.to).toBeLessThan(r.length);
      let last = r.at(f.from - 5);
      let lastH = r.height(f.from - 5);
      let top = 0;
      for (let d = f.from; d <= f.to + 5; d += 5) {
        const p = r.at(d, f); const h = r.height(d, f);
        const step = Math.hypot(p.x - last.x, p.z - last.z);
        expect(step).toBeGreaterThan(3.5); expect(step).toBeLessThan(7);
        expect(Math.abs(h - lastH)).toBeLessThan(1);
        const m = r.at(d);
        top = Math.max(top, Math.hypot(p.x - m.x, p.z - m.z));
        last = p; lastH = h;
      }
      expect(top).toBeGreaterThan(40);
      expect(r.gap(f.from, f)).toBeCloseTo(0, 1);
      expect(Math.max(...Array.from({ length: 80 }, (_, i) => r.grade(f.from + ((f.to - f.from) * i) / 80, f)))).toBeLessThan(17);
    }
    // The next split is found on every lap, and never overlaps the one before.
    let d = 0;
    for (let i = 0; i < r.forks.length * 2 + 1; i++) { const n = r.nextFork(d)!; expect(n.at).toBeGreaterThan(d); d = n.at + n.fork.to - n.fork.from; }
    expect(d).toBeGreaterThan(r.length * 2);
  });
  it('keep the ground level with both roads', async () => {
    const { Ground } = await import('../src/world/scenery');
    const r = getRoute('lake', true); const g = new Ground(r);
    for (const f of r.forks) for (let d = f.from; d < f.to; d += 40) for (const on of [f, null]) {
      const p = r.at(d, on);
      const under = r.height(d, on) - g.height(p.x, p.z);
      expect(under).toBeGreaterThan(0.1); expect(under).toBeLessThan(1.2);
    }
  });
  it('are not on the roads used outside the game', () => { expect(getRoute('lake').forks).toHaveLength(0); });
});

describe('getaway', () => {
  it('fits its parts to the time chosen, with rest after every chase', () => {
    for (const mins of [15, 30, 45]) {
      const p = buildParts({ mins, level: 'normal' });
      expect(p.reduce((a, x) => a + x.secs, 0)).toBe(mins * 60);
      expect(p[0].kind).toBe('warmup'); expect(p.at(-1)!.kind).toBe('home');
      p.forEach((x, i) => { if (x.kind === 'chase') { expect(p[i + 1].kind).toBe('cruise'); expect(p[i + 1].secs).toBeGreaterThanOrEqual(60); } });
      expect(p.filter((x) => x.kind === 'chase').length).toBeGreaterThanOrEqual(mins / 7.5);
    }
  });
  it.each(['lake', 'forest', 'climb'])('is won by outriding the cops and lost by slacking, on %s', (route) => {
    const plan = { mins: 30, level: 'normal' } as const;
    const win = play(route, plan, smart, { steer: true });
    expect(win.r.busts).toBe(0); expect(win.r.escapes).toBeGreaterThanOrEqual(4); expect(win.r.finished).toBe(true);
    expect(win.events.at(-1)![1]).toContain('Clean getaway');
    const lose = play(route, plan, () => 0.62);
    expect(lose.r.busts).toBeGreaterThanOrEqual(4); expect(lose.r.escapes).toBe(0);
    expect(win.r.points).toBeGreaterThan(lose.r.points * 2);
  });
  it('gives a narrow miss time to recover: 10% short is caught slowly, not at once', () => {
    let caught = 0;
    const r = play('lake', { mins: 30, level: 'normal' }, (g) => { if (g.chasing && g.part === 5) caught = Math.max(caught, g.t); return g.chasing ? 0.88 : 0.6; });
    expect(r.r.busts).toBeGreaterThan(0);
    expect(caught).toBeGreaterThan(45);
  });
  it('plays the same however long each step is', () => {
    const a = play('forest', { mins: 30, level: 'normal' }, smart, { dt: 0.1 }); const b = play('forest', { mins: 30, level: 'normal' }, smart, { dt: 1 });
    expect(b.r.escapes).toBe(a.r.escapes); expect(b.r.busts).toBe(a.r.busts);
  });
  it('pays for the hard road, coins and sprints', () => {
    const plan = { mins: 30, level: 'normal' } as const;
    const idle = play('lake', plan, smart); const coins = play('lake', plan, smart, { steer: true }); const hard = play('lake', plan, smart, { steer: true, hard: true });
    expect(coins.r.coins).toBeGreaterThan(idle.r.coins * 1.5);
    expect(hard.r.hardRoads).toBeGreaterThan(2);
    expect(hard.r.points).toBeGreaterThan(coins.r.points);
    const sprint = play('lake', plan, (g) => (g.trap ? 2 : smart(g)), { steer: true });
    expect(sprint.r.bestSprint).toBeGreaterThan(FTP * 1.8);
    console.log('30 min points', { idle: idle.r.points, coins: coins.r.points, hard: hard.r.points, sprint: sprint.r.points });
  });
  it('reports each chase with the power the cops rode', () => {
    const { laps } = play('lake', { mins: 15, level: 'easy' }, smart);
    expect(laps[0].label).toBe('Chase 1, got away');
    expect(laps[0].watts).toBeGreaterThan(FTP * 0.7); expect(laps[0].watts).toBeLessThan(FTP * 0.9);
  });
  it('never catches anyone while the trainer is disconnected', () => {
    const r = getRoute('lake', true); const g = new Game(r, { mins: 15, level: 'normal' }, FTP, KG, 1);
    while (!g.chasing) g.step(1, 0, { power: 150, speed: 0, distance: 0, grade: 0 });
    for (let i = 0; i < 60; i++) g.step(1, 0, { power: null, speed: 0, distance: 0, grade: 0 });
    expect(g.gap).toBe(70); expect(g.result().busts).toBe(0);
  });
  it('never blocks all three lanes, and slows you when you hit a barrier', () => {
    const { g } = play('lake', { mins: 15, level: 'normal' }, smart);
    expect(g.done).toBe(true);
    const r = getRoute('climb', true); const h = new Game(r, { mins: 45, level: 'normal' }, FTP, KG, 9); h.part = 2;
    const rows = new Map<number, number>();
    let hit = 1;
    for (let d = 0; d < 12_000; d += 4) { hit = Math.min(hit, h.step(0.4, d, { power: 200, speed: 10, distance: d + 4, grade: 0 })); for (const i of h.items) if (i.kind === 'block') rows.set(i.d, new Set(h.items.filter((x) => x.kind === 'block' && x.d === i.d).map((x) => x.lane)).size); if (h.part !== 2) { h.part = 2; h.t = 0; } }
    expect(rows.size).toBeGreaterThan(5); expect(Math.max(...rows.values())).toBeLessThan(3);
    expect(hit).toBe(0.88);
  });
  it('keeps the rider inside the three lanes', () => {
    const g = new Game(getRoute('lake', true), { mins: 15, level: 'normal' }, FTP, KG, 1);
    for (let i = 0; i < 5; i++) g.steer(1);
    expect(g.lane).toBe(1 satisfies Lane);
    g.step(1, 0, { power: 1, speed: 0, distance: 0, grade: 0 }); expect(g.x).toBeCloseTo(LANE_M);
  });
});

describe('garage', () => {
  beforeEach(() => garage.set({ points: 0, earned: 0, owned: ['runabout'], bike: 'runabout', paid: [], best: 0 }));
  const ride = (id: string, points: number) => ({ id, game: { points } }) as unknown as Activity;
  it('pays each ride once', () => { payIn(ride('a', 3000)); payIn(ride('a', 3000)); payIn({ id: 'b' } as Activity); expect(garage.get().points).toBe(3000); });
  it('sells only what can be afforded', () => {
    payIn(ride('a', 4500));
    expect(buy('dart')).toBe(false); expect(buy('goat')).toBe(true); expect(buy('goat')).toBe(false);
    expect(garage.get().points).toBe(500); expect(currentBike().id).toBe('goat');
  });
  it('gets faster as bikes get dearer', () => {
    const [stock, goat, dart, ...rest] = BIKES.map((b) => gains(b, FTP, KG));
    expect(stock.flat).toBeCloseTo(0);
    expect(goat.climb).toBeGreaterThan(dart.climb); expect(dart.flat).toBeGreaterThan(goat.flat); // two ways to specialise
    let last = Math.max(goat.flat + goat.climb, dart.flat + dart.climb);
    for (const g of rest) { expect(g.flat + g.climb).toBeGreaterThan(last); last = g.flat + g.climb; }
    expect(last).toBeLessThan(25);
    expect(steadySpeed(FTP, 0, KG)).toBeGreaterThan(8);
  });
});
