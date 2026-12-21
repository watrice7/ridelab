import { gunzipSync } from 'fflate';
import { summarize } from '../analysis/metrics';
import type { Activity, Athlete } from '../analysis/types';
import { db, saveRide } from './db';
import { isSameRide, richness } from './dedupe';
import { NotARide, parseFit, parseGpx, parseTcx, type ParsedRide } from './parse';
import { openZip } from './zip';

export interface ImportProgress {
  current: string; imported: number; duplicates: number; skipped: number; failed: number;
  problems: { file: string; why: string }[]; done: boolean;
}
interface CsvInfo { name: string; type: string }

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const RIDE = /\.(fit|gpx|tcx)(\.gz)?$/i;
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);

export function parseCsv(src: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** Strava's export lists each file's real name and sport in activities.csv. */
export function readStravaIndex(csv: string): Map<string, CsvInfo> {
  const [head = [], ...rows] = parseCsv(csv);
  const f = head.indexOf('Filename');
  const n = head.indexOf('Activity Name');
  const t = head.indexOf('Activity Type');
  const out = new Map<string, CsvInfo>();
  if (f >= 0) for (const r of rows) if (r[f]) out.set(base(r[f]), { name: r[n] ?? '', type: r[t] ?? '' });
  return out;
}

export function parseRide(name: string, bytes: Uint8Array, knownRide = false): ParsedRide {
  const raw = /\.gz$/i.test(name) ? gunzipSync(bytes) : bytes;
  const ext = name.replace(/\.gz$/i, '').split('.').pop()!.toLowerCase();
  if (ext === 'fit') return parseFit(raw);
  return ext === 'gpx' ? parseGpx(text(raw), knownRide) : parseTcx(text(raw));
}

function serviceOf(r: ParsedRide, fromStrava: boolean): string {
  if (/zwift/i.test(r.device ?? '')) return 'Zwift';
  if (/garmin/i.test(r.device ?? '')) return 'Garmin';
  return fromStrava ? 'Strava' : 'Imported';
}
function defaultName(start: number, indoor: boolean) {
  const h = new Date(start).getHours();
  return `${h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening'} ${indoor ? 'indoor ride' : 'ride'}`;
}

export class Importer {
  progress: ImportProgress = { current: '', imported: 0, duplicates: 0, skipped: 0, failed: 0, problems: [], done: false };
  constructor(private athlete: Athlete, private report: (p: ImportProgress) => void) {}

  async run(files: { name: string; blob: Blob }[]) {
    for (const f of files) await this.file(f.name, f.blob, 0);
    this.progress.done = true;
    this.emit();
    return this.progress;
  }
  private emit() { this.report({ ...this.progress, problems: [...this.progress.problems] }); }
  private fail(file: string, e: unknown) {
    this.progress.failed++;
    if (this.progress.problems.length < 200) this.progress.problems.push({ file: base(file), why: (e as Error).message || 'Could not be read' });
  }

  private async file(name: string, blob: Blob, depth: number) {
    if (/\.zip$/i.test(name)) {
      try { await this.zip(blob, depth); } catch (e) { this.fail(name, e); }
    } else if (RIDE.test(name)) await this.ride(name, new Uint8Array(await blob.arrayBuffer()));
    else this.fail(name, new Error('Not a FIT, GPX, TCX or zip file'));
    this.emit();
  }

  private async zip(blob: Blob, depth: number) {
    const entries = await openZip(blob);
    const csv = entries.find((e) => base(e.name) === 'activities.csv');
    const index = csv ? readStravaIndex(text(await csv.read())) : undefined;
    for (const e of entries) {
      if (e.name.startsWith('__MACOSX')) continue;
      if (RIDE.test(e.name)) {
        const info = index?.get(base(e.name));
        if (info && info.type && !/ride|cycl|bik|velomobile/i.test(info.type)) { this.progress.skipped++; continue; }
        try { await this.ride(e.name, await e.read(), info); } catch (x) { this.fail(e.name, x); }
      } else if (/\.zip$/i.test(e.name) && depth < 3) {
        try { await this.file(e.name, new Blob([await e.read() as BlobPart]), depth + 1); } catch (x) { this.fail(e.name, x); }
      }
    }
  }

  private async ride(name: string, bytes: Uint8Array, info?: CsvInfo) {
    this.progress.current = base(name);
    this.emit();
    let r: ParsedRide;
    try { r = parseRide(name, bytes, !!info); } catch (e) {
      if (e instanceof NotARide) this.progress.skipped++; else this.fail(name, e);
      return;
    }
    const indoor = r.indoor || /virtual/i.test(info?.type ?? '');
    const a: Activity = {
      id: crypto.randomUUID(), start: r.start, name: info?.name || r.name || defaultName(r.start, indoor),
      source: serviceOf(r, !!info), indoor, secs: r.streams.n, elapsed: r.elapsed, distance: r.distance, ascent: r.ascent,
      summary: summarize(r.streams, this.athlete, r.start),
    };
    const near = await db.activities.where('start').between(a.start - 6 * 3600_000, a.start + 6 * 3600_000).toArray();
    const twin = near.find((x) => isSameRide(a, x));
    if (!twin) { await saveRide(a, r.streams); this.progress.imported++; return; }
    this.progress.duplicates++;
    const old = await db.streams.get(twin.id);
    const better = !old || richness(r.streams) > richness(old) + 0.05;
    const named = info?.name && twin.source !== 'RideLab' ? info.name : twin.name;
    if (better) await saveRide({ ...a, id: twin.id, name: named, workoutId: twin.workoutId, laps: twin.laps }, r.streams);
    else if (named !== twin.name) await db.activities.update(twin.id, { name: named });
  }
}
