import { mean, normalizedPower, POWER_ZONES, zoneOf } from './metrics';
import type { Lap, Streams } from './types';

export interface Interval {
  start: number; secs: number; avgPower: number; np?: number; avgHr?: number; avgCadence?: number; zone: number;
}

/** Find sustained hard efforts: 5-second power at tempo or above, allowing dips of up to 10 seconds. */
export function detectIntervals(s: Streams, ftp: number): Interval[] {
  const p = s.power;
  if (!p) return [];
  const threshold = 0.88 * ftp;
  const out: Interval[] = [];
  const smooth = (i: number) => mean(p, Math.max(0, i - 2), Math.min(p.length, i + 3)) ?? 0;
  let from = -1;
  let lastHard = -1;
  const close = () => {
    if (from < 0) return;
    const to = lastHard + 1;
    const avg = mean(p, from, to) ?? 0;
    const secs = to - from;
    if (avg >= threshold && (secs >= 20 || (secs >= 8 && avg > 1.5 * ftp))) {
      out.push({ start: from, secs, avgPower: avg, np: normalizedPower(p, from, to), avgHr: mean(s.hr, from, to), avgCadence: mean(s.cadence, from, to, true), zone: zoneOf(avg / ftp, POWER_ZONES) });
    }
    from = -1;
  };
  for (let i = 0; i < p.length; i++) {
    if (smooth(i) >= threshold) { if (from < 0) from = i; lastHard = i; }
    else if (from >= 0 && i - lastHard > 10) close();
  }
  close();
  return out;
}

export interface LapResult extends Lap { actual: number; ratio: number; verdict: 'on target' | 'under' | 'over' }
/** Compare each workout step with what was ridden, using the target the trainer was given. */
export function compareLaps(s: Streams, laps: Lap[]): LapResult[] {
  return laps.filter((l) => l.target && l.secs >= 10).map((l) => {
    // The first seconds are the trainer changing resistance, not the rider missing the target.
    const skip = Math.min(5, l.secs * 0.2) | 0;
    const actual = mean(s.power, l.start + skip, Math.min(s.n, l.start + l.secs)) ?? 0;
    const ratio = actual / l.target!;
    return { ...l, actual, ratio, verdict: ratio < 0.95 ? 'under' : ratio > 1.05 ? 'over' : 'on target' };
  });
}
