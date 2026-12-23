import 'fake-indexeddb/auto';
import { gzipSync, strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { summarize } from '../src/analysis/metrics';
import type { Activity, Athlete, Streams } from '../src/analysis/types';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { db } from '../src/data/db';
import { isSameRide } from '../src/data/dedupe';
import { writeFit } from '../src/data/fitWrite';
import { Importer, parseCsv } from '../src/data/importer';
import { NotARide, parseFit, parseGpx, parseTcx, toStreams } from '../src/data/parse';

const athlete: Athlete = { weightKg: 75, bikeKg: 8, heightM: 1.78, lthr: 165, maxHr: 185, restHr: 50, ftp: [{ from: '2025-01-01', watts: 250 }] };
const T0 = Date.UTC(2025, 4, 10, 8, 0, 0);

function ride(start = T0, n = 900, withHr = true): [Activity, Streams] {
  const s: Streams = {
    n, pauses: [[400, 120]],
    power: new Float32Array(n).map((_, i) => 180 + (i % 40)), cadence: new Float32Array(n).fill(88),
    speed: new Float32Array(n).fill(9), distance: new Float32Array(n).map((_, i) => i * 9), altitude: new Float32Array(n).map((_, i) => 100 + i / 20),
  };
  if (withHr) s.hr = new Float32Array(n).map((_, i) => 120 + i / 30);
  return [{ id: `r${start}`, start, name: 'Test', source: 'RideLab', indoor: true, secs: n, elapsed: n + 120, distance: n * 9, ascent: 45, summary: summarize(s, athlete, start) }, s];
}
const gpx = (start = T0, n = 900, type = 'cycling', step = 9) => `<?xml version="1.0"?><gpx creator="StravaGPX"><trk><name>Hills &amp; sun</name><type>${type}</type><trkseg>${Array.from({ length: n }, (_, i) =>
  `<trkpt lat="${51 + (i * step) / 111_195}" lon="-1.5"><ele>${100 + i / 20}</ele><time>${new Date(start + i * 1000).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });
const run = (files: Record<string, Uint8Array>) => new Importer(athlete, () => {}).run(Object.entries(files).map(([name, b]) => ({ name, blob: new Blob([b as BlobPart]) })));

describe('files', () => {
  it('survives a FIT round trip, pause included', () => {
    const [a, s] = ride();
    const r = parseFit(writeFit(a, s));
    expect(r.start).toBe(T0); expect(r.streams.n).toBe(900); expect(r.elapsed).toBe(1020);
    expect(r.streams.pauses).toEqual([[400, 120]]);
    expect([...r.streams.power!]).toEqual([...s.power!]);
    expect(r.streams.hr![899]).toBeCloseTo(s.hr![899], 0);
    expect(r.distance).toBeCloseTo(899 * 9, 0); expect(r.indoor).toBe(true);
    expect(r.streams.altitude![899]).toBeCloseTo(s.altitude![899], 0);
  });
  it('reads GPX and works out distance', () => {
    const r = parseGpx(gpx());
    expect(r.name).toBe('Hills & sun'); expect(r.distance).toBeCloseTo(899 * 9, -1);
    expect(r.streams.speed![450]).toBeCloseTo(9, 1);
    expect(() => parseGpx(gpx(T0, 900, 'running'))).toThrow(NotARide);
    expect(() => parseGpx(gpx(T0, 900, '', 3))).toThrow(NotARide);
  });
  it('reads TCX heart rate, cadence and watts', () => {
    const pts = Array.from({ length: 120 }, (_, i) => `<Trackpoint><Time>${new Date(T0 + i * 1000).toISOString()}</Time><DistanceMeters>${i * 8}</DistanceMeters><HeartRateBpm><Value>140</Value></HeartRateBpm><Cadence>91</Cadence><Extensions><ns3:TPX><ns3:Watts>210</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`).join('');
    const r = parseTcx(`<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Lap><MaximumHeartRateBpm><Value>190</Value></MaximumHeartRateBpm><Track>${pts}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`);
    expect(r.streams.hr![5]).toBe(140); expect(r.streams.cadence![5]).toBe(91); expect(r.streams.power![5]).toBe(210);
  });
  it('fills short gaps and treats long ones as stops', () => {
    const { streams } = toStreams([{ t: 0, power: 100 }, { t: 4000, power: 200 }, { t: 100_000, power: 50 }, { t: 101_000, power: 5000 }]);
    expect([...streams.power!].slice(0, 6)).toEqual([100, 125, 150, 175, 200, 50]);
    expect(streams.pauses).toEqual([[5, 95]]); expect(streams.power![6]).toBeNaN();
  });
  it('reads quoted CSV', () => {
    expect(parseCsv('a,"b, ""c""\nd",e\r\n1,2,3')).toEqual([['a', 'b, "c"\nd', 'e'], ['1', '2', '3']]);
  });
});

