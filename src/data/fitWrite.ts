import { Encoder, Profile } from '@garmin/fitsdk';
import type { Activity, Streams } from '../analysis/types';

/** Write a ride as a standard FIT activity that Strava and Garmin Connect accept. */
export function writeFit(a: Activity, s: Streams): Uint8Array {
  const enc = new Encoder();
  const N = Profile.MesgNum;
  const put = (num: number, data: object) => enc.onMesg(num, data as never);
  const ok = (x: number | undefined): x is number => x !== undefined && x === x;
  const sum = a.summary;
  const end = new Date(a.start + (a.elapsed - 1) * 1000);
  const start = new Date(a.start);

  put(N.FILE_ID, { type: 'activity', manufacturer: 'development', product: 1, serialNumber: 1, timeCreated: start });
  put(N.EVENT, { timestamp: start, event: 'timer', eventType: 'start' });
  let stopped = 0;
  let next = 0;
  for (let i = 0; i < s.n; i++) {
    if (next < s.pauses.length && s.pauses[next][0] === i) {
      put(N.EVENT, { timestamp: new Date(a.start + (i - 1 + stopped) * 1000), event: 'timer', eventType: 'stopAll' });
      stopped += s.pauses[next][1];
      next++;
      put(N.EVENT, { timestamp: new Date(a.start + (i + stopped) * 1000), event: 'timer', eventType: 'start' });
    }
    const r: Record<string, unknown> = { timestamp: new Date(a.start + (i + stopped) * 1000) };
    const p = s.power?.[i]; const h = s.hr?.[i]; const c = s.cadence?.[i];
    const v = s.speed?.[i]; const d = s.distance?.[i]; const e = s.altitude?.[i];
    if (ok(p)) r.power = Math.round(p);
    if (ok(h)) r.heartRate = Math.round(h);
    if (ok(c)) r.cadence = Math.round(c);
    if (ok(v)) r.enhancedSpeed = v;
    if (ok(d)) r.distance = d;
    if (ok(e)) r.enhancedAltitude = e;
    put(N.RECORD, r);
  }
  put(N.EVENT, { timestamp: end, event: 'timer', eventType: 'stopAll' });
  const whole = (x?: number) => (x === undefined ? undefined : Math.round(x));
  const totals = Object.fromEntries(Object.entries({
    timestamp: end, startTime: start, totalElapsedTime: a.elapsed, totalTimerTime: a.secs, totalDistance: a.distance,
    totalAscent: whole(a.ascent), avgPower: whole(sum.avgPower), maxPower: whole(sum.maxPower), normalizedPower: whole(sum.np),
    avgHeartRate: whole(sum.avgHr), maxHeartRate: whole(sum.maxHr), avgCadence: whole(sum.avgCadence),
    totalWork: sum.kj === undefined ? undefined : Math.round(sum.kj * 1000),
    sport: 'cycling', subSport: a.indoor ? 'virtualActivity' : 'generic',
  }).filter(([, x]) => x !== undefined));
  put(N.LAP, { messageIndex: 0, ...totals });
  put(N.SESSION, { messageIndex: 0, firstLapIndex: 0, numLaps: 1, ...totals });
  put(N.ACTIVITY, { timestamp: end, numSessions: 1, totalTimerTime: a.secs, type: 'manual', event: 'activity', eventType: 'stop' });
  return enc.close();
}
