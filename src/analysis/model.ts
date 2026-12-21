import { DURATIONS } from './metrics';
import type { Activity } from './types';

export interface CpModel { cp: number; wPrime: number; r2: number }

/** Critical power from best efforts of 3 to 20 minutes, using P = CP + W'/t. */
export function fitCriticalPower(curve: number[]): CpModel | null {
  const pts = DURATIONS.map((d, i) => ({ d, p: curve[i] ?? 0 })).filter((x) => x.d >= 180 && x.d <= 1200 && x.p > 0);
  if (pts.length < 5 || !pts.some((x) => x.d === 1200)) return null;
  const xs = pts.map((q) => 1 / q.d);
  const ys = pts.map((q) => q.p);
  const n = pts.length;
  const mx = xs.reduce((a, b) => a + b) / n;
  const my = ys.reduce((a, b) => a + b) / n;
  let sxy = 0; let sxx = 0; let syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  const wPrime = sxy / sxx;
  const cp = my - wPrime * mx;
  // Outside this range the efforts were not hard enough at both ends to say anything.
  if (cp < 60 || wPrime < 4000 || wPrime > 45000) return null;
  return { cp, wPrime, r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 1 };
}

/** Remaining W' in joules for each second: spent above CP, recovered below it. */
export function wPrimeBalance(p: Float32Array, m: CpModel): Float32Array {
  const out = new Float32Array(p.length);
  let w = m.wPrime;
  for (let i = 0; i < p.length; i++) {
    const x = p[i] === p[i] ? p[i] : 0;
    if (x > m.cp) w -= x - m.cp;
    else w += ((m.cp - x) * (m.wPrime - w)) / m.wPrime;
    out[i] = w;
  }
  return out;
}

export const bestCurve = (curves: (number[] | undefined)[]) =>
  DURATIONS.map((_, i) => Math.max(0, ...curves.map((c) => c?.[i] ?? 0)));

const at = (curve: number[], secs: number) => curve[DURATIONS.indexOf(secs)] ?? 0;
/** FTP estimate: the better of 95% of best 20 minutes and best full hour. */
export function estimateFtp(curve: number[]): number | null {
  const e = Math.max(at(curve, 1200) * 0.95, at(curve, 3600));
  return e > 0 ? e : null;
}

const DAY = 86_400_000;
export const dayIndex = (ms: number) => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
export const dayToMs = (i: number) => { const u = new Date(i * DAY); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()).getTime(); };

export interface LoadDay { day: number; load: number; fitness: number; fatigue: number; form: number }
/** Fitness is a 42-day and fatigue a 7-day weighted average of daily load. Form is yesterday's difference. */
export function trainingLoad(acts: Pick<Activity, 'start' | 'summary'>[], untilMs: number): LoadDay[] {
  if (!acts.length) return [];
  const byDay = new Map<number, number>();
  let first = Infinity;
  for (const a of acts) {
    const d = dayIndex(a.start);
    byDay.set(d, (byDay.get(d) ?? 0) + a.summary.load);
    first = Math.min(first, d);
  }
  const kf = 1 - Math.exp(-1 / 42);
  const ka = 1 - Math.exp(-1 / 7);
  let fitness = 0;
  let fatigue = 0;
  const out: LoadDay[] = [];
  for (let d = first; d <= dayIndex(untilMs); d++) {
    const load = byDay.get(d) ?? 0;
    const form = fitness - fatigue;
    fitness += (load - fitness) * kf;
    fatigue += (load - fatigue) * ka;
    out.push({ day: d, load, fitness, fatigue, form });
  }
  return out;
}

export interface FtpPoint { day: number; ftp: number }
/** Estimated FTP at the end of each week, from the best efforts of the previous 90 days. */
export function ftpHistory(acts: Activity[], untilMs: number): FtpPoint[] {
  const rides = acts.filter((a) => a.summary.curve).map((a) => ({ day: dayIndex(a.start), c: a.summary.curve! })).sort((a, b) => a.day - b.day);
  if (!rides.length) return [];
  const out: FtpPoint[] = [];
  const end = dayIndex(untilMs);
  for (let d = end - Math.floor((end - rides[0].day) / 7) * 7; d <= end; d += 7) {
    const e = estimateFtp(bestCurve(rides.filter((r) => r.day <= d && r.day > d - 90).map((r) => r.c)));
    if (e) out.push({ day: d, ftp: e });
  }
  return out;
}
/** Monday-based week index. */
export const weekOf = (day: number) => Math.floor((day + 3) / 7);
export const weekStart = (w: number) => w * 7 - 3;
