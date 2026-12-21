import { KeepAwake } from '@capacitor-community/keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { devices } from '../ble/devices';
import { GEARS } from '../engine/gears';
import { Ride, type RideResult, type RideState } from '../engine/ride';
import { totalSecs, type Workout } from '../engine/workout';
import { currentFtp, settings } from '../settings';
import { useStore } from '../store';
import type { Route } from '../world/route';
import { VIEWS, type View } from '../world/world';
import { clock, km } from './format';
import { Icon } from './Icon';
import { Profile } from './RideHome';
import { WorkoutShape } from './WorkoutShape';
import { WorldView } from './WorldView';

/** Redraw the numbers only when something visible has changed, not on every physics step. */
function useDisplay(ride: Ride): RideState {
  const cache = useRef<{ key: string; s: RideState } | null>(null);
  return useSyncExternalStore(ride.store.subscribe, () => {
    const s = ride.store.get();
    const key = [s.phase, s.auto, s.elapsed | 0, (s.distance / 10) | 0, s.speed.toFixed(1), s.grade.toFixed(1), Math.round(s.power3), Math.round(s.cadence), s.hr,
      s.gear, s.limited, s.target, Math.ceil(s.stepLeft), s.stepIndex, s.intensity, s.easing, s.workoutDone, s.toast?.at].join();
    if (cache.current?.key !== key) cache.current = { key, s };
    return cache.current.s;
  });
}

export function RideScreen({ route, workout, onDone, onLeave }: { route: Route; workout?: Workout; onDone(r: RideResult): void; onLeave(): void }) {
  const cfg = useStore(settings);
  const dev = useStore(devices.store);
  const [view, setView] = useState<View>((VIEWS as string[]).includes(cfg.view) ? cfg.view as View : 'chase');
  const cycle = useCallback(() => setView((v) => { const n = VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]; settings.set({ view: n }); return n; }), []);
  const cycleRef = useRef(cycle);
  const [ride, setRide] = useState<Ride | null>(null);
  useEffect(() => {
    const r = new Ride(route, workout, () => cycleRef.current());
    setRide(r);
    (window as unknown as Record<string, unknown>).ridelabRide = r;
    KeepAwake.keepAwake().catch(() => {});
    return () => { KeepAwake.allowSleep().catch(() => {}); if (r.store.get().phase !== 'finished') void r.finish(); };
  }, [route, workout]);
  if (!ride) return <main className="riding" />;
  return <Hud key={ride.id} ride={ride} view={view} cycle={cycle} battery={cfg.battery} weight={cfg.weightKg} trainerLink={dev.slots.trainer.link} note={dev.slots.trainer.note} onDone={onDone} onLeave={onLeave} />;
}

