import { strToU8, zipSync } from 'fflate';
import { summarize } from '../src/analysis/metrics';
import type { Activity, Athlete, Streams } from '../src/analysis/types';
import { writeFit } from '../src/data/fitWrite';

const athlete: Athlete = { weightKg: 75, bikeKg: 8, heightM: 1.78, lthr: 165, maxHr: 185, restHr: 55, ftp: [{ from: '2000-01-01', watts: 230 }] };
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** Believable invented rides: an improving rider with easy, tempo and interval days. */
function makeRide(start: number, form: number, kind: number): [Activity, Streams] {
  const ftp = 215 + form * 35;
  const n = Math.round((kind === 0 ? 4200 + rnd() * 4200 : 3000 + rnd() * 1200));
  const s: Streams = { n, pauses: [], power: new Float32Array(n), hr: new Float32Array(n), cadence: new Float32Array(n), speed: new Float32Array(n), distance: new Float32Array(n), altitude: new Float32Array(n) };
  let hr = 95; let d = 0; let slow = 0;
  for (let i = 0; i < n; i++) {
    let f = 0.66;
    if (i < 480) f = 0.45 + (i / 480) * 0.25;
    else if (kind === 1 && i < n - 400) f = (i - 480) % 420 < 240 ? 1.1 : 0.5;
    else if (kind === 2 && i < n - 400) f = (i - 480) % 960 < 720 ? 0.92 : 0.55;
    else if (kind === 3 && i > 700 && i < 1900) f = 1.04;
    slow += (rnd() - 0.5) * 0.02 - slow * 0.02;
    const p = Math.max(0, ftp * (f + slow) * (0.93 + rnd() * 0.14));
    hr += (78 + (p / ftp) * 88 + (i / n) * 9 - hr) / 35;
    const alt = 80 + 40 * Math.sin(i / 700) + 12 * Math.sin(i / 160);
    s.power![i] = p; s.hr![i] = hr; s.cadence![i] = 86 + (f > 1 ? 6 : 0) + rnd() * 5; s.speed![i] = 7 + p / 60; d += 7 + p / 60; s.distance![i] = d; s.altitude![i] = alt;
  }
  const a: Activity = { id: '', start, name: '', source: '', indoor: kind !== 0, secs: n, elapsed: n, distance: d, ascent: 300, summary: summarize(s, athlete, start) };
  return [a, s];
}
const gpx = (start: number, n: number) => `<gpx creator="x"><trk><type>cycling</type><trkseg>${Array.from({ length: n / 5 }, (_, i) => `<trkpt lat="${51 + i * 0.0004}" lon="-1"><ele>${80 + (i % 50)}</ele><time>${new Date(start + i * 5000).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`;

export function exportZip(weeks: number, end = Date.now()): { zip: Buffer; rides: number; copies: number } {
  const files: Record<string, Uint8Array> = { 'profile.csv': strToU8('x') };
  const rows = ['Activity ID,Activity Name,Activity Type,Filename'];
  let rides = 0; let copies = 0;
  for (let w = weeks; w > 0; w--) {
    const restWeek = w % 4 === 0;
    for (const [k, day] of (restWeek ? [1, 4] : [1, 3, 5, 6]).entries()) {
      const start = Math.floor((end - w * 7 * 86_400_000 + day * 86_400_000) / 1000) * 1000;
      const kind = day === 6 ? 0 : day === 3 ? 1 : day === 1 ? 2 : w % 6 === 1 ? 3 : 2;
      const [a, s] = makeRide(start, 1 - w / weeks, kind);
      files[`activities/${rides}.fit`] = writeFit(a, s);
      rows.push(`${rides},"${['Long ride', 'VO2 intervals', 'Sweet spot', 'Hard twenty'][kind]}",Ride,activities/${rides}.fit`);
      if (k === 0 && w % 5 === 0) { files[`activities/copy${copies}.gpx`] = strToU8(gpx(start + 6000, s.n)); copies++; }
      rides++;
    }
  }
  files['activities.csv'] = strToU8(rows.join('\n'));
  return { zip: Buffer.from(zipSync(files, { level: 1 })), rides, copies };
}
