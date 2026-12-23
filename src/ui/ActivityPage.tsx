import { useMemo, useState } from 'react';
import { compareLaps, detectIntervals } from '../analysis/intervals';
import { rideInsights } from '../analysis/insights';
import { DURATIONS, POWER_ZONES, sectionStats } from '../analysis/metrics';
import { bestCurve, fitCriticalPower, wPrimeBalance } from '../analysis/model';
import type { Activity, Streams } from '../analysis/types';
import { db, deleteRide } from '../data/db';
import { fileStamp, shareFile } from '../data/files';
import { writeFit } from '../data/fitWrite';
import { GEARS } from '../engine/gears';
import type { RideResult } from '../engine/ride';
import { setFtp, settings } from '../settings';
import { useStore } from '../store';
import { localDate } from '../analysis/metrics';
import { Chart, ZoneBars, type Series } from './charts';
import { clock, day, dec, feet, FT, hours, int, MILE, miles, mph, shortDay, span } from './format';
import { useLive } from './hooks';
import { smooth, StreamChart, type Panel } from './StreamChart';

export const DUR_TICKS: [number, string][] = [[1, '1 s'], [5, '5 s'], [15, '15 s'], [60, '1 min'], [300, '5 min'], [1200, '20 min'], [3600, '1 h'], [10800, '3 h']];
export const curvePoints = (c?: number[]): [number, number][] => (c ?? []).flatMap((w, i) => (w > 0 ? [[DURATIONS[i], w] as [number, number]] : []));

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function ActivityPage({ id, newFtp, onBack, onGarage }: { id: string; newFtp?: RideResult['newFtp']; onBack(): void; onGarage(): void }) {
  const data = useLive(async () => { const [a, s] = await Promise.all([db.activities.get(id), db.streams.get(id)]); return { a, s }; }, [id]);
  const others = useLive(() => db.activities.orderBy('start').toArray()) ?? [];
  if (!data) return <main className="page" />;
  if (!data.a || !data.s) return <main className="page"><button className="link" onClick={onBack}>Back to history</button><p>This ride is no longer here.</p></main>;
  return <Loaded a={data.a} s={data.s} others={others} newFtp={newFtp} onBack={onBack} onGarage={onGarage} />;
}

