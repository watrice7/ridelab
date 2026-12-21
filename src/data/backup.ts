import { zipSync, Zip, ZipPassThrough, strToU8 } from 'fflate';
import { CHANNELS, type Activity, type Streams } from '../analysis/types';
import type { Workout } from '../engine/workout';
import { garage } from '../game/garage';
import { db, saveRide } from './db';
import { openZip } from './zip';

interface Index { format: 'ridelab-backup'; version: 1; settings: unknown; workouts: Workout[]; activities: Activity[]; garage?: ReturnType<typeof garage.get> }

function pack(s: Streams): Uint8Array {
  const has = CHANNELS.filter((c) => s[c]);
  const files: Record<string, Uint8Array> = { 'meta.json': strToU8(JSON.stringify({ n: s.n, pauses: s.pauses, has })) };
  for (const c of has) files[c] = new Uint8Array(s[c]!.buffer, s[c]!.byteOffset, s[c]!.byteLength);
  return zipSync(files, { level: 6 });
}
async function unpack(b: Uint8Array): Promise<Streams> {
  const e = new Map((await openZip(new Blob([b as BlobPart]))).map((x) => [x.name, x]));
  const meta = JSON.parse(new TextDecoder().decode(await e.get('meta.json')!.read()));
  const s: Streams = { n: meta.n, pauses: meta.pauses };
  for (const c of CHANNELS) {
    const entry = e.get(c);
    if (entry) s[c] = new Float32Array((await entry.read()).slice().buffer);
  }
  return s;
}

/** Everything in the app in one file: rides, workouts and settings. */
export async function makeBackup(settings: unknown, onProgress?: (d: number, t: number) => void): Promise<Blob> {
  const parts: BlobPart[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, chunk) => { if (err) failed = err; else parts.push(chunk as BlobPart); });
  const add = (name: string, data: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(data, true); };
  const activities = await db.activities.orderBy('start').toArray();
  const index: Index = { format: 'ridelab-backup', version: 1, settings, workouts: await db.workouts.toArray(), activities, garage: garage.get() };
  add('ridelab.json', strToU8(JSON.stringify(index)));
  for (let i = 0; i < activities.length; i++) {
    const s = await db.streams.get(activities[i].id);
    if (s) add(`rides/${activities[i].id}`, pack(s));
    if (i % 10 === 0) onProgress?.(i, activities.length);
  }
  zip.end();
  if (failed) throw failed;
  return new Blob(parts, { type: 'application/zip' });
}

/** Restore a backup. Rides already in the app are left alone unless the backup has the same ride. */
export async function restoreBackup(blob: Blob, onProgress?: (d: number, t: number) => void): Promise<{ rides: number; settings: unknown }> {
  const entries = new Map((await openZip(blob)).map((e) => [e.name, e]));
  const idx = entries.get('ridelab.json');
  if (!idx) throw new Error('This is not a RideLab backup');
  const index = JSON.parse(new TextDecoder().decode(await idx.read())) as Index;
  if (index.format !== 'ridelab-backup' || index.version !== 1) throw new Error('This backup is from a newer version of RideLab');
  await db.workouts.bulkPut(index.workouts);
  // Keep whichever garage has more in it, so an old backup never takes bikes away.
  if (index.garage && index.garage.earned > garage.get().earned) garage.set(index.garage);
  let rides = 0;
  for (const a of index.activities) {
    const e = entries.get(`rides/${a.id}`);
    if (e) { await saveRide(a, await unpack(await e.read())); rides++; }
    if (rides % 10 === 0) onProgress?.(rides, index.activities.length);
  }
  return { rides, settings: index.settings };
}
export async function isBackup(blob: Blob): Promise<boolean> {
  try { return (await openZip(blob)).some((e) => e.name === 'ridelab.json'); } catch { return false; }
}
