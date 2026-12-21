import { useMemo, useState } from 'react';
import { trendInsights } from '../analysis/insights';
import { DURATIONS } from '../analysis/metrics';
import { bestCurve, dayIndex, dayToMs, estimateFtp, fitCriticalPower, ftpHistory, trainingLoad, weekOf, weekStart } from '../analysis/model';
import type { Activity } from '../analysis/types';
import { db } from '../data/db';
import { settings } from '../settings';
import { useStore } from '../store';
import { curvePoints, DUR_TICKS } from './ActivityPage';
import { Chart, monthTicks } from './charts';
import { dec, int, shortDay, span } from './format';
import { ImportBox } from './History';
import { useLive } from './hooks';

const RANGES: [string, number][] = [['6 weeks', 42], ['3 months', 91], ['6 months', 182], ['1 year', 365], ['All time', 0]];

export function Trends({ open }: { open(id: string): void }) {
  const rides = useLive(() => db.activities.orderBy('start').toArray());
  const cfg = useStore(settings);
  const [range, setRange] = useState(91);
  const v = useMemo(() => (rides?.length ? work(rides, range) : null), [rides, range]);
  if (!rides) return <main className="page" />;
  if (!v) return <main className="page"><h1>Trends</h1><p className="lede">Your fitness, best power and weekly load will build up here. They need a few weeks of rides to mean much, so start by bringing in your history.</p><ImportBox /></main>;
  const { load, from, to, now, before } = v;
  const ticks = monthTicks(from, to, dayToMs);
  const name = (d: number) => shortDay(dayToMs(d));
  const fit = (k: 'fitness' | 'fatigue' | 'form') => load.filter((d) => d.day >= from).map((d) => [d.day, d[k]] as [number, number]);
  const change = before ? now.fitness - before.fitness : null;
  const label = RANGES.find((r) => r[1] === range)![0].toLowerCase();
  return (
    <main className="page wide">
      <div className="titlebar"><h1>Trends</h1><label className="inline">Show<select id="range" value={range} onChange={(e) => setRange(+e.target.value)}>{RANGES.map(([n, d]) => <option key={d} value={d}>{n}</option>)}</select></label></div>
      <dl className="figures">
        <div><dt>Fitness</dt><dd><b>{int(now.fitness)}</b><span>{change === null ? '42-day average load' : `${change >= 0 ? 'up' : 'down'} ${int(Math.abs(change))} over ${label}`}</span></dd></div>
        <div><dt>Fatigue</dt><dd><b>{int(now.fatigue)}</b><span>7-day average load</span></dd></div>
        <div><dt>Form</dt><dd><b>{now.form > 0 ? '+' : ''}{int(now.form)}</b><span>{now.form < -30 ? 'very tired' : now.form < -10 ? 'productive training' : now.form <= 5 ? 'balanced' : now.form <= 25 ? 'fresh' : 'losing fitness'}</span></dd></div>
        <div><dt>Estimated FTP</dt><dd><b>{v.eftp ? int(v.eftp) : '–'}</b>{v.eftp && <i>W</i>}<span>{v.eftp ? `${dec(v.eftp / cfg.weightKg, 1)} W/kg, set to ${cfg.ftp[cfg.ftp.length - 1].watts}` : 'needs a hard 20 minutes'}</span></dd></div>
        <div><dt>This week</dt><dd><b>{int(v.week.load)}</b><span>load in {v.week.rides} ride{v.week.rides === 1 ? '' : 's'}</span></dd></div>
      </dl>
      {v.insights.length > 0 && <section><h2>What stands out</h2><ul className="insights">{v.insights.map((x) => <li key={x.text}><b>{x.text}</b><span>{x.because}</span></li>)}</ul></section>}

      <section><h2>Fitness and fatigue</h2><p>Fitness follows six weeks of training. Fatigue follows the last seven days.</p>
        <Chart label="Fitness and fatigue" height={250} series={[{ name: 'Fitness', color: 'var(--power)', kind: 'area', points: fit('fitness') }, { name: 'Fatigue', color: 'var(--hr)', points: fit('fatigue') }]} xTicks={ticks} xName={name} table="Day" /></section>
      <section><h2>Form</h2><p>Fitness minus fatigue. Hard training pushes it down; rest brings it back up.</p>
        <Chart label="Form" height={150} series={[{ name: 'Form', color: 'var(--cadence)', kind: 'area', points: fit('form') }]} xTicks={ticks} xName={name} table="Day" /></section>
      <section><h2>Weekly load</h2>
        <Chart label="Weekly load" height={190} series={[{ name: 'Load', color: 'var(--power)', kind: 'bars', points: v.weeks.map((w) => [w.w, w.load]) }]} xTicks={v.weekTicks} xName={(w) => `Week of ${name(weekStart(w))}`} table="Week" /></section>
      {v.weeks.some((w) => w.easy + w.mid + w.hard > 0) && (
        <section><h2>How hard you ride</h2><p>Hours each week with power data. Most endurance riders do well with the easy part much the largest.</p>
          <Chart label="Hours by intensity" height={210} series={[
            { name: 'Easy (recovery, endurance)', color: 'var(--power)', kind: 'bars', points: v.weeks.map((w) => [w.w, w.easy]) },
            { name: 'Tempo', color: 'var(--cadence)', kind: 'bars', points: v.weeks.map((w) => [w.w, w.mid]) },
            { name: 'Hard (threshold and up)', color: 'var(--hr)', kind: 'bars', points: v.weeks.map((w) => [w.w, w.hard]) }]} xTicks={v.weekTicks} xName={(w) => `Week of ${name(weekStart(w))}`} yFmt={(y) => y.toFixed(1)} unit=" h" table="Week" /></section>
      )}
      {v.best.some((x) => x > 0) && (
        <section><h2>Best power for every duration</h2>
          <Chart label="Best power curve" height={270} log xTicks={DUR_TICKS} xName={span} unit=" W" table="Duration" series={[{ name: range ? `Last ${label}` : 'All rides', color: 'var(--power)', points: curvePoints(v.best) }, ...(range ? [{ name: 'All time', color: 'var(--hr)', points: curvePoints(v.all) }] : [])]} />
          {v.cp ? <p>Your critical power model: <b>{int(v.cp.cp)} W</b> you can hold for a long time, plus <b>{dec(v.cp.wPrime / 1000, 1)} kJ</b> to spend above it. {v.cp.r2 < 0.97 && 'The efforts behind it do not line up well, so treat this as rough until you have done some all-out 3 to 20 minute efforts.'}</p>
            : <p className="quiet">A critical power estimate needs all-out efforts between 3 and 20 minutes in this period.</p>}
          <h3>Personal bests</h3>
          <div className="scroll"><table className="data"><thead><tr><th>Duration</th><th>Power</th><th>W/kg now</th><th>Ride</th></tr></thead><tbody>{v.records.map((r) => <tr key={r.d} onClick={() => open(r.ride.id)}><td>{span(r.d)}</td><td>{int(r.w)} W</td><td>{dec(r.w / cfg.weightKg, 1)}</td><td>{shortDay(r.ride.start)} {new Date(r.ride.start).getFullYear()}, {r.ride.name}</td></tr>)}</tbody></table></div></section>
      )}
      {v.ftps.length > 2 && (
        <section><h2>Estimated FTP</h2><p>From your best 20 minutes or hour in the 90 days up to each week. It drops when you stop doing hard efforts, even if your fitness hasn't.</p>
          <Chart label="Estimated FTP" height={200} zero={false} series={[{ name: 'Estimated FTP', color: 'var(--power)', points: v.ftps.map((f) => [f.day, f.ftp]) }]} xTicks={ticks} xName={name} unit=" W" table="Week" /></section>
      )}
    </main>
  );
}

