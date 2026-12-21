import { useSyncExternalStore } from 'react';

export interface Store<T> { get(): T; set(patch: Partial<T>): void; subscribe(l: () => void): () => void }

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const ls = new Set<() => void>();
  return {
    get: () => state,
    set(patch) { state = { ...state, ...patch }; ls.forEach((l) => l()); },
    subscribe(l) { ls.add(l); return () => { ls.delete(l); }; },
  };
}
export function useStore<T extends object>(s: Store<T>): T { return useSyncExternalStore(s.subscribe, s.get); }

/** A store saved to localStorage. */
export function createSavedStore<T extends object>(key: string, defaults: T): Store<T> {
  let saved: Partial<T> = {};
  try { saved = JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { /* unreadable: use defaults */ }
  const s = createStore<T>({ ...defaults, ...saved });
  s.subscribe(() => { try { localStorage.setItem(key, JSON.stringify(s.get())); } catch { /* storage full */ } });
  return s;
}
