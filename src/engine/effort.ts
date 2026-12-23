import { POWER_ZONES, zoneOf } from '../analysis/metrics';

/** What the dashboard is trying to get across:
 *  free (nothing asked of you), build (a new target, give it a moment), on, push, ease,
 *  burn (doing the hard bit well, or simply going very hard), danger (about to be caught). */
export type Mood = 'free' | 'build' | 'on' | 'push' | 'ease' | 'burn' | 'danger';
export interface Asked {
  watts: number; ftp: number;
  /** Watts the workout wants, and seconds since it last changed. */
  target?: number | null; age?: number;
  /** A sprint in the workout: no target, just go. */
  sprint?: boolean;
  chase?: { gap: number; pace: number } | null;
}
export interface Effort {
  mood: Mood; zone: number; zoneName: string;
  /** Watts to aim for, with the band that counts as on it. */
  goal: number | null; low: number; high: number;
  /** Watts above (+) or below (-) the goal. */
  off: number;
  /** The one instruction worth reading at a glance. Empty when there is none. */
  say: string;
  /** Shift lights, 0 to 15: the first five are under, the middle five are right, the last five are over. */
  lights: number;
  flash: boolean;
}

/** Runs through the points, straight between them and level outside. */
const through = (x: number, pts: [number, number][]) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = pts[i - 1]; const [c, d] = pts[i]; return b + ((x - a) / (c - a)) * (d - b); }
  return pts[pts.length - 1][1];
};
export const band = (goal: number) => Math.max(8, goal * 0.05);
/** Seconds a trainer and a pair of legs get to reach a new target. */
const SETTLE = 5;
export const CLOSE_M = 25;

export function effort(a: Asked): Effort {
  const watts = Math.round(a.watts);
  const share = watts / a.ftp;
  const zone = Math.max(0, zoneOf(share, POWER_ZONES));
  const base = { zone, zoneName: POWER_ZONES[zone].name };
  const goal = a.chase ? Math.round(a.chase.pace) : a.target ?? null;
  if (goal === null || goal <= 0) {
    const hot = share >= 1.2;
    return {
      ...base, goal: null, low: 0, high: 0, off: 0, mood: hot ? 'burn' : 'free', flash: share >= 1.5,
      say: a.sprint ? (hot ? 'Keep it going' : 'Sprint now') : share >= 1.5 ? 'Flat out' : hot ? 'You are flying' : '',
      lights: Math.round(through(share, [[0, 0], [0.75, 5], [1.05, 10], [1.5, 15]])),
    };
  }
  const w = band(goal); const off = watts - goal;
  const lights = Math.round(through(watts / goal, [[0.5, 0], [1 - w / goal, 5], [1 + w / goal, 10], [1.4, 15]]));
  const out = { ...base, goal, low: Math.round(goal - w), high: Math.round(goal + w), off, lights };
  if (a.chase) {
    const near = a.chase.gap < CLOSE_M;
    if (off < 0 && (near || (a.chase.gap < 45 && off < -w))) return { ...out, mood: 'danger', flash: true, say: `More power, ${-off} W` };
    if (off < -w) return { ...out, mood: 'push', flash: false, say: `Add ${-off} W to hold them` };
    if (share >= 1.2) return { ...out, mood: 'burn', flash: near, say: 'You are flying' };
    return { ...out, mood: near ? 'burn' : 'on', flash: near, say: near ? 'Keep pushing, they are close' : off > w ? 'Pulling away' : 'Matching their pace' };
  }
  if ((a.age ?? Infinity) < SETTLE && Math.abs(off) > w) return { ...out, mood: 'build', flash: false, say: off < 0 ? `Build to ${goal} W` : `Ease down to ${goal} W` };
  if (off < -w) return { ...out, mood: 'push', flash: false, say: `Add ${-off} W` };
  if (off > w) return { ...out, mood: 'ease', flash: false, say: `Back off ${off} W` };
  return goal >= a.ftp * 1.05 ? { ...out, mood: 'burn', flash: goal >= a.ftp * 1.2, say: 'On it. Hold it there' } : { ...out, mood: 'on', flash: false, say: 'On target' };
}

/** Round numbers for a dial that reaches about twice FTP: the top, and the steps between the figures. */
export function dialScale(ftp: number): { max: number; step: number } {
  const step = ftp * 2 <= 260 ? 25 : ftp * 2 <= 640 ? 50 : 100;
  return { step, max: Math.ceil((ftp * 1.9) / step) * step };
}
