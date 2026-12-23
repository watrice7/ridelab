import { createStore } from './store';

/** People sharing this device. Each has their own settings, rides, workouts and garage; paired devices are shared. */
export interface Profile { id: string; name: string }
interface Saved { active: string; list: Profile[] }

const KEY = 'ridelab.profiles';
/** The first profile has an empty id and keeps the names used before there were profiles, so its rides stay where they are. */
const FIRST: Saved = { active: '', list: [{ id: '', name: '' }] };
function read(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY)!) as Saved | null;
    if (s?.list.length) return { list: s.list, active: s.list.some((p) => p.id === s.active) ? s.active : s.list[0].id };
  } catch { /* nothing saved, or unreadable: use the first profile */ }
  return FIRST;
}
export const profiles = createStore<Saved>(read());
/** Whose data this page has open. It never changes while the page lives: switching loads the app again. */
export const ME = profiles.get().active;

export const keyFor = (id: string, name: string) => (id ? `ridelab.${id}.${name}` : `ridelab.${name}`);
export const dbFor = (id: string) => (id ? `ridelab.${id}` : 'ridelab');
export const nameOf = (p: Profile) => p.name || 'Rider';
export const myName = () => nameOf(profiles.get().list.find((p) => p.id === ME)!);

/** Starts from what is saved, so a second window cannot undo a change made in the first. */
function change(f: (s: Saved) => Saved) {
  const next = f(read());
  localStorage.setItem(KEY, JSON.stringify(next));
  profiles.set({ list: next.list });
}
export const rename = (id: string, name: string) => change((s) => ({ ...s, list: s.list.map((p) => (p.id === id ? { id, name } : p)) }));
export const activate = (active: string) => change((s) => ({ ...s, active }));
/** Add someone and make them the active profile. Their name is asked for when they set up their numbers. */
export function add(): string {
  const id = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  change((s) => ({ active: id, list: [...s.list, { id, name: '' }] }));
  return id;
}
/** Take someone off the list and drop their settings. Their rides go with `deleteProfile` in data/people. */
export function forget(id: string) {
  const left = read().list.filter((p) => p.id !== id);
  if (!left.length) throw new Error('There has to be at least one profile');
  change((s) => ({ list: left, active: s.active === id ? left[0].id : s.active }));
  for (const name of ['settings', 'garage']) localStorage.removeItem(keyFor(id, name));
}
