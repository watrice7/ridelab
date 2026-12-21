import type { Athlete, Streams, Summary } from './types';

export const POWER_ZONES = [
  { name: 'Recovery', upTo: 0.55 }, { name: 'Endurance', upTo: 0.75 }, { name: 'Tempo', upTo: 0.9 },
  { name: 'Threshold', upTo: 1.05 }, { name: 'VO2 max', upTo: 1.2 }, { name: 'Anaerobic', upTo: 1.5 },
  { name: 'Sprint', upTo: Infinity },
];
/** Fractions of threshold heart rate. */
export const HR_ZONES = [
  { name: 'Easy', upTo: 0.81 }, { name: 'Endurance', upTo: 0.9 }, { name: 'Tempo', upTo: 0.94 },
  { name: 'Threshold', upTo: 1 }, { name: 'Maximal', upTo: Infinity },
];
export const zoneOf = (x: number, zones: { upTo: number }[]) => zones.findIndex((z) => x < z.upTo);

export const DURATIONS = [
  1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 900, 1200, 1500, 1800,
  2400, 3000, 3600, 4500, 5400, 7200, 9000, 10800, 14400, 18000,
];

export function mean(a: Float32Array | undefined, from = 0, to = a?.length ?? 0, skipZero = false): number | undefined {
  if (!a) return undefined;
  let s = 0;
  let n = 0;
  for (let i = from; i < to; i++) { const x = a[i]; if (x === x && !(skipZero && x === 0)) { s += x; n++; } }
  return n ? s / n : undefined;
}
export function max(a: Float32Array | undefined, from = 0, to = a?.length ?? 0): number | undefined {
  let m = -Infinity;
  if (a) for (let i = from; i < to; i++) if (a[i] > m) m = a[i];
  return m === -Infinity ? undefined : m;
}
const zeroed = (x: number) => (x === x ? x : 0);

/** 30-second rolling average, then the fourth-power mean. */
export function normalizedPower(p: Float32Array, from = 0, to = p.length): number | undefined {
  if (to - from < 30) return undefined;
  let roll = 0;
  let sum = 0;
  let n = 0;
  for (let i = from; i < to; i++) {
    roll += zeroed(p[i]);
    if (i - from >= 30) roll -= zeroed(p[i - 30]);
    if (i - from >= 29) { sum += (roll / 30) ** 4; n++; }
  }
  return (sum / n) ** 0.25;
}