function Hud({ ride, view, cycle, battery, weight, trainerLink, note, onDone, onLeave }: {
  ride: Ride; view: View; cycle(): void; battery: boolean; weight: number; trainerLink: string; note?: string; onDone(r: RideResult): void; onLeave(): void;
}) {
  const s = useDisplay(ride);
  const { route, workout, runner } = ride;
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState('');
  const total = useMemo(() => (workout ? totalSecs(workout) : 0), [workout]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat && e.key === ' ') return;
      const map: Record<string, () => void> = {
        ArrowUp: () => ride.shift(1), ArrowDown: () => ride.shift(-1), ' ': () => ride.togglePause(), v: cycle, l: () => ride.lap(),
        '+': () => ride.adjust(0.05), '=': () => ride.adjust(0.05), '-': () => ride.adjust(-0.05),
      };
      // Space always pauses, even just after a button was tapped. Enter still presses the focused button.
      if (map[e.key]) { e.preventDefault(); map[e.key](); }
    };
    const release = (e: KeyboardEvent) => { if (e.key === ' ') e.preventDefault(); };
    addEventListener('keydown', key);
    addEventListener('keyup', release);
    return () => { removeEventListener('keydown', key); removeEventListener('keyup', release); };
  }, [ride, cycle]);

  const finish = async () => {
    setBusy(true); setError('');
    try { const r = await ride.finish(); if (r) onDone(r); else onLeave(); } catch (e) { setError(`The ride could not be finished: ${(e as Error).message}. It is still stored and can be recovered from the start screen.`); setBusy(false); }
  };
  const erg = s.target !== null;
  const step = runner && !s.workoutDone ? runner.step : undefined;
  const next = runner?.next;
  const [shown, setShown] = useState<string>();
  useEffect(() => { if (!s.toast) return; setShown(s.toast.text); const t = setTimeout(() => setShown(undefined), 3500); return () => clearTimeout(t); }, [s.toast]);
  const watts = Math.round(s.power3);
  const off = erg && s.target ? watts / s.target : 1;
  const paused = s.phase === 'paused';

  return (
    <main className="riding">
      <div className="stage">
        <WorldView route={route} view={view} quality={battery ? 'battery' : 'auto'} state={(now) => {
          const r = ride.store.get();
          const ahead = r.phase === 'riding' ? Math.min(0.3, (now - ride.steppedAt) / 1000) : 0;
          return { distance: r.distance + r.speed * Math.max(0, ahead), speed: r.phase === 'riding' ? r.speed : 0, cadence: r.cadence, power: r.power3 };
        }} />
        {(step || s.workoutDone) && (
          <div className="now-step">
            {step ? <>
              <b>{clock(s.stepLeft)}</b>
              <div><strong>{step.label ?? 'Hold'}{s.target !== null && ` at ${s.target} W`}</strong>
                <span>{s.easing ? 'Eased off. Bring your cadence up to continue.' : step.cadence ? `Aim for ${step.cadence} rpm` : next ? `Next: ${next.label ?? 'step'}${next.kind === 'free' ? '' : ` at ${Math.round(next.from * currentFtp() * (workout!.test === 'ramp' ? 1 : s.intensity))} W`}` : 'Last step'}</span></div>
            </> : <div><strong>Workout complete</strong><span>Keep riding, or pause to finish.</span></div>}
          </div>
        )}
        {shown && <p className="toast" role="status">{shown}</p>}
        {trainerLink !== 'connected' && <p className="alert" role="alert">{trainerLink === 'none' ? 'No trainer connected. Pair one in Devices.' : 'Trainer disconnected. Reconnecting; your ride is safe.'}</p>}
        {trainerLink === 'connected' && note && <p className="alert" role="alert">{note}</p>}
        <div className="corner">
          <button onClick={cycle} aria-label="Change camera"><Icon name="view" /></button>
          <button onClick={() => ride.togglePause()} aria-label={s.phase === 'riding' ? 'Pause' : 'Ride'}><Icon name={s.phase === 'riding' ? 'pause' : 'play'} /></button>
        </div>
        {(s.phase === 'ready' || paused) && !busy && (
          <div className="veil">
            <h1>{paused ? 'Paused' : 'Start pedalling'}</h1>
            {paused ? <p>{s.auto ? 'Start pedalling to carry on.' : `${clock(s.elapsed)} ridden, ${km(s.distance)} km.`}</p> : <p>The clock starts when you do.</p>}
            <div className="row">
              {paused && <button className="primary" onClick={() => ride.resume()}>Keep riding</button>}
              {paused && <button onClick={finish}>Finish and save</button>}
              {paused ? (sure ? <button className="danger" onClick={async () => { await ride.abandon(); onLeave(); }}>Yes, throw it away</button> : <button onClick={() => setSure(true)}>Discard ride</button>)
                : <button onClick={async () => { await ride.abandon(); onLeave(); }}>Back</button>}
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        )}
        {busy && <div className="veil"><h1>Saving your ride</h1></div>}
      </div>

      <section className="dash">
        <div className="strip">{workout && runner ? <WorkoutShape workout={workout} height={44} at={s.workoutDone ? total : runner.elapsed} ftpLine /> : <Profile route={route} at={s.distance} height={44} />}</div>
        <div className="gauges">
          <div className={`g main ${off < 0.93 ? 'under' : off > 1.07 ? 'over' : ''}`}><b data-testid="power">{watts}</b><span>watts{s.target !== null ? `, target ${s.target}` : `, ${(s.power3 / weight).toFixed(1)} W/kg`}</span></div>
          <div className="g"><b data-testid="cadence">{Math.round(s.cadence)}</b><span>rpm</span></div>
          <div className="g"><b data-testid="hr">{s.hr ?? '–'}</b><span>bpm</span></div>
          <div className="g"><b>{(s.speed * 3.6).toFixed(1)}</b><span>km/h, {s.grade.toFixed(1)}%<i> slope</i></span></div>
          <div className="g"><b data-testid="time">{clock(s.elapsed)}</b><span>{km(s.distance, 2)} km<i>, {Math.round(s.climbed)} m up</i></span></div>
          <div className="shift">
            <button onClick={() => ride.shift(-1)} aria-label={erg ? 'Easier' : 'Easier gear'}><Icon name="less" size={30} /></button>
            <div className="g"><b data-testid="gear">{erg ? `${Math.round(s.intensity * 100)}%` : s.gear + 1}</b><span>{erg ? 'intensity' : s.limited ? 'trainer at its limit' : `gear of ${GEARS.length}`}</span></div>
            <button onClick={() => ride.shift(1)} aria-label={erg ? 'Harder' : 'Harder gear'}><Icon name="more" size={30} /></button>
          </div>
        </div>
        <div className="extras">
          {step ? <>
            <button onClick={() => ride.extend(30)}>Add 30 s</button>
            <button onClick={() => ride.skip()}><Icon name="skip" size={18} />Skip step</button>
          </> : <button onClick={() => ride.lap()} disabled={s.phase !== 'riding'}><Icon name="lap" size={18} />Lap{s.laps ? ` ${s.laps + 1}` : ''}</button>}
        </div>
      </section>
    </main>
  );
}
