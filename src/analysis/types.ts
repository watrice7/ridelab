/** One value per second of riding time. NaN marks a missing reading. */
export interface Streams {
  n: number;
  power?: Float32Array; hr?: Float32Array; cadence?: Float32Array; speed?: Float32Array; // speed in m/s
  distance?: Float32Array; altitude?: Float32Array; gear?: Float32Array; target?: Float32Array;
  /** [second index, seconds stopped before that index] */
  pauses: [number, number][];
}
export const CHANNELS = ['power', 'hr', 'cadence', 'speed', 'distance', 'altitude', 'gear', 'target'] as const;
export type Channel = (typeof CHANNELS)[number];

export interface Athlete {
  weightKg: number; bikeKg: number; heightM: number;
  lthr: number; maxHr: number; restHr: number;
  ftp: { from: string; watts: number }[]; // from = local date YYYY-MM-DD, ascending
}

export interface Summary {
  ftp: number;
  avgPower?: number; maxPower?: number; np?: number; intensity?: number; vi?: number; kj?: number;
  ef?: number; drift?: number;
  avgHr?: number; maxHr?: number; avgCadence?: number;
  load: number; loadFrom: 'power' | 'heart rate' | 'none';
  powerZones?: number[]; hrZones?: number[]; // seconds
  curve?: number[]; curve1000?: number[]; curve2000?: number[]; // watts at DURATIONS, 0 = not reached
}
export interface Lap { start: number; secs: number; label?: string; target?: number }
export interface GameResult {
  points: number; mins: number; level: string; finished: boolean;
  escapes: number; busts: number; coins: number; hardRoads: number; bestSprint: number;
  /** City Escape only. */
  deliveries?: number; hideouts?: number; closeCalls?: number; trams?: number;
}
export interface Activity {
  id: string; start: number; name: string; source: string; indoor: boolean;
  secs: number; elapsed: number; distance: number; ascent: number;
  workoutId?: string; routeId?: string; laps?: Lap[]; summary: Summary; game?: GameResult;
}
