import { useEffect, useMemo, useRef, useState } from 'react';
import type { Activity } from '../analysis/types';
import { db } from '../data/db';
import type { ImportProgress } from '../data/importer';
import { settings } from '../settings';
import { createStore, useStore } from '../store';
import { hours, int, miles } from './format';
import { useLive } from './hooks';

/** Lives outside the page so an import carries on while you look around. */
export const importing = createStore<{ p: ImportProgress | null; error?: string }>({ p: null });
export function startImport(files: File[]) {
  if (!files.length) return;
  importing.set({ p: { current: files[0].name, imported: 0, duplicates: 0, skipped: 0, failed: 0, problems: [], done: false }, error: undefined });
  const w = new Worker(new URL('../data/import.worker.ts', import.meta.url), { type: 'module' });
  const { weightKg, bikeKg, lthr, maxHr, restHr, ftp } = settings.get();
  w.onmessage = (e: MessageEvent<ImportProgress>) => { importing.set({ p: e.data }); if (e.data.done) w.terminate(); };
  w.onerror = (e) => { importing.set({ p: null, error: `The import stopped: ${e.message || 'the file could not be read'}. Rides already added are safe; you can run it again.` }); w.terminate(); };
  w.postMessage({ files, athlete: { weightKg, bikeKg, lthr, maxHr, restHr, ftp } });
}

export function ImportBox() {
  const { p, error } = useStore(importing);
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="import">
      <h2>Bring in past rides</h2>
      <p>Choose FIT, GPX or TCX files, or a whole export zip from Strava, Garmin or Zwift. A ride recorded in more than one place is kept once, using the copy with the most data.</p>
      <div className="row"><button className="primary" disabled={!!p && !p.done} onClick={() => input.current!.click()}>Choose files</button>
        <input id="ride-files" ref={input} type="file" hidden multiple accept=".fit,.gpx,.tcx,.gz,.zip,application/zip,application/gzip,application/octet-stream,application/gpx+xml" onChange={(e) => { startImport([...(e.target.files ?? [])]); e.target.value = ''; }} />
        {p && <span role="status">{p.done ? 'Finished. ' : `Reading ${p.current}. `}{p.imported} added, {p.duplicates} already here, {p.skipped} not rides{p.failed ? `, ${p.failed} unreadable` : ''}.</span>}
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      {p && p.problems.length > 0 && <details><summary>What could not be read</summary><ul className="plain">{p.problems.map((x, i) => <li key={i}>{x.file}: {x.why}</li>)}</ul></details>}
      <details><summary>How to get your files</summary>
        <ul className="plain">
          <li><b>Strava:</b> on the website, Settings, My Account, Download or Delete Your Account, then Request Your Archive. It emails you a zip. Do not press delete.</li>
          <li><b>Garmin:</b> request an export from your Garmin account's data management page. It arrives as a zip.</li>
          <li><b>Zwift:</b> download the FIT file from each activity on zwift.com, or copy Documents/Zwift/Activities from the computer you ride on.</li>
        </ul></details>
    </section>
  );
}

const PAGE = 60;
export function History({ open }: { open(id: string): void }) {
  const rides = useLive(() => db.activities.orderBy('start').reverse().toArray());
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [q, kind]);
  const list = useMemo(() => (rides ?? []).filter((r) => (kind === 'all' || (kind === 'indoor') === r.indoor) && r.name.toLowerCase().includes(q.toLowerCase())), [rides, q, kind]);
  if (!rides) return <main className="page" />;
  const months: [string, Activity[]][] = [];
  for (const r of list.slice(0, shown)) {
    const m = new Date(r.start).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if (months.at(-1)?.[0] === m) months.at(-1)![1].push(r); else months.push([m, [r]]);
  }
  return (
    <main className="page">
      <h1>History</h1>
      {rides.length > 0 && (
        <div className="filters">
          <input id="search" type="search" placeholder="Search rides" aria-label="Search rides" value={q} onChange={(e) => setQ(e.target.value)} />
          <select id="kind" aria-label="Type of ride" value={kind} onChange={(e) => setKind(e.target.value)}><option value="all">All rides</option><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option></select>
          <span>{list.length} ride{list.length === 1 ? '' : 's'}</span>
        </div>
      )}
      {rides.length === 0 && <p className="lede">No rides yet. Ride one, or bring in your past rides so your fitness trends start with real history.</p>}
      {rides.length === 0 && <ImportBox />}
      {months.map(([m, rs]) => (
        <section key={m}><h2>{m}</h2>
          <ul className="rides">{rs.map((r) => (
            <li key={r.id}><button onClick={() => open(r.id)}>
              <time>{new Date(r.start).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</time>
              <span className="name"><b>{r.name}</b><small>{r.indoor ? 'Indoor' : 'Outdoor'}, from {r.source}</small></span>
              <span><b>{hours(r.secs)}</b><small>{miles(r.distance)} mi</small></span>
              <span><b>{r.summary.np ? `${int(r.summary.np)} W` : r.summary.avgHr ? `${int(r.summary.avgHr)} bpm` : '–'}</b><small>{r.summary.np ? 'normalized' : 'average'}</small></span>
              <span><b>{r.summary.loadFrom === 'none' ? '–' : int(r.summary.load)}</b><small>{r.summary.loadFrom === 'heart rate' ? 'load, est.' : 'load'}</small></span>
            </button></li>
          ))}</ul>
        </section>
      ))}
      {list.length > shown && <button onClick={() => setShown(shown + PAGE)}>Show more</button>}
      {rides.length > 0 && <ImportBox />}
    </main>
  );
}
