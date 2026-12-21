import { liveQuery } from 'dexie';
import { useEffect, useRef, useState } from 'react';

/** Re-runs a database query whenever the data it read changes, including from the import worker. */
export function useLive<T>(query: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [v, set] = useState<T>();
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: set, error: (e) => console.error(e) });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, set] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => set(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** The page body scrolls, not the window. */
export const toTop = () => document.querySelector('.body')?.scrollTo(0, 0);
