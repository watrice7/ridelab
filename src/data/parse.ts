import { Decoder, Stream } from '@garmin/fitsdk';
import { ascent } from '../analysis/metrics';
import type { Streams } from '../analysis/types';
import { readXml } from './xml';

export interface Sample {
  t: number; // ms since epoch
  power?: number; hr?: number; cadence?: number; speed?: number; distance?: number; altitude?: number;
  lat?: number; lon?: number;
}
export interface ParsedRide {
  start: number; elapsed: number; streams: Streams; distance: number; ascent: number;
  indoor: boolean; name?: string; device?: string;
}
/** A readable file that is simply not a bike ride. Counted as skipped rather than failed. */
export class NotARide extends Error {}

const PAUSE_GAP = 15;
const KEYS = ['power', 'hr', 'cadence', 'speed', 'distance', 'altitude'] as const;
/** Values outside these are sensor glitches. */
const LIMIT = { power: 2500, hr: 240, cadence: 220, speed: 40, distance: 1e7, altitude: 9000 };

/** Turn irregular samples into one value per second, treating long gaps as stops. */
export function toStreams(raw: Sample[]): { streams: Streams; start: number; elapsed: number } {
  const s = raw.filter((x) => Number.isFinite(x.t)).sort((a, b) => a.t - b.t);
  if (s.length < 2) throw new Error('No recorded data');
  const start = s[0].t;
  const sec = s.map((x) => Math.round((x.t - start) / 1000));
  const pauses: [number, number][] = [];
  const active: number[] = [0];
  for (let i = 1; i < s.length; i++) {
    const gap = sec[i] - sec[i - 1];
    if (gap > PAUSE_GAP) { pauses.push([active[i - 1] + 1, gap - 1]); active.push(active[i - 1] + 1); }
    else active.push(active[i - 1] + gap);
  }
  const n = active[active.length - 1] + 1;
  if (n > 200_000) throw new Error('Recording is too long to be one ride');
  const streams: Streams = { n, pauses };
  for (const k of KEYS) {
    if (!s.some((x) => x[k] !== undefined)) continue;
    const out = new Float32Array(n).fill(NaN);
    let last = -1;
    for (let i = 0; i < s.length; i++) {
      const v = s[i][k];
      if (v === undefined || !Number.isFinite(v) || v > LIMIT[k] || (v < 0 && k !== 'altitude')) continue;
      const at = active[i];
      out[at] = v;
      // Fill short gaps left by devices that do not record every second.
      if (last >= 0 && at - last > 1 && at - last <= PAUSE_GAP) {
        const a = out[last];
        for (let j = last + 1; j < at; j++) out[j] = a + ((v - a) * (j - last)) / (at - last);
      }
      last = at;
    }
    if (last >= 0) streams[k] = out;
  }
  return { streams, start, elapsed: sec[sec.length - 1] + 1 };
}

function finish(samples: Sample[], extra: Partial<ParsedRide>): ParsedRide {
  if (!samples.some((x) => x.distance !== undefined)) addDistance(samples);
  const { streams, start, elapsed } = toStreams(samples);
  if (streams.n < 60) throw new NotARide('Shorter than a minute');
  if (!streams.speed && streams.distance) {
    const d = streams.distance;
    streams.speed = new Float32Array(streams.n).map((_, i) => {
      const a = Math.max(0, i - 2);
      const b = Math.min(streams.n - 1, i + 2);
      return Math.min(40, Math.max(0, (d[b] - d[a]) / (b - a)));
    });
  }
  const last = streams.distance?.findLast((x) => x === x) ?? 0;
  return { start, elapsed, streams, distance: last, ascent: ascent(streams.altitude), indoor: false, ...extra };
}

function addDistance(s: Sample[]) {
  let d = 0;
  let p: Sample | undefined;
  for (const x of s) {
    if (x.lat === undefined || x.lon === undefined) continue;
    if (p) {
      const r = Math.PI / 180;
      const a = Math.sin(((x.lat - p.lat!) * r) / 2) ** 2
        + Math.cos(p.lat! * r) * Math.cos(x.lat * r) * Math.sin(((x.lon - p.lon!) * r) / 2) ** 2;
      d += 12_742_000 * Math.asin(Math.min(1, Math.sqrt(a)));
    }
    x.distance = d;
    p = x;
  }
}

type Rec = Record<string, unknown>;
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const BIKE = /cycl|bik|ride|velo/i;

