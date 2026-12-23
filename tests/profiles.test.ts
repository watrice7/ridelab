import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';

const saved = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v), removeItem: (k: string) => saved.delete(k) });
/** The app as it is after a reload. */
const load = async () => { vi.resetModules(); return { p: await import('../src/profiles'), s: await import('../src/settings'), d: await import('../src/data/db'), n: await import('../src/data/people') }; };
const ride = { id: 'a', start: 1, name: 'x' } as never;
beforeEach(() => saved.clear());

it('keeps what was there before profiles, and gives each new person a clean start', async () => {
  saved.set('ridelab.settings', JSON.stringify({ weightKg: 91, setUp: true }));
  const one = await load();
  expect(one.p.ME).toBe(''); expect(one.d.db.name).toBe('ridelab'); expect(one.s.settings.get()).toMatchObject({ weightKg: 91, heightM: 1.78, setUp: true });
  await one.d.db.activities.put(ride);
  one.p.rename('', 'Sam');
  const id = one.p.add();
  one.d.db.close();

  const two = await load();
  expect(two.p.ME).toBe(id); expect(two.s.settings.get()).toMatchObject({ weightKg: 75, setUp: false });
  two.s.settings.set({ weightKg: 60, setUp: true });
  expect(await two.n.rideCount(id)).toBe(0); expect(await two.n.rideCount('')).toBe(1);
  two.p.activate(''); two.d.db.close();

  const back = await load();
  expect(back.p.myName()).toBe('Sam'); expect(back.s.settings.get().weightKg).toBe(91); expect(await back.d.db.activities.count()).toBe(1);
  await back.n.deleteProfile(id);
  expect([...saved.keys()].some((k) => k.includes(id))).toBe(false); expect(back.p.profiles.get().list).toEqual([{ id: '', name: 'Sam' }]);
  expect(await back.d.db.activities.count()).toBe(1);
  expect(() => back.p.forget('')).toThrow(); expect(back.s.settings.get().weightKg).toBe(91);
  back.d.db.close();
});

it('cancelling a new profile goes back to someone who exists', async () => {
  const one = await load(); const id = one.p.add(); one.d.db.close();
  const two = await load(); await two.n.deleteProfile(id);
  expect((await load()).p.ME).toBe('');
});

it('shows US units', async () => {
  const f = await import('../src/ui/format');
  expect(f.mph(10)).toBe('22.4'); expect(f.miles(16_093)).toBe('10.0'); expect(f.feet(150)).toBe('492'); expect(f.feet(1000)).toBe('3,281');
  expect(f.far(200)).toEqual({ figure: '660', unit: 'ft' }); expect(f.far(5000)).toEqual({ figure: '3.1', unit: 'mi' });
  const { dragOf, CW } = await import('../src/engine/physics');
  expect(dragOf({ heightM: 1.78 })).toBeCloseTo(CW); expect(dragOf({ heightM: 1.93 }) / CW).toBeCloseTo(1.06, 2);
});
