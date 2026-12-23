import { useRef, useState } from 'react';
import { localDate } from '../analysis/metrics';
import { bestCurve, estimateFtp } from '../analysis/model';
import { isBackup, makeBackup, restoreBackup } from '../data/backup';
import { db, rescore } from '../data/db';
import { fileStamp, shareFile } from '../data/files';
import { currentFtp, setFtp, settings, type Settings as S } from '../settings';
import { myName } from '../profiles';
import { useStore } from '../store';
import { Height, Weight } from './Body';
import { int } from './format';
import { useLive } from './hooks';
import { Num } from './Workouts';

export function Settings({ onProfiles }: { onProfiles(): void }) {
  const s = useStore(settings);
  const [ftp, setF] = useState(currentFtp());
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const curves = useLive(() => db.activities.where('start').above(Date.now() - 90 * 86_400_000).toArray()) ?? [];
  const guess = estimateFtp(bestCurve(curves.map((c) => c.summary.curve)));
  const hr = (p: Partial<S>) => { settings.set(p); setDirty(true); };

  const run = async (what: () => Promise<string>) => { setBusy(true); setMsg(''); try { setMsg(await what()); } catch (e) { setMsg(`That did not work: ${(e as Error).message}`); } finally { setBusy(false); } };
  const score = () => run(async () => { await rescore(settings.get(), (d, t) => setMsg(`Updating ride ${d} of ${t}`)); setDirty(false); return 'All rides updated.'; });
  const saveFtp = (w: number) => { setFtp(w, localDate(Date.now())); setF(w); setMsg(`FTP is ${w} W from today. Older rides keep the FTP they were ridden with.`); };

  return (
    <main className="page">
      <h1>Settings</h1>
      {msg && <p className="notice" role="status">{msg}</p>}
      <section><h2>Profile</h2><p>These settings are for <b>{myName()}</b>. <button className="link" onClick={onProfiles}>Switch or add a profile</button></p></section>
      <section><h2>FTP</h2><p>The power you could hold for about an hour. Workouts, zones and load all depend on it. Not sure? Ride the ramp test.</p>
        <div className="row"><Num id="ftp" label="FTP" unit="W" value={ftp} min={50} max={600} onChange={setF} /><button className="primary" disabled={ftp === currentFtp()} onClick={() => saveFtp(ftp)}>Save from today</button></div>
        {guess && Math.abs(guess - currentFtp()) > 4 && <p>Your best efforts in the last 90 days suggest about <b>{int(guess)} W</b>. <button className="link" onClick={() => saveFtp(Math.round(guess))}>Use {int(guess)} W</button></p>}
        {s.ftp.length > 0 && <FtpList s={s} changed={() => setDirty(true)} />}
      </section>
      <section><h2>You and your bike</h2>
        <div className="grid"><Weight id="weight" label="Your weight" kg={s.weightKg} min={66} max={440} onChange={(weightKg) => settings.set({ weightKg })} /><Height m={s.heightM} onChange={(heightM) => settings.set({ heightM })} /><Weight id="bike" label="Bike weight" kg={s.bikeKg} min={9} max={66} onChange={(bikeKg) => settings.set({ bikeKg })} /></div>
        <p className="quiet">Weight sets how fast you climb. Taller riders catch a little more wind.</p></section>
      <section><h2>Heart rate</h2><p>Threshold is roughly your average over an all-out hour. It sets your zones and scores rides without a power meter.</p>
        <div className="grid"><Num id="lthr" label="Threshold" unit="bpm" value={s.lthr} min={80} max={220} onChange={(lthr) => hr({ lthr })} /><Num id="maxhr" label="Maximum" unit="bpm" value={s.maxHr} min={100} max={230} onChange={(maxHr) => hr({ maxHr })} /><Num id="resthr" label="Resting" unit="bpm" value={s.restHr} min={30} max={100} onChange={(restHr) => hr({ restHr })} /></div></section>
      {dirty && <section className="callout"><p>Past rides still use the old numbers.</p><button className="primary" disabled={busy} onClick={score}>Update past rides</button></section>}
      <section><h2>Riding</h2>
        <fieldset className="pick"><legend>Dashboard while you ride</legend>{([['corsa', 'Corsa', 'A sports-car dial with your target marked on it.'], ['tele', 'Diretta', 'TV race graphics with a big coloured number and your last 90 seconds.']] as const).map(([id, name, about]) => <label key={id}><input type="radio" name="dash" checked={(s.dash === 'tele' ? 'tele' : 'corsa') === id} onChange={() => settings.set({ dash: id })} /><span><b>{name}</b>{about}</span></label>)}</fieldset>
        <label className="slide">How much of a hill you feel <output>{Math.round(s.hillFeel * 100)}%</output><input id="hill" type="range" min={0} max={1} step={0.05} value={s.hillFeel} onChange={(e) => settings.set({ hillFeel: +e.target.value })} /></label>
        <p className="quiet">At 50%, a 10% climb feels like 5% on the pedals. Your speed on the hill is the same either way.</p>
        <label className="check"><input id="battery" type="checkbox" checked={s.battery} onChange={(e) => settings.set({ battery: e.target.checked })} />Save battery: draw the world at 30 frames a second</label>
        <label className="check"><input id="sound" type="checkbox" checked={s.sound} onChange={(e) => settings.set({ sound: e.target.checked })} />Play sounds in the games</label></section>
      <section><h2>Backup</h2><p>One file with every ride, workout and setting in {myName()}'s profile. Back up each profile separately. Deleting the app deletes your rides, so save a backup somewhere else now and then, and before removing the app.</p>
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => run(async () => { const b = await makeBackup(settings.get(), (d, t) => setMsg(`Packing ride ${d} of ${t}`)); await shareFile(`ridelab-backup-${fileStamp(Date.now())}.zip`, b); return 'Backup ready.'; })}>Make a backup</button>
          <button disabled={busy} onClick={() => file.current!.click()}>Restore a backup</button>
          <input id="restore" ref={file} type="file" hidden accept=".zip,application/zip" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => {
            if (!(await isBackup(f))) throw new Error('that file is not a RideLab backup. To add rides from another service, use History.');
            const r = await restoreBackup(f, (d, t) => setMsg(`Restoring ride ${d} of ${t}`));
            settings.set(r.settings as Partial<S>); setF(currentFtp());
            return `Restored ${r.rides} rides and your settings.`;
          }); }} />
        </div></section>
    </main>
  );
}

function FtpList({ s, changed }: { s: S; changed(): void }) {
  const [date, setDate] = useState('');
  const [w, setW] = useState(200);
  const add = () => { settings.set({ ftp: [...s.ftp.filter((f) => f.from !== date), { from: date, watts: w }].sort((a, b) => (a.from < b.from ? -1 : 1)) }); setDate(''); changed(); };
  return (
    <details><summary>FTP history ({s.ftp.length})</summary>
      <ul className="plain">{s.ftp.map((f, i) => <li key={f.from}>{f.watts} W {i === 0 ? 'to begin with' : `from ${f.from}`} {s.ftp.length > 1 && <button className="link" onClick={() => { settings.set({ ftp: s.ftp.filter((x) => x !== f) }); changed(); }}>Remove</button>}</li>)}</ul>
      <p>If you know what your FTP was in the past, add it so old rides are scored fairly.</p>
      <div className="row"><label className="field">From<input id="ftp-date" type="date" max={localDate(Date.now())} value={date} onChange={(e) => setDate(e.target.value)} /></label><Num id="ftp-old" label="FTP" unit="W" value={w} min={50} max={600} onChange={setW} /><button disabled={!date} onClick={add}>Add</button></div>
    </details>
  );
}