function work(rides: Activity[], range: number) {
  const today = Date.now();
  const load = trainingLoad(rides, today);
  const to = dayIndex(today);
  const from = range ? Math.max(load[0].day, to - range) : load[0].day;
  const inRange = rides.filter((r) => dayIndex(r.start) >= from);
  const weeks = new Map<number, { w: number; load: number; easy: number; mid: number; hard: number; rides: number }>();
  for (let w = weekOf(from); w <= weekOf(to); w++) weeks.set(w, { w, load: 0, easy: 0, mid: 0, hard: 0, rides: 0 });
  for (const r of rides) {
    const w = weeks.get(weekOf(dayIndex(r.start)));
    if (!w) continue;
    w.load += r.summary.load; w.rides++;
    const z = r.summary.powerZones;
    if (z) { w.easy += (z[0] + z[1]) / 3600; w.mid += z[2] / 3600; w.hard += (z[3] + z[4] + z[5] + z[6]) / 3600; }
  }
  const all = bestCurve(rides.map((r) => r.summary.curve));
  const best = bestCurve(inRange.map((r) => r.summary.curve));
  const recent = bestCurve(rides.filter((r) => r.start > today - 90 * 86_400_000).map((r) => r.summary.curve));
  const records = [5, 60, 300, 1200, 3600].flatMap((d) => {
    const i = DURATIONS.indexOf(d);
    const ride = rides.reduce<Activity | null>((b, r) => ((r.summary.curve?.[i] ?? 0) > (b?.summary.curve?.[i] ?? 0) ? r : b), null);
    return ride ? [{ d, w: ride.summary.curve![i], ride }] : [];
  });
  const weekList = [...weeks.values()];
  return {
    load, from, to, now: load[load.length - 1], before: range && from > load[0].day ? load.find((d) => d.day === from) : undefined,
    insights: trendInsights(load), weeks: weekList, week: weekList[weekList.length - 1],
    weekTicks: monthTicks(from, to, dayToMs).map(([d, t]) => [weekOf(d), t] as [number, string]),
    all, best, records, eftp: estimateFtp(recent), cp: fitCriticalPower(best), ftps: ftpHistory(rides, today).filter((f) => f.day >= from),
  };
}