/** Best average power for each duration, optionally only counting efforts begun after `startAt`. */
export function powerCurve(p: Float32Array, startAt = 0): number[] {
  const n = p.length - startAt;
  const cum = new Float64Array(Math.max(0, n) + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + zeroed(p[startAt + i]);
  return DURATIONS.map((d) => {
    let best = 0;
    for (let i = d; i <= n; i++) { const w = cum[i] - cum[i - d]; if (w > best) best = w; }
    return best / d;
  });
}
export function indexAfterWork(p: Float32Array, kj: number): number | null {
  let j = 0;
  for (let i = 0; i < p.length; i++) { j += zeroed(p[i]); if (j >= kj * 1000) return i + 1; }
  return null;
}

export function timeInZones(a: Float32Array, ref: number, zones: { upTo: number }[]): number[] {
  const out = zones.map(() => 0);
  for (const x of a) if (x === x) out[zoneOf(x / ref, zones)]++;
  return out;
}

/** Percent fall in power-per-heartbeat from first half to second half. Positive means drift. */
export function aerobicDrift(p: Float32Array, hr: Float32Array): number | undefined {
  const n = Math.min(p.length, hr.length);
  if (n < 2400) return undefined;
  const h = n >> 1;
  const a = normalizedPower(p, 0, h);
  const b = normalizedPower(p, h, n);
  const ha = mean(hr, 0, h);
  const hb = mean(hr, h, n);
  if (!a || !b || !ha || !hb) return undefined;
  return ((a / ha - b / hb) / (a / ha)) * 100;
}

const trimpRate = (hr: number, a: Athlete) => {
  const r = Math.min(1, Math.max(0, (hr - a.restHr) / (a.maxHr - a.restHr)));
  return r * 0.64 * Math.exp(1.92 * r);
};
/** Load from heart rate, scaled so one hour at threshold heart rate scores 100. */
export function heartRateLoad(hr: Float32Array, a: Athlete): number {
  const hour = trimpRate(a.lthr, a) * 3600;
  let s = 0;
  for (const x of hr) if (x === x) s += trimpRate(x, a);
  return hour > 0 ? (s / hour) * 100 : 0;
}

export function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** FTP in force on a date. Rides older than the first entry use the first entry. */
export function ftpOn(a: Athlete, date: string): number {
  let w = a.ftp[0]?.watts ?? 200;
  for (const f of a.ftp) if (f.from <= date) w = f.watts;
  return w;
}

const usable = (a?: Float32Array) => !!a && a.some((x) => x > 0);

export function summarize(s: Streams, a: Athlete, start: number): Summary {
  const ftp = ftpOn(a, localDate(start));
  const out: Summary = { ftp, load: 0, loadFrom: 'none' };
  if (usable(s.hr)) {
    out.avgHr = mean(s.hr); out.maxHr = max(s.hr);
    out.hrZones = timeInZones(s.hr!, a.lthr, HR_ZONES);
    out.load = heartRateLoad(s.hr!, a); out.loadFrom = 'heart rate';
  }
  if (usable(s.cadence)) out.avgCadence = mean(s.cadence, 0, s.n, true);
  if (usable(s.power)) {
    const p = s.power!;
    out.avgPower = mean(p); out.maxPower = max(p); out.np = normalizedPower(p) ?? out.avgPower;
    out.kj = p.reduce((t, x) => t + zeroed(x), 0) / 1000;
    out.intensity = out.np! / ftp;
    out.vi = out.avgPower ? out.np! / out.avgPower : undefined;
    out.load = (s.n / 3600) * out.intensity ** 2 * 100; out.loadFrom = 'power';
    out.powerZones = timeInZones(p, ftp, POWER_ZONES);
    out.curve = powerCurve(p);
    for (const [kj, key] of [[1000, 'curve1000'], [2000, 'curve2000']] as const) {
      const i = indexAfterWork(p, kj);
      if (i !== null && p.length - i >= 60) out[key] = powerCurve(p, i);
    }
    if (out.avgHr) { out.ef = out.np! / out.avgHr; out.drift = aerobicDrift(p, s.hr!); }
  }
  return out;
}

/** Metres climbed, ignoring wiggles under 2 m. */
export function ascent(alt?: Float32Array): number {
  if (!alt) return 0;
  let ref = NaN;
  let up = 0;
  for (const x of alt) {
    if (x !== x) continue;
    if (ref !== ref) ref = x;
    else if (x > ref + 2) { up += x - ref; ref = x; }
    else if (x < ref - 2) ref = x;
  }
  return up;
}

export interface SectionStats {
  secs: number; avgPower?: number; np?: number; maxPower?: number; avgHr?: number; maxHr?: number; avgCadence?: number;
  avgSpeed?: number; kj?: number; ascent: number; distance?: number;
}
export function sectionStats(s: Streams, from: number, to: number): SectionStats {
  const p = s.power;
  const avg = mean(p, from, to);
  return {
    secs: to - from, avgPower: avg, np: p && normalizedPower(p, from, to), maxPower: max(p, from, to),
    avgHr: mean(s.hr, from, to), maxHr: max(s.hr, from, to), avgCadence: mean(s.cadence, from, to, true),
    avgSpeed: mean(s.speed, from, to), kj: avg === undefined ? undefined : (avg * (to - from)) / 1000,
    ascent: ascent(s.altitude?.subarray(from, to)),
    distance: s.distance ? s.distance[to - 1] - s.distance[from] : undefined,
  };
}
