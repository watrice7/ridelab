import type { Activity, Streams } from '../analysis/types';

type Span = Pick<Activity, 'start' | 'elapsed'>;
/** The same ride recorded twice overlaps in time almost completely. */
export function isSameRide(a: Span, b: Span): boolean {
  const from = Math.max(a.start, b.start);
  const to = Math.min(a.start + a.elapsed * 1000, b.start + b.elapsed * 1000);
  const longest = Math.max(a.elapsed, b.elapsed) * 1000;
  return longest > 0 && (to - from) / longest >= 0.7;
}
/** How much a recording holds, so the fullest copy is the one kept. */
export function richness(s: Pick<Streams, 'power' | 'hr' | 'cadence' | 'altitude' | 'gear' | 'n'>): number {
  const part = (a?: Float32Array) => {
    if (!a) return 0;
    let k = 0;
    for (const x of a) if (x === x && x !== 0) k++;
    return k / s.n;
  };
  return part(s.power) * 4 + part(s.hr) * 2.5 + part(s.cadence) + part(s.altitude) * 0.5 + (s.gear ? 2 : 0);
}
