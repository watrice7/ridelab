import { useCallback, useEffect, useState } from 'react';
import { devices } from '../ble/devices';
import { db, saveRide, type LiveMeta } from '../data/db';
import { keepCopy } from '../data/files';
import { deleteProfile } from '../data/people';
import { writeFit } from '../data/fitWrite';
import { findWorkout } from '../engine/library';
import { discardLive, recoverRide, type RideResult } from '../engine/ride';
import type { Workout } from '../engine/workout';
import { payIn } from '../game/garage';
import { ME, profiles, rename } from '../profiles';
import { settings, setFtp } from '../settings';
import { useStore } from '../store';
import type { Road } from '../world/route';
import { ActivityPage } from './ActivityPage';
import { Devices } from './Devices';
import { Height, Weight } from './Body';
import { clock, LB } from './format';
import { Garage } from './Garage';
import { History } from './History';
import { toTop } from './hooks';
import { Icon } from './Icon';
import { Profiles } from './Profiles';
import { RideHome } from './RideHome';
import { RideScreen } from './RideScreen';
import { Settings } from './Settings';
import { Trends } from './Trends';
import { Num, Workouts } from './Workouts';

const TABS: [string, string][] = [['ride', 'Ride'], ['workouts', 'Workouts'], ['history', 'History'], ['trends', 'Trends'], ['devices', 'Devices'], ['settings', 'Settings']];

export function App() {
  const [tab, setTab] = useState('ride');
  const [workout, setWorkout] = useState<Workout>();
  const [riding, setRiding] = useState<Road | null>(null);
  const [open, setOpen] = useState<{ id: string; newFtp?: RideResult['newFtp'] } | null>(null);
  const [lost, setLost] = useState<LiveMeta | null>(null);
  const [error, setError] = useState('');
  const cfg = useStore(settings);

  useEffect(() => {
    devices.restore();
    void db.live.toArray().then((l) => setLost(l.sort((a, b) => b.updated - a.updated)[0] ?? null)).catch((e) => setError(`Your saved rides could not be opened: ${e.message}`));
    navigator.storage?.persist?.().catch(() => {});
  }, []);
  const [type, setType] = useState<string>();
  const go = useCallback((t: string, kind?: string) => { setOpen(null); setTab(t); setType(kind); toTop(); }, []);
  const store = useCallback(async (r: RideResult) => {
    await saveRide(r.activity, r.streams);
    payIn(r.activity);
    await discardLive(r.activity.id);
    setOpen({ id: r.activity.id, newFtp: r.newFtp });
    setTab('history'); setRiding(null); setWorkout(undefined); toTop();
    try { await keepCopy(r.activity.start, writeFit(r.activity, r.streams)); } catch (e) { setError(`The ride is saved, but its FIT copy could not be written: ${(e as Error).message}`); }
  }, []);
  const done = useCallback((r: RideResult) => { store(r).catch((e) => { setRiding(null); setError(`The ride could not be saved: ${e.message}. Reopen the app to recover it.`); }); }, [store]);
  const leave = useCallback(() => setRiding(null), []);

  if (riding) return <RideScreen route={riding} workout={workout} onDone={done} onLeave={leave} />;
  return (
    <div className="app">
      <nav aria-label="Main">{TABS.map(([id, name]) => <button key={id} aria-current={tab === id || (tab === 'garage' && id === 'ride') || (tab === 'profiles' && id === 'settings') ? 'page' : undefined} onClick={() => go(id)}><Icon name={id} /><span>{name}</span></button>)}</nav>
      <div className="body">
        {error && <div className="banner problem" role="alert"><p>{error}</p><button onClick={() => setError('')}>Close</button></div>}
        {lost && (
          <div className="banner" role="alert"><p><b>You have an unsaved ride</b> from {new Date(lost.start).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}, last saved {clock((lost.updated - lost.start) / 1000)} in.</p>
            <div className="row"><button className="primary" onClick={async () => { const m = lost; setLost(null); try { const w = m.workoutId ? findWorkout(m.workoutId) ?? await db.workouts.get(m.workoutId) : undefined; await store(await recoverRide(m, w)); } catch (e) { setError(`The ride could not be recovered: ${(e as Error).message}`); } }}>Save it</button>
              <button onClick={() => { void discardLive(lost.id); setLost(null); }}>Discard</button></div></div>
        )}
        {!cfg.setUp ? <Welcome /> : open ? <ActivityPage key={open.id} id={open.id} newFtp={open.newFtp} onBack={() => go('history')} onGarage={() => go('garage')} />
          : tab === 'ride' ? <RideHome workout={workout} onClearWorkout={() => setWorkout(undefined)} onStart={setRiding} go={go} />
            : tab === 'garage' ? <Garage onBack={() => go('ride')} /> : tab === 'workouts' ? <Workouts key={type} type={type} onRide={(w) => { setWorkout(w); go('ride'); }} />
              : tab === 'history' ? <History open={(id) => { setOpen({ id }); toTop(); }} />
                : tab === 'trends' ? <Trends open={(id) => { setOpen({ id }); toTop(); }} />
                  : tab === 'devices' ? <Devices /> : tab === 'profiles' ? <Profiles onBack={() => go('ride')} /> : <Settings onProfiles={() => go('profiles')} />}
      </div>
    </div>
  );
}

function Welcome() {
  const [name, setName] = useState('');
  const [kg, setKg] = useState(165 * LB);
  const [m, setM] = useState(70 * 0.0254);
  const others = useStore(profiles).list.filter((p) => p.id !== ME);
  const [ftp, setF] = useState(200);
  const [maxHr, setMax] = useState(185);
  return (
    <main className="page welcome">
      <h1>Set up your numbers</h1>
      <p className="lede">These make speed, resistance and training load fit you. A rough guess is fine; you can change them later, and the ramp test will find your FTP.</p>
      <label className="field">Your name<input id="s-name" className="name" maxLength={24} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="grid"><Weight id="s-weight" label="Your weight" kg={kg} min={66} max={440} onChange={setKg} /><Height m={m} onChange={setM} /><Num id="s-ftp" label="FTP" unit="W" value={ftp} min={50} max={600} onChange={setF} /><Num id="s-hr" label="Maximum heart rate" unit="bpm" value={maxHr} min={100} max={230} onChange={setMax} /></div>
      <div className="row"><button className="primary big" onClick={() => { rename(ME, name.trim()); setFtp(ftp, ''); settings.set({ weightKg: kg, heightM: m, maxHr, lthr: Math.round(maxHr * 0.89), setUp: true }); }}>Continue</button>
        {others.length > 0 && <button className="big" onClick={async () => { await deleteProfile(ME); location.reload(); }}>Cancel</button>}</div>
    </main>
  );
}