describe('import', () => {
  it('reads a Strava-style export, skips runs, and names rides', async () => {
    const [a, s] = ride();
    const day = 86_400_000;
    const zip = zipSync({
      'activities.csv': strToU8('Activity ID,Activity Name,Activity Type,Filename\n1,"Lunch, fast",Ride,activities/1.fit.gz\n2,Jog,Run,activities/2.gpx\n3,Sunday,Ride,activities/3.gpx.gz\n'),
      'activities/1.fit.gz': gzipSync(writeFit(a, s)), 'activities/2.gpx': strToU8(gpx(T0 + day)),
      'activities/3.gpx.gz': gzipSync(strToU8(gpx(T0 + 2 * day))), 'profile.csv': strToU8('x'),
    });
    const p = await run({ 'export.zip': zip });
    expect(p).toMatchObject({ imported: 2, skipped: 1, failed: 0, duplicates: 0 });
    expect((await db.activities.orderBy('start').toArray()).map((x) => x.name)).toEqual(['Lunch, fast', 'Sunday']);
  });
  it('opens zips inside zips and reports broken files', async () => {
    const [a, s] = ride();
    const inner = zipSync({ 'a.fit': writeFit(a, s), 'broken.fit': strToU8('nonsense nonsense') });
    const p = await run({ 'garmin.zip': zipSync({ 'DI_CONNECT/files.zip': inner }) });
    expect(p).toMatchObject({ imported: 1, failed: 1 }); expect(p.problems[0].file).toBe('broken.fit');
  });
  it('keeps the fullest copy of a ride whichever order they arrive', async () => {
    const [a, s] = ride();
    const fit = writeFit(a, s);
    for (const order of [['x.gpx', 'y.fit'], ['y.fit', 'x.gpx']]) {
      await db.activities.clear(); await db.streams.clear();
      const files: Record<string, Uint8Array> = {};
      for (const n of order) files[n] = n === 'x.gpx' ? strToU8(gpx(T0 + 8000, 1000)) : fit;
      const p = await run(files);
      expect(p).toMatchObject({ imported: 1, duplicates: 1 });
      const all = await db.streams.toArray();
      expect(all).toHaveLength(1); expect(all[0].power).toBeDefined();
    }
  });
  it('does not merge back-to-back rides', () => {
    expect(isSameRide({ start: 0, elapsed: 1800 }, { start: 1_800_000, elapsed: 3600 })).toBe(false);
    expect(isSameRide({ start: 0, elapsed: 3600 }, { start: 30_000, elapsed: 3500 })).toBe(true);
  });
});

describe('backup', () => {
  it('restores everything exactly', async () => {
    const [a, s] = ride();
    s.gear = new Float32Array(s.n).fill(12);
    await db.activities.put(a); await db.streams.put({ ...s, id: a.id });
    const blob = await makeBackup({ hello: 1 });
    await db.activities.clear(); await db.streams.clear();
    expect(await restoreBackup(blob)).toEqual({ rides: 1, settings: { hello: 1 } });
    expect(await db.activities.get(a.id)).toEqual(a);
    expect(await db.streams.get(a.id)).toEqual({ ...s, id: a.id });
  });
});