function Loaded({ a, s, others, newFtp, onBack, onGarage }: { a: Activity; s: Streams; others: Activity[]; newFtp?: RideResult['newFtp']; onBack(): void; onGarage(): void }) {
  const cfg = useStore(settings);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [blur, setBlur] = useState(5);
  const [other, setOther] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [ftpDone, setFtpDone] = useState(false);
  const [err, setErr] = useState('');
  const m = a.summary;

  const ninety = useMemo(() => bestCurve(others.filter((o) => o.id !== a.id && o.start < a.start && o.start > a.start - 90 * 86_400_000).map((o) => o.summary.curve)), [others, a]);
  const model = useMemo(() => fitCriticalPower(bestCurve([ninety, m.curve])), [ninety, m.curve]);
  const wbal = useMemo(() => (s.power && model ? wPrimeBalance(s.power, model) : null), [s, model]);
  const intervals = useMemo(() => detectIntervals(s, m.ftp), [s, m.ftp]);
  const laps = useMemo(() => compareLaps(s, a.laps ?? []), [s, a.laps]);
  const insights = useMemo(() => rideInsights(a, others), [a, others]);
  const panels = useMemo<Panel[]>(() => {
    const p: Panel[] = [];
    if (s.power) p.push({ key: 'p', name: 'Power', unit: 'W', color: 'var(--power)', data: smooth(s.power, blur), height: 130, floor: 0, line: { y: m.ftp, name: `FTP ${m.ftp} W` } });
    if (s.hr) p.push({ key: 'h', name: 'Heart rate', unit: 'bpm', color: 'var(--hr)', data: s.hr, height: 84 });
    if (s.cadence) p.push({ key: 'c', name: 'Cadence', unit: 'rpm', color: 'var(--cadence)', data: smooth(s.cadence, blur), height: 60, floor: 0 });
    if (wbal) p.push({ key: 'w', name: "W' balance", unit: 'kJ left', color: 'var(--power)', data: wbal.map((v) => v / 1000), height: 60, floor: 0, area: true, fmt: (v) => (v === v ? v.toFixed(1) : '–') });
    if (s.altitude) p.push({ key: 'e', name: 'Elevation', unit: 'ft', color: 'var(--soft)', data: s.altitude.map((v) => v / FT), height: 46, area: true });
    if (!s.power && s.speed) p.push({ key: 'v', name: 'Speed', unit: 'mph', color: 'var(--power)', data: s.speed.map((v) => (v * 3600) / MILE), height: 90, floor: 0, fmt: (v) => (v === v ? v.toFixed(1) : '–') });
    return p;
  }, [s, blur, wbal, m.ftp]);
  const part = useMemo(() => (sel && sel[1] - sel[0] >= 2 ? sectionStats(s, sel[0], sel[1]) : null), [s, sel]);
  const versus = others.find((o) => o.id === other);
  const share = async () => { setErr(''); try { await shareFile(`${fileStamp(a.start)}.fit`, new Blob([writeFit(a, s) as BlobPart], { type: 'application/octet-stream' })); } catch (e) { setErr(`Could not export: ${(e as Error).message}`); } };

  return (
    <main className="page wide">
      <button className="link" onClick={onBack}>Back to history</button>
      <div className="titlebar">
        {name === null ? <h1>{a.name}</h1> : <input id="ride-name" className="rename" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={() => { if (name.trim()) void db.activities.update(a.id, { name: name.trim() }); setName(null); }} />}
        <div className="row"><button onClick={() => setName(a.name)}>Rename</button><button onClick={share}>Export FIT</button>
          {sure ? <button className="danger" onClick={async () => { await deleteRide(a.id); onBack(); }}>Yes, delete this ride</button> : <button onClick={() => setSure(true)}>Delete</button>}</div>
      </div>
      <p className="quiet">{day(a.start)}, {a.indoor ? 'indoor' : 'outdoor'}, from {a.source}</p>
      {err && <p className="problem" role="alert">{err}</p>}

      {a.game && (
        <section className="callout"><h2>{int(a.game.points)} points{a.game.finished ? '' : ', ended early'}</h2>
          <p>{plural(a.game.escapes, 'escape')}, {plural(a.game.busts, 'bust')}, {plural(a.game.hardRoads, a.game.deliveries === undefined ? 'hard road' : 'steep street')} and {plural(a.game.coins, 'coin')}.{a.game.deliveries !== undefined && ` Parcels delivered: ${a.game.deliveries}. Hideouts used: ${a.game.hideouts ?? 0}. Trams beaten: ${a.game.trams ?? 0}. Close calls: ${a.game.closeCalls ?? 0}.`}{a.game.bestSprint > 0 && ` Best sprint ${a.game.bestSprint} W.`}</p>
          <div className="row"><button className="primary" onClick={onGarage}>Open the garage</button></div></section>
      )}
      {newFtp && !ftpDone && (
        <section className="callout"><h2>Your test puts FTP at {newFtp.watts} W</h2><p>That is {newFtp.how}. You are set to {cfg.ftp[cfg.ftp.length - 1].watts} W now.</p>
          <div className="row"><button className="primary" onClick={() => { setFtp(newFtp.watts, localDate(a.start)); setFtpDone(true); }}>Use {newFtp.watts} W</button><button onClick={() => setFtpDone(true)}>Keep my current FTP</button></div></section>
      )}

      <dl className="figures three">
        <Fig k="Time" v={clock(a.secs)} n={a.elapsed > a.secs + 60 ? `${clock(a.elapsed)} with stops` : `${miles(a.distance)} miles`} />
        {m.np !== undefined && <Fig k="Normalized power" v={int(m.np)} u="W" n={`${int(m.avgPower)} W average, ${dec(m.np / cfg.weightKg, 1)} W/kg`} />}
        {m.loadFrom !== 'none' && <Fig k={m.loadFrom === 'power' ? 'Training load' : 'Load, estimated'} v={int(m.load)} n={m.loadFrom === 'power' ? `intensity ${Math.round(m.intensity! * 100)}% of FTP` : 'from heart rate'} />}
        {m.kj !== undefined && <Fig k="Work" v={int(m.kj)} u="kJ" n={`steadiness ${dec(m.vi)} (1.00 is even)`} />}
        {m.avgHr !== undefined && <Fig k="Heart rate" v={int(m.avgHr)} u="bpm" n={`${int(m.maxHr)} peak`} />}
        {m.drift !== undefined ? <Fig k="Heart rate drift" v={`${dec(m.drift, 1)}%`} n={`${dec(m.ef)} W per beat`} /> : m.avgCadence !== undefined && <Fig k="Cadence" v={int(m.avgCadence)} u="rpm" n="while pedalling" />}
      </dl>

      {insights.length > 0 && <section><h2>What stands out</h2><ul className="insights">{insights.map((x) => <li key={x.text}><b>{x.text}</b><span>{x.because}</span></li>)}</ul></section>}

      <section>
        <div className="titlebar"><h2>The ride, second by second</h2>
          <label className="inline">Smoothing<select id="blur" value={blur} onChange={(e) => setBlur(+e.target.value)}><option value={1}>None</option><option value={5}>5 s</option><option value={15}>15 s</option><option value={30}>30 s</option></select></label></div>
        <StreamChart streams={s} panels={panels} marks={intervals} selection={sel} onSelect={setSel} />
        {part && sel && (
          <dl className="figures small">
            <Fig k="Selected" v={clock(part.secs)} n={`${clock(sel[0])} to ${clock(sel[1])}`} />
            {part.avgPower !== undefined && <Fig k="Average power" v={int(part.avgPower)} u="W" n={part.np ? `${int(part.np)} W normalized` : `${int(part.maxPower)} W peak`} />}
            {part.avgHr !== undefined && <Fig k="Heart rate" v={int(part.avgHr)} u="bpm" n={`${int(part.maxHr)} peak`} />}
            {part.avgCadence !== undefined && <Fig k="Cadence" v={int(part.avgCadence)} u="rpm" />}
            {part.avgSpeed !== undefined && <Fig k="Speed" v={mph(part.avgSpeed)} u="mph" n={`${feet(part.ascent)} ft up`} />}
          </dl>
        )}
        {intervals.length > 0 && <p className="quiet">The bars under the power chart mark hard efforts found in this ride.</p>}
        {wbal && model && <p className="quiet">W' balance is how much effort above your critical power of {int(model.cp)} W you had left, out of {(model.wPrime / 1000).toFixed(1)} kJ. {wbal.some((x) => x < 0) ? 'It went below zero, which means your real capacity is higher than this estimate.' : ''}</p>}
      </section>

      {laps.length > 0 && (
        <section><h2>{a.game ? (a.routeId === 'city' ? 'You against the gang' : 'You against the cops') : 'Workout, planned and ridden'}</h2><div className="scroll"><table className="data"><thead><tr><th>{a.game ? 'Chase' : 'Step'}</th><th>Time</th><th>{a.game ? (a.routeId === 'city' ? 'Gang' : 'Cops') : 'Target'}</th><th>{a.game ? 'You' : 'Ridden'}</th><th>Result</th></tr></thead>
          <tbody>{laps.map((l, i) => <tr key={i} onClick={() => setSel([l.start, l.start + l.secs])}><td>{l.label ?? `Step ${i + 1}`}</td><td>{clock(l.secs)}</td><td>{l.target} W</td><td>{int(l.actual)} W</td><td>{l.verdict === 'on target' ? 'On target' : `${Math.abs(Math.round((l.ratio - 1) * 100))}% ${l.verdict}`}</td></tr>)}</tbody></table></div></section>
      )}
      {intervals.length > 0 && (
        <section><h2>Hard efforts</h2><div className="scroll"><table className="data"><thead><tr><th>Start</th><th>Length</th><th>Average</th><th>Zone</th><th>Heart rate</th><th>Cadence</th></tr></thead>
          <tbody>{intervals.slice(0, 40).map((v) => <tr key={v.start} onClick={() => setSel([v.start, v.start + v.secs])}><td>{clock(v.start)}</td><td>{clock(v.secs)}</td><td>{int(v.avgPower)} W</td><td>{POWER_ZONES[v.zone].name}</td><td>{int(v.avgHr)}</td><td>{int(v.avgCadence)}</td></tr>)}</tbody></table></div>
          <p className="quiet">Tap a row to see it on the chart.</p></section>
      )}

      {(m.powerZones || m.hrZones) && (
        <section className="two">
          {m.powerZones && <div><h2>Time in power zones</h2><ZoneBars secs={m.powerZones} kind="power" reference={m.ftp} /></div>}
          {m.hrZones && <div><h2>Time in heart rate zones</h2><ZoneBars secs={m.hrZones} kind="hr" reference={cfg.lthr} /></div>}
        </section>
      )}

      {m.curve && (
        <section>
          <div className="titlebar"><h2>Best power for every duration</h2>
            <label className="inline">Compare with<select id="versus" value={other} onChange={(e) => setOther(e.target.value)}><option value="">90 days before</option>{others.filter((o) => o.id !== a.id && o.summary.curve).reverse().slice(0, 200).map((o) => <option key={o.id} value={o.id}>{shortDay(o.start)}, {o.name}</option>)}</select></label></div>
          <Chart label="Power curve" height={260} log xTicks={DUR_TICKS} xName={span} unit=" W" table="Duration" series={[
            { name: 'This ride', color: 'var(--power)', points: curvePoints(m.curve) },
            ...(versus ? [{ name: versus.name, color: 'var(--hr)', points: curvePoints(versus.summary.curve) }] : ninety.some((x) => x > 0) ? [{ name: '90 days before', color: 'var(--hr)', points: curvePoints(ninety) }] : []),
          ]} />
          {versus && <Compare a={a} b={versus} />}
          {(m.curve1000 || m.curve2000) && <Tired m={m} />}
        </section>
      )}
      {s.power && s.cadence && <Pedalling s={s} ftp={m.ftp} />}
      {s.gear && <GearUse gear={s.gear} />}
    </main>
  );
}

const Fig = ({ k, v, u, n }: { k: string; v: string; u?: string; n?: string }) => <div><dt>{k}</dt><dd><b>{v}</b>{u && <i>{u}</i>}{n && <span>{n}</span>}</dd></div>;

function Compare({ a, b }: { a: Activity; b: Activity }) {
  const rows: [string, (x: Activity) => string][] = [
    ['Time', (x) => hours(x.secs)], ['Distance', (x) => `${miles(x.distance)} miles`], ['Normalized power', (x) => `${int(x.summary.np)} W`], ['Load', (x) => int(x.summary.load)],
    ['Heart rate', (x) => `${int(x.summary.avgHr)} bpm`], ['Watts per heartbeat', (x) => dec(x.summary.ef)], ['Heart rate drift', (x) => (x.summary.drift === undefined ? '–' : `${dec(x.summary.drift, 1)}%`)], ['Cadence', (x) => int(x.summary.avgCadence)],
  ];
  return <div className="scroll"><table className="data"><thead><tr><th /><th>This ride</th><th>{b.name}, {shortDay(b.start)}</th></tr></thead><tbody>{rows.map(([k, f]) => <tr key={k}><td>{k}</td><td>{f(a)}</td><td>{f(b)}</td></tr>)}</tbody></table></div>;
}

/** How much of your best power is left once you are tired. */
function Tired({ m }: { m: Activity['summary'] }) {
  const cols = [['After 1,000 kJ', m.curve1000], ['After 2,000 kJ', m.curve2000]].filter((c): c is [string, number[]] => !!c[1]);
  const rows = [60, 300, 1200].map((d) => ({ d, i: DURATIONS.indexOf(d) })).filter(({ i }) => cols.some(([, c]) => c[i] > 0));
  if (!rows.length) return null;
  return (
    <><h3>Power when tired</h3><div className="scroll"><table className="data"><thead><tr><th>Best</th><th>Whole ride</th>{cols.map(([n]) => <th key={n}>{n}</th>)}</tr></thead>
      <tbody>{rows.map(({ d, i }) => <tr key={d}><td>{span(d)}</td><td>{int(m.curve![i])} W</td>{cols.map(([n, c]) => <td key={n}>{c[i] ? `${int(c[i])} W, ${Math.round((c[i] / m.curve![i]) * 100)}%` : '–'}</td>)}</tr>)}</tbody></table></div></>
  );
}

const CRANK = 0.1725;
/** Share of time by cadence and pedal force, split at the force and cadence of riding at FTP. */
function Pedalling({ s, ftp }: { s: Streams; ftp: number }) {
  const { grid, n, forceMax } = useMemo(() => {
    const g = Array.from({ length: 8 }, () => new Array<number>(12).fill(0));
    let k = 0;
    const top = Math.max(300, (ftp * 60 * 2.4) / (90 * Math.PI * 2 * CRANK));
    for (let i = 0; i < s.n; i++) {
      const c = s.cadence![i]; const p = s.power![i];
      if (!(c >= 30 && c < 150 && p > 5)) continue;
      const f = (p * 60) / (c * Math.PI * 2 * CRANK);
      g[Math.min(7, Math.floor((f / top) * 8))][Math.floor((c - 30) / 10)]++;
      k++;
    }
    return { grid: g, n: k, forceMax: top };
  }, [s, ftp]);
  if (n < 300) return null;
  const peak = Math.max(...grid.flat());
  return (
    <section><h2>Cadence and pedal force</h2><p>Stronger colour is where you spent more time. Low and to the right means spinning; high and to the left means pushing a big gear.</p>
      <div className="scroll"><table className="heat"><tbody>{[...grid].reverse().map((row, r) => { const i = 7 - r; return <tr key={i}><th scope="row">{Math.round((i / 8) * forceMax)} N</th>{row.map((v, c) => { const share = v / n; return <td key={c} title={`${30 + c * 10}–${39 + c * 10} rpm: ${(share * 100).toFixed(1)}% of the time`} style={{ '--heat': v ? 0.12 + 0.88 * Math.sqrt(v / peak) : 0 } as React.CSSProperties}>{share >= 0.05 ? `${Math.round(share * 100)}%` : ''}</td>; })}</tr>; })}
        <tr><th>rpm</th>{grid[0].map((_, c) => <th key={c}>{30 + c * 10}</th>)}</tr></tbody></table></div></section>
  );
}

function GearUse({ gear }: { gear: Float32Array }) {
  const pts = useMemo(() => {
    const c = new Array<number>(GEARS.length).fill(0);
    for (const g of gear) if (g === g) c[g - 1]++;
    return c.map((v, i) => [i + 1, v / 60] as [number, number]);
  }, [gear]);
  if (!pts.some(([, v]) => v > 0)) return null;
  const series: Series[] = [{ name: 'Minutes', color: 'var(--power)', kind: 'bars', points: pts }];
  return <section><h2>Gears you used</h2><Chart label="Minutes in each gear" height={180} series={series} xTicks={[1, 4, 8, 12, 16, 20, 24].map((g) => [g, String(g)])} xName={(g) => `Gear ${g}`} yFmt={(y) => (y >= 10 ? String(Math.round(y)) : y.toFixed(1))} unit=" min" table="Gear" /></section>;
}