export function parseFit(bytes: Uint8Array): ParsedRide {
  const make = () => Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(make())) throw new Error('Not a FIT file');
  // An unfinished file can fail its checksum and still hold a good ride, so read it regardless.
  const { messages } = new Decoder(make()).read();
  const m = messages as unknown as Record<string, Rec[] | undefined>;
  const file = m.fileIdMesgs?.[0];
  if (file?.type !== undefined && file.type !== 'activity') throw new NotARide('Not an activity file');
  const session = m.sessionMesgs?.[0];
  const sport = String(session?.sport ?? m.sportMesgs?.[0]?.sport ?? '');
  if (sport && !BIKE.test(sport)) throw new NotARide(`Not a ride (${sport})`);
  const recs = m.recordMesgs ?? [];
  if (!recs.length) throw new NotARide('No recorded data');
  const samples = recs.filter((r) => r.timestamp instanceof Date).map((r): Sample => ({
    t: (r.timestamp as Date).getTime(),
    power: num(r.power), hr: num(r.heartRate) || undefined, cadence: num(r.cadence),
    speed: num(r.enhancedSpeed) ?? num(r.speed), distance: num(r.distance),
    altitude: num(r.enhancedAltitude) ?? num(r.altitude),
    lat: semi(r.positionLat), lon: semi(r.positionLong),
  }));
  if (!sport && !samples.some((x) => x.power)) throw new NotARide('Sport not recorded');
  const sub = String(session?.subSport ?? '');
  const maker = String(file?.manufacturer ?? '');
  return finish(samples, {
    indoor: /virtual|indoor/i.test(sub) || /zwift/i.test(maker), device: maker || undefined,
  });
}
const semi = (x: unknown) => { const v = num(x); return v === undefined ? undefined : (v * 180) / 2 ** 31; };

/** Tag a guess when a GPX has no sport: bikes average faster than runners and slower than cars. */
function looksLikeRide(r: ParsedRide) {
  const kmh = (r.distance / r.streams.n) * 3.6;
  return r.streams.power !== undefined || (kmh > 14 && kmh < 60);
}

export function parseGpx(src: string, knownRide = false): ParsedRide {
  const samples: Sample[] = [];
  let cur: Sample | null = null;
  let name: string | undefined;
  let type = '';
  let device = '';
  readXml(src, {
    open(tag, at) {
      if (tag === 'gpx') device = at.creator ?? '';
      if (tag === 'trkpt') cur = { t: NaN, lat: parseFloat(at.lat), lon: parseFloat(at.lon) };
    },
    close(tag, text) {
      if (!cur) { if (tag === 'name') name ??= text || undefined; else if (tag === 'type') type = text; return; }
      const v = parseFloat(text);
      if (tag === 'time') cur.t = Date.parse(text);
      else if (tag === 'ele') cur.altitude = v;
      else if (tag === 'power' || tag === 'PowerInWatts') cur.power = v;
      else if (tag === 'hr') cur.hr = v || undefined;
      else if (tag === 'cad') cur.cadence = v;
      else if (tag === 'trkpt') { samples.push(cur); cur = null; }
    },
  });
  if (!samples.length) throw new Error('No track points found');
  // Strava writes either a word or a number here; 1 is a ride and 9 is a run.
  if (type && !BIKE.test(type) && type !== '1' && !knownRide) throw new NotARide(`Not a ride (${type})`);
  const ride = finish(samples, { name, device, indoor: /virtual/i.test(type) || /zwift/i.test(device) });
  if (!type && !knownRide && !looksLikeRide(ride)) throw new NotARide('Does not look like a ride');
  return ride;
}

export function parseTcx(src: string): ParsedRide {
  const samples: Sample[] = [];
  let cur: Sample | null = null;
  let sport = '';
  let device = '';
  let path = '';
  readXml(src, {
    open(tag, at) {
      if (tag === 'Activity') sport = at.Sport ?? '';
      if (tag === 'Trackpoint') cur = { t: NaN };
      if (tag === 'HeartRateBpm' || tag === 'Creator') path = tag;
    },
    close(tag, text) {
      if (tag === 'Name' && path === 'Creator') device ||= text;
      if (tag === 'Creator' || tag === 'HeartRateBpm') path = '';
      if (!cur) return;
      const v = parseFloat(text);
      if (tag === 'Time') cur.t = Date.parse(text);
      else if (tag === 'LatitudeDegrees') cur.lat = v;
      else if (tag === 'LongitudeDegrees') cur.lon = v;
      else if (tag === 'AltitudeMeters') cur.altitude = v;
      else if (tag === 'DistanceMeters') cur.distance = v;
      else if (tag === 'Cadence') cur.cadence = v;
      else if (tag === 'Speed') cur.speed = v;
      else if (tag === 'Watts') cur.power = v;
      else if (tag === 'Value' && path === 'HeartRateBpm') cur.hr = v || undefined;
      else if (tag === 'Trackpoint') { samples.push(cur); cur = null; }
    },
  });
  if (!samples.length) throw new Error('No track points found');
  if (sport && !BIKE.test(sport)) throw new NotARide(`Not a ride (${sport})`);
  return finish(samples, { device, indoor: /zwift|virtual/i.test(device) });
}
