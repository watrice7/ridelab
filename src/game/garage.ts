import type { Activity } from '../analysis/types';
import { CW, steadySpeed } from '../engine/physics';
import { keyFor, ME } from '../profiles';
import { createSavedStore } from '../store';

/** Bikes make the rider faster in the game. The trainer still feels the same, and other rides are not affected. */
export interface Bike { id: string; name: string; about: string; price: number; kgOff: number; aero: number; frame: string; trim: string; deep?: boolean }
export const BIKES: Bike[] = [
  { id: 'runabout', name: 'Runabout', about: 'It rolls. That is the best thing about it.', price: 0, kgOff: 0, aero: 1, frame: '#f5c400', trim: '#23292e' },
  { id: 'goat', name: 'Mountain Goat', about: 'Stripped bare for the hard roads.', price: 4000, kgOff: 4, aero: 0.99, frame: '#2fae66', trim: '#23292e' },
  { id: 'dart', name: 'Dart', about: 'Cuts the wind on flat ground.', price: 9000, kgOff: 1, aero: 0.92, frame: '#2f7de0', trim: '#e9ecef', deep: true },
  { id: 'midnight', name: 'Midnight', about: 'Light, quick and hard to spot.', price: 18000, kgOff: 5, aero: 0.92, frame: '#3a2f73', trim: '#d14fd0', deep: true },
  { id: 'comet', name: 'Comet', about: 'The cops have a poster of this one.', price: 35000, kgOff: 7, aero: 0.87, frame: '#e2452f', trim: '#f5c400', deep: true },
  { id: 'ghost', name: 'Ghost', about: 'Officially, it does not exist.', price: 70000, kgOff: 9, aero: 0.82, frame: '#eef4f6', trim: '#19b5c9', deep: true },
];

export interface Garage { points: number; earned: number; owned: string[]; bike: string; paid: string[]; best: number }
export const garage = createSavedStore<Garage>(keyFor(ME, 'garage'), { points: 0, earned: 0, owned: ['runabout'], bike: 'runabout', paid: [], best: 0 });
export const currentBike = () => BIKES.find((b) => b.id === garage.get().bike) ?? BIKES[0];

/** Pay a ride's points in, once, however many times the ride is saved or recovered. */
export function payIn(a: Activity) {
  const g = garage.get();
  if (!a.game || g.paid.includes(a.id)) return;
  garage.set({ points: g.points + a.game.points, earned: g.earned + a.game.points, best: Math.max(g.best, a.game.points), paid: [...g.paid, a.id].slice(-300) });
}
export function buy(id: string): boolean {
  const g = garage.get();
  const b = BIKES.find((x) => x.id === id);
  if (!b || g.owned.includes(id) || g.points < b.price) return false;
  garage.set({ points: g.points - b.price, owned: [...g.owned, id], bike: id });
  return true;
}
export function choose(id: string) { if (garage.get().owned.includes(id)) garage.set({ bike: id }); }

/** How much faster a bike is at FTP, in percent, on the flat and on a 6% climb. */
export function gains(b: Bike, ftp: number, kg: number) {
  const pct = (grade: number) => (steadySpeed(ftp, grade, kg - b.kgOff, CW * b.aero) / steadySpeed(ftp, grade, kg) - 1) * 100;
  return { flat: pct(0), climb: pct(6) };
}
