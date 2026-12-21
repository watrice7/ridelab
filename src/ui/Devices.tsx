import { useEffect, useState, useSyncExternalStore } from 'react';
import { devices, type Slot } from '../ble/devices';
import { getLog, getLogVersion, logAsText, subscribeLog } from '../ble/log';
import { shareFile } from '../data/files';
import { GEARS, trainerGrade } from '../engine/gears';
import { TRAINER_CRR } from '../engine/gears';
import { CW } from '../engine/physics';
import { useStore } from '../store';

const INFO: { slot: Slot; name: string; help: string }[] = [
  { slot: 'trainer', name: 'Trainer', help: 'Wake it by turning the pedals. Close Zwift and the Wahoo app first, because it accepts one app at a time.' },
  { slot: 'clickRight', name: 'Zwift Click, right puck', help: 'Press a button to wake it. This puck shifts both ways: + is harder, B is easier.' },
  { slot: 'clickLeft', name: 'Zwift Click, left puck', help: 'Optional. It tends to stop after a minute unless you have connected it in Zwift recently.' },
  { slot: 'hr', name: 'Heart rate strap', help: 'Any Bluetooth strap. Put it on first so it wakes up.' },
];
const WORD = { none: 'Not set up', connecting: 'Connecting', connected: 'Connected', reconnecting: 'Reconnecting', failed: 'Not found, still trying' };

export function Devices() {
  const s = useStore(devices.store);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => { clearInterval(t); void devices.stopScan(); }; }, []);
  const live = devices.live;
  const v = (x: number | null, u: string) => (x === null ? '–' : `${Math.round(x)} ${u}`);
  return (
    <main className="page">
      <h1>Devices</h1>
      {s.scanError && <p className="problem" role="alert">{s.scanError}</p>}
      <ul className="devices">
        {INFO.map(({ slot, name, help }) => {
          const d = s.slots[slot];
          const scanning = s.scanning === slot;
          return (
            <li key={slot}>
              <div className="head">
                <i className={`light ${d.link}`} />
                <div><h2>{name}</h2><p>{d.link === 'none' ? help : `${d.name}. ${WORD[d.link]}${d.battery !== undefined ? `, battery ${d.battery}%` : ''}${d.firmware ? `, firmware ${d.firmware}` : ''}`}</p></div>
                {d.link === 'none' ? (scanning ? <button onClick={() => devices.stopScan()}>Stop</button> : <button className="primary" onClick={() => devices.scan(slot)}>Find</button>)
                  : <button onClick={() => devices.forget(slot)}>Remove</button>}
              </div>
              {d.error && d.link !== 'connected' && <p className="problem">{d.error}</p>}
              {d.note && <p className="problem">{d.note}</p>}
              {scanning && (
                <div className="hits">
                  {s.hits.length ? s.hits.map((h) => (
                    <button key={h.id} onClick={() => devices.connect(slot, h)}><b>{h.name}{h.side ? `, ${h.side}` : ''}</b><span>{h.rssi !== undefined ? (h.rssi > -60 ? 'very close' : h.rssi > -75 ? 'nearby' : 'far away') : ''}</span></button>
                  )) : <p className="quiet">Looking nearby</p>}
                </div>
              )}
              {slot === 'trainer' && d.link === 'connected' && <TrainerTest power={v(live.power, 'W')} cadence={v(live.cadence, 'rpm')} />}
              {slot === 'hr' && d.link === 'connected' && <p className="reading">{v(live.hr, 'bpm')}</p>}
              {slot === 'clickRight' && s.lastButton && <p className="reading">Last button: {s.lastButton.button === 'plus' ? '+' : s.lastButton.button === 'minus' ? '–' : s.lastButton.button.toUpperCase()}</p>}
            </li>
          );
        })}
      </ul>
      <section>
        <h2>If the Click stops working</h2>
        <p>Zwift locks these pucks to its own app. Open Zwift, connect the Click there and use it for a few minutes, then close Zwift completely. People report that this lasts about a day. You need a Zwift login but not a subscription.</p>
      </section>
      <section>
        <h2>Try it without hardware</h2>
        <p>Pretend devices let you explore the app. Rides you save this way go into your history like any other, so delete them afterwards.</p>
        <button onClick={() => devices.setSimulated(!s.simulated)}>{s.simulated ? 'Stop using pretend devices' : 'Use pretend devices'}</button>
        {s.simulated && <SimControls />}
      </section>
      <Log />
    </main>
  );
}

function TrainerTest({ power, cadence }: { power: string; cadence: string }) {
  const [sent, setSent] = useState('');
  const erg = (w: number) => { devices.trainer?.setPower(w); setSent(`Holding ${w} W. It should feel the same at any cadence.`); };
  const hill = (g: number) => {
    const { grade } = trainerGrade({ grade: g, hillFeel: 1, ratio: GEARS[11], realRatio: 34 / 14, cadence: 80, roadSpeed: 7, kg: 83 });
    devices.trainer?.setSimulation(grade, TRAINER_CRR, CW);
    setSent(`Simulating a ${g}% hill.`);
  };
  return (
    <div className="test">
      <p className="reading">{power}, {cadence}</p>
      <div className="row"><button onClick={() => erg(100)}>100 W</button><button onClick={() => erg(180)}>180 W</button><button onClick={() => hill(0)}>Flat road</button><button onClick={() => hill(6)}>6% hill</button></div>
      {sent && <p role="status">{sent}</p>}
    </div>
  );
}

function SimControls() {
  const sim = devices.sim!;
  const [effort, setEffort] = useState(sim.effort);
  const [resting, setResting] = useState(sim.resting);
  return (
    <div className="test">
      <label className="slide">Rider effort <output>{effort} W</output><input id="sim-effort" type="range" min={60} max={450} step={10} value={effort} onChange={(e) => { sim.effort = +e.target.value; setEffort(+e.target.value); }} /></label>
      <div className="row"><button onClick={() => { sim.resting = !sim.resting; setResting(sim.resting); }}>{resting ? 'Start pedalling' : 'Stop pedalling'}</button><button onClick={() => sim.press('plus')}>Press +</button><button onClick={() => sim.press('b')}>Press B</button></div>
    </div>
  );
}

function Log() {
  useSyncExternalStore(subscribeLog, getLogVersion);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState('');
  return (
    <section>
      <h2>Bluetooth log</h2>
      <p>If something misbehaves, use the device for a minute, then share this. It lists the raw messages and no personal details beyond heart rate and power.</p>
      <div className="row">
        <button onClick={() => setOpen(!open)}>{open ? 'Hide log' : 'Show log'}</button>
        <button onClick={async () => { try { await navigator.clipboard.writeText(logAsText()); setSaid('Copied'); } catch { setSaid('Copying is blocked here. Use Share instead.'); } }}>Copy</button>
        <button onClick={() => shareFile('ridelab-bluetooth-log.txt', new Blob([logAsText()], { type: 'text/plain' }))}>Share</button>
        {said && <span role="status">{said}</span>}
      </div>
      {open && <pre className="log">{getLog().slice(-200).map((e) => `${new Date(e.t).toLocaleTimeString()} ${e.dev} ${{ in: '<', out: '>', info: '·' }[e.dir]} ${e.text}`).join('\n') || 'Nothing yet'}</pre>}
    </section>
  );
}
