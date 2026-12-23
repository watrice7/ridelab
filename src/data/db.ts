import Dexie, { type EntityTable, type Table } from 'dexie';
import { summarize } from '../analysis/metrics';
import type { Activity, Athlete, GameResult, Lap, Streams } from '../analysis/types';
import type { Workout } from '../engine/workout';
import { dbFor, ME } from '../profiles';

export type StreamsRow = Streams & { id: string };
/** Five-second pieces of the ride in progress, kept until it is saved or discarded. */
export interface LiveChunk { seq?: number; rideId: string; data: LiveSample[] }
export interface LiveSample {
  power: number; hr: number; cadence: number; speed: number; distance: number; altitude: number; gear: number; target: number;
}
export interface LiveMeta {
  id: string; start: number; name: string; routeId: string; workoutId?: string;
  laps: Lap[]; pauses: [number, number][]; updated: number; game?: GameResult;
}

class RideDb extends Dexie {
  activities!: EntityTable<Activity, 'id'>;
  streams!: EntityTable<StreamsRow, 'id'>;
  workouts!: EntityTable<Workout, 'id'>;
  chunks!: Table<LiveChunk, number>;
  live!: EntityTable<LiveMeta, 'id'>;
  constructor() {
    super(dbFor(ME));
    this.version(1).stores({ activities: 'id, start', streams: 'id', workouts: 'id', chunks: '++seq, rideId', live: 'id' });
  }
}
export const db = new RideDb();

export async function saveRide(a: Activity, s: Streams, replaces?: string) {
  await db.transaction('rw', db.activities, db.streams, async () => {
    if (replaces && replaces !== a.id) { await db.activities.delete(replaces); await db.streams.delete(replaces); }
    await db.activities.put(a);
    await db.streams.put({ ...s, id: a.id });
  });
}
export async function deleteRide(id: string) {
  await db.transaction('rw', db.activities, db.streams, async () => { await db.activities.delete(id); await db.streams.delete(id); });
}

/** Rescore every ride after FTP or heart-rate settings change. */
export async function rescore(athlete: Athlete, onProgress?: (done: number, total: number) => void) {
  const ids = await db.activities.orderBy('start').primaryKeys();
  for (let i = 0; i < ids.length; i++) {
    const [a, s] = await Promise.all([db.activities.get(ids[i]), db.streams.get(ids[i])]);
    if (a && s) await db.activities.update(a.id, { summary: summarize(s, athlete, a.start) });
    if (i % 10 === 0) onProgress?.(i, ids.length);
  }
  onProgress?.(ids.length, ids.length);
}
