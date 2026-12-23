import { describe, expect, it } from 'vitest';
import { dialScale, effort } from '../src/engine/effort';

import { LIBRARY, TYPES } from '../src/engine/library';
import { plannedLoad, totalSecs } from '../src/engine/workout';
import { climbAhead, getRoute, Route, ROUTES } from '../src/world/route';
import { Ground, placeProps, STOCK } from '../src/world/scenery';

const ftp = 240;
describe('what the dashboard asks for', () => {
  it('compares you with the workout target', () => {
    expect(effort({ watts: 180, ftp, target: 220 })).toMatchObject({ mood: 'push', say: 'Add 40 W', off: -40 });
    expect(effort({ watts: 222, ftp, target: 220 })).toMatchObject({ mood: 'on', say: 'On target', flash: false });
    expect(effort({ watts: 260, ftp, target: 220 })).toMatchObject({ mood: 'ease', say: 'Back off 40 W' });
  });
  it('gives you a moment when the target changes', () => {
    expect(effort({ watts: 120, ftp, target: 281, age: 2 })).toMatchObject({ mood: 'build', say: 'Build to 281 W' });
    expect(effort({ watts: 281, ftp, target: 120, age: 2 }).say).toBe('Ease down to 120 W');
    expect(effort({ watts: 120, ftp, target: 281, age: 6 }).mood).toBe('push');
  });
  it('lights up when you are really working', () => {
    expect(effort({ watts: 281, ftp, target: 281 })).toMatchObject({ mood: 'burn', flash: false });
    expect(effort({ watts: 325, ftp, target: 324 })).toMatchObject({ mood: 'burn', flash: true });
    expect(effort({ watts: 200, ftp }).mood).toBe('free');
    expect(effort({ watts: 300, ftp }).mood).toBe('burn');
    expect(effort({ watts: 400, ftp })).toMatchObject({ mood: 'burn', flash: true, say: 'Flat out' });
    expect(effort({ watts: 150, ftp, sprint: true }).say).toBe('Sprint now');
  });
  it('warns you when you are about to be caught, and not when you are riding away', () => {
    expect(effort({ watts: 190, ftp, chase: { gap: 15, pace: 235 } })).toMatchObject({ mood: 'danger', flash: true, say: 'More power, 45 W' });
    expect(effort({ watts: 190, ftp, chase: { gap: 90, pace: 235 } })).toMatchObject({ mood: 'push', flash: false });
    expect(effort({ watts: 270, ftp, chase: { gap: 90, pace: 235 } }).say).toBe('Pulling away');
    expect(effort({ watts: 250, ftp, chase: { gap: 10, pace: 235 } }).mood).toBe('burn');
  });
  it('fills the lights blue, green, then red', () => {
    const l = (watts: number) => effort({ watts, ftp, target: 200 }).lights;
    expect(l(80)).toBe(0); expect(l(190)).toBe(5); expect(l(200)).toBeGreaterThan(5); expect(l(200)).toBeLessThan(10); expect(l(300)).toBe(15);
    let last = 0; for (let w = 0; w < 400; w += 5) { expect(l(w)).toBeGreaterThanOrEqual(last); last = l(w); }
  });
  it('has a dial with readable figures for any rider', () => {
    for (const f of [80, 120, 160, 240, 320, 420]) { const { max, step } = dialScale(f); expect(max / step).toBeGreaterThanOrEqual(6); expect(max / step).toBeLessThanOrEqual(13); expect(max).toBeGreaterThanOrEqual(f * 1.9); expect(max % step).toBe(0); }
  });
});

describe('the workout library', () => {
  it('has something for every kind, each with its own id', () => {
    for (const t of TYPES) expect(LIBRARY.some((w) => w.focus === t.focus), t.focus).toBe(true);
    for (const w of LIBRARY) expect(TYPES.some((t) => t.focus === w.focus), w.name).toBe(true);
    expect(new Set(LIBRARY.map((w) => w.id)).size).toBe(LIBRARY.length);
  });
  it('is as long and as hard as it says', () => {
    for (const w of LIBRARY) { const t = totalSecs(w) / 60; const { intensity } = plannedLoad(w); expect(t, w.name).toBeGreaterThanOrEqual(28); expect(t, w.name).toBeLessThanOrEqual(95); expect(intensity, w.name).toBeLessThan(1.02); if (w.focus === 'Recovery') expect(intensity).toBeLessThan(0.56); }
    expect(totalSecs(LIBRARY.find((w) => w.id === 'anaerobic-20-10')!) / 60).toBe(36);
    expect(totalSecs(LIBRARY.find((w) => w.id === 'sweetspot-5x6')!) / 60).toBeCloseTo(50.5);
  });
});
describe('climbs ahead', () => {
  it('finds the big one and counts it down', () => {
    const r = getRoute('climb');
    const start = climbAhead(r, 0)!; expect(start.in).toBeGreaterThan(100); expect(start.left).toBeGreaterThan(8000); expect(start.grade).toBeGreaterThan(5);
    const on = climbAhead(r, 5000)!; expect(on.in).toBe(0); expect(on.left).toBeLessThan(5200); expect(on.done).toBeGreaterThan(0.3); expect(on.done).toBeLessThan(0.7);
    expect(climbAhead(r, 5500)!.left).toBeLessThan(on.left);
    expect(climbAhead(r, 11_000)).toBeNull(); // nothing but downhill
  });
  it('always makes sense, everywhere on every route', () => {
    for (const { id } of ROUTES) { const r = getRoute(id); for (let d = 0; d < r.length * 1.5; d += 170) { const c = climbAhead(r, d); if (c) { expect(c.left).toBeGreaterThan(0); expect(c.in).toBeLessThanOrEqual(5100); expect(c.grade).toBeGreaterThan(0); expect(c.done).toBeGreaterThanOrEqual(0); expect(c.done).toBeLessThanOrEqual(1); } } }
  });
});
describe('the Italian routes', () => {
  it.each(['toscana', 'dolomiti'])('keep everything off the road on %s', (id) => {
    const r = new Route(ROUTES.find((x) => x.id === id)!); const g = new Ground(r); const seen = new Set<string>();
    for (const at of [0.1, 0.45, 0.8]) { const p = r.at(at * r.length); for (const x of placeProps(g, Math.floor(p.x / 240), Math.floor(p.z / 240))) { seen.add(x.kind); expect(STOCK[r.def.theme.land!][x.kind], x.kind).toBeGreaterThan(0); expect(r.nearest(x.x, x.z)?.dist ?? 99, x.kind).toBeGreaterThan(x.kind === 'farm' || x.kind === 'chalet' ? 15 : 6); } }
    expect(seen.size).toBeGreaterThan(5);
    expect(g.landmarks.length).toBeGreaterThan(2);
  });
});
