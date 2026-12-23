import { KeepAwake } from '@capacitor-community/keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { devices } from '../ble/devices';
import { effort } from '../engine/effort';
import { Ride, type RideResult, type RideState } from '../engine/ride';
import { totalSecs, type Step, type Workout } from '../engine/workout';
import { currentBike } from '../game/garage';
import { CityGame } from '../game/cityGame';
import type { GamePlan, GameState } from '../game/game';
import { GameSound } from '../game/sound';
import { currentFtp, settings, type DashStyle } from '../settings';
import { useStore } from '../store';
import { Trip } from '../world/city';
import { climbAhead, type Road, type Route } from '../world/route';
import { VIEWS, type View } from '../world/world';
import { Ahead, CityHud } from './CityHud';
import { Coming, Dash, type Mission } from './Dash';
import { clock, int, km, span } from './format';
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
      s.gear, s.limited, s.target, Math.ceil(s.stepLeft), s.stepAge < 5, s.stepIndex, s.intensity, s.easing, s.workoutDone, s.toast?.at,
      ...(s.game ? [s.game.part, Math.ceil(s.game.left), Math.round(s.game.gap), Math.round(s.game.copWatts), s.game.loot, s.game.stash, s.game.lane, s.game.hard, s.game.fork && Math.round(s.game.fork.in / 10), s.game.trap && Math.round(s.game.trap.in / 10), s.game.trap?.inside] : []),
      ...(s.game?.city ? [s.game.city.street, s.game.city.turn, s.game.city.settled, s.game.city.goal, s.game.city.away, s.game.city.tram && Math.ceil(s.game.city.tram), s.game.city.options.map((o) => `${o.blocked}${o.goal}`)] : [])].join();
    if (cache.current?.key !== key) cache.current = { key, s };
    return cache.current.s;
  });
}

export function RideScreen({ route, workout, onDone, onLeave }: { route: Road; workout?: Workout; onDone(r: RideResult): void; onLeave(): void }) {
  const cfg = useStore(settings);
  const dev = useStore(devices.store);
  const [view, setView] = useState<View>((VIEWS as string[]).includes(cfg.view) ? cfg.view as View : 'chase');
  const cycle = useCallback(() => setView((v) => { const n = VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]; settings.set({ view: n }); return n; }), []);
  const cycleRef = useRef(cycle);
  const [ride, setRide] = useState<Ride | null>(null);
  useEffect(() => {
    const { gameMins, gameLevel, sound } = settings.get();
    const plan: GamePlan | undefined = (route.forks.length || route instanceof Trip) && !workout ? { mins: gameMins, level: gameLevel } : undefined;
    // A city is made up as you ride it, so every ride needs a new one.
    const r = new Ride(route instanceof Trip ? new Trip() : route, workout, () => cycleRef.current(), plan);
    const noise = plan && sound ? new GameSound() : undefined;
    if (noise) noise.engines = route instanceof Trip;
    if (noise) r.onGameEvent = (e) => noise.play(e);
    const siren = noise && setInterval(() => { const s = r.store.get(); noise.chase(s.phase === 'riding' && s.game?.part === 'chase' ? s.game.gap : null); }, 400);
    setRide(r);
    (window as unknown as Record<string, unknown>).ridelabRide = r;
    KeepAwake.keepAwake().catch(() => {});
    return () => { clearInterval(siren); noise?.close(); KeepAwake.allowSleep().catch(() => {}); if (r.store.get().phase !== 'finished') void r.finish(); };
  }, [route, workout]);
  if (!ride) return <main className="riding" />;
  return <Hud key={ride.id} ride={ride} view={view} cycle={cycle} battery={cfg.battery} dash={cfg.dash === 'tele' ? 'tele' : 'corsa'} weight={cfg.weightKg} trainerLink={dev.slots.trainer.link} note={dev.slots.trainer.note} onDone={onDone} onLeave={onLeave} />;
}

function Hud({ ride, view, cycle, battery, dash, weight, trainerLink, note, onDone, onLeave }: {
  ride: Ride; view: View; cycle(): void; battery: boolean; dash: DashStyle; weight: number; trainerLink: string; note?: string; onDone(r: RideResult): void; onLeave(): void;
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
        ArrowLeft: () => ride.steer(-1), ArrowRight: () => ride.steer(1), ArrowUp: () => ride.shift(1), ArrowDown: () => ride.shift(-1), ' ': () => ride.togglePause(), v: cycle, l: () => ride.lap(),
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
  const step = runner && !s.workoutDone ? runner.step : undefined;
  const next = runner?.next;
  const [shown, setShown] = useState<string>();
  useEffect(() => { if (!s.toast) return; setShown(s.toast.text); const t = setTimeout(() => setShown(undefined), 3500); return () => clearTimeout(t); }, [s.toast]);
  const ftp = currentFtp();
  const asWatts = (x: Step) => (x.kind === 'free' ? null : Math.round(x.to * ftp * (workout!.test === 'ramp' ? 1 : s.intensity)));
  const g = s.game;
  const chase = g?.part === 'chase';
  const e = effort({ watts: s.power3, ftp, target: s.easing ? null : s.target, age: s.stepAge, sprint: !!step && step.kind === 'free' && step.secs <= 60, chase: chase ? { gap: g.gap, pace: g.copWatts } : null });
  const hill = useMemo(() => (workout || g ? null : climbAhead(route, s.distance)), [workout, !g, route, Math.floor(s.distance / 20)]); // eslint-disable-line react-hooks/exhaustive-deps
  const mission: Mission = useMemo(() => {
    const them = g?.city ? 'The gang' : 'The cops'; const are = g?.city ? 'is' : 'are'; const come = g?.city ? 'comes' : 'come';
    if (step) {
      const w = next && asWatts(next); const now = s.target;
      const then = !next ? 'Last one' : w === null ? `Then ${next.label ?? 'ride free'}` : now === null || Math.abs(w! - now) < 5 ? `Then ${w} W for ${span(next.secs)}` : `${w! < now ? 'Down' : 'Up'} to ${w} W next, for ${span(next.secs)}`;
      return { figure: clock(s.stepLeft), count: s.stepLeft <= 5, title: s.easing ? 'Eased off. Spin faster to carry on' : `${step.label ?? 'Hold'}${now === null ? '' : ` at ${now} W`}`, next: then, done: 1 - s.stepLeft / runner!.stepSecs };
    }
    if (s.workoutDone) return { figure: 'Done', title: 'Workout complete', next: 'Keep riding, or pause to finish' };
    if (g && chase) return { figure: clock(g.left), count: g.left <= 5, title: `${them} ${are} riding at ${Math.round(g.copWatts)} W`, next: undefined };
    if (g) return g.part === 'done' ? { figure: 'Safe', title: 'You made it', next: 'Keep riding, or pause to finish' } : g.part === 'home' ? { figure: clock(g.left), title: 'Cool down', next: 'Spin easy' } : { figure: clock(g.left), count: g.left <= 5, title: g.part === 'warmup' ? 'Warm up' : 'Get your breath back', next: `Then ${them.toLowerCase()} ${come} after you` };
    if (hill) return hill.in ? { figure: km(hill.in), unit: 'km', title: 'Next climb', next: `${km(hill.left)} km at ${hill.grade.toFixed(1)}%` } : { figure: km(hill.left), unit: 'km', title: 'To the top', next: `${hill.grade.toFixed(1)}% on average`, done: hill.done };
    return { figure: (s.power3 / weight).toFixed(1), unit: 'W/kg', title: 'Enjoy the ride', next: 'No climbs for a while' };
  }, [s, hill]); // eslint-disable-line react-hooks/exhaustive-deps
  const rear = useRef<HTMLDivElement>(null);
  const look = useMemo(() => (currentBike()), []);
  const paused = s.phase === 'paused';

  return (
    <main className="riding">
      <div className={g ? `stage game ${g.city ? 'city' : ''}` : 'stage'}>
        <WorldView route={route} view={view} quality={battery ? 'battery' : 'auto'} look={look} rear={rear} state={(now) => {
          const r = ride.store.get();
          const ahead = r.phase === 'riding' ? Math.min(0.3, (now - ride.steppedAt) / 1000) : 0;
          const game = ride.game;
          return { distance: r.distance + r.speed * Math.max(0, ahead), game: game && { x: game.x, on: game.on, items: game.items, trap: game.trap, cops: game.chasing ? { gap: game.gap, cars: Math.ceil(game.now!.stars / 2) } : null, city: game instanceof CityGame ? game.view() : undefined }, speed: r.phase === 'riding' ? r.speed : 0, cadence: r.cadence, power: r.power3 };
        }} />
        {g && (g.city ? <CityHud g={g} c={g.city} ride={ride} rear={rear} /> : <GameHud g={g} rear={rear} steer={(by) => ride.steer(by)} />)}
        {workout && step && <Coming workout={workout} index={s.stepIndex} watts={asWatts} />}
        {shown && <p className="toast" role="status">{shown}</p>}
        {trainerLink !== 'connected' && <p className="alert" role="alert">{trainerLink === 'none' ? 'No trainer connected. Pair one in Devices.' : 'Trainer disconnected. Reconnecting; your ride is safe.'}</p>}
        {trainerLink === 'connected' && note && <p className="alert" role="alert">{note}</p>}
        <div className="corner">
          <button onClick={() => settings.set({ dash: dash === 'corsa' ? 'tele' : 'corsa' })} aria-label="Change dashboard"><Icon name="dash" /></button>
          {!g && <button onClick={cycle} aria-label="Change camera"><Icon name="view" /></button>}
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

      <Dash kind={dash} ride={ride} s={s} e={e} ftp={ftp} mission={mission} aimRpm={step?.cadence}
        strip={workout && runner ? <WorkoutShape workout={workout} height={44} at={s.workoutDone ? total : runner.elapsed} ftpLine /> : route instanceof Trip ? <Ahead trip={route} at={s.distance} turn={s.game?.city?.turn ?? 0} /> : <Profile route={route as Route} at={s.distance} height={44} />}
        extras={step ? <>
          <button onClick={() => ride.extend(30)}>Add 30 s</button>
          <button onClick={() => ride.skip()}><Icon name="skip" size={18} />Skip step</button>
        </> : g ? <button onClick={cycle}><Icon name="view" size={18} />Camera</button> : <button onClick={() => ride.lap()} disabled={s.phase !== 'riding'}><Icon name="lap" size={18} />Lap{s.laps ? ` ${s.laps + 1}` : ''}</button>} />
    </main>
  );
}

function GameHud({ g, rear, steer }: { g: GameState; rear: React.RefObject<HTMLDivElement | null>; steer(by: 1 | -1): void }) {
  const chase = g.part === 'chase';
  const where = (n: number) => `${Math.max(10, Math.round(n / 10) * 10)} m`;
  const side = g.fork && (g.fork.side === 1 ? 'right' : 'left');
  const ready = g.fork && g.lane === g.fork.side;
  const tip = g.trap?.inside ? 'Sprint now, as hard as you can'
    : g.fork ? (ready ? `Hard road in ${where(g.fork.in)}. You're in the lane` : `Hard road in ${where(g.fork.in)}. Move ${side} for double points`)
      : g.trap ? `Sprint zone in ${where(g.trap.in)}` : null;
  const headline = { warmup: 'Warm up', cruise: 'All clear', home: 'Heading for the hideout', done: 'You reached the hideout', chase: '' }[g.part];
  const calm = { warmup: `Cops in ${clock(g.left)}. Steer to collect coins`, cruise: g.left < 3600 ? `Recover. ${clock(g.left)} left` : '', home: 'Spin easy to cool down', done: 'Keep riding, or pause to finish', chase: '' }[g.part];
  return (
    <>
      {chase && <i className="heatglow" style={{ opacity: Math.max(0, Math.min(1, 1 - g.gap / 55)) }} />}
      <div className="loot"><b data-testid="loot">{int(g.loot)}</b><span>in hand{g.hard ? ', earning double' : ''}</span><b className="stash" data-testid="stash">{int(g.stash)}</b><span>stashed</span></div>
      <div className="gamebar">
        {chase && <div className="rear" ref={rear} aria-hidden="true" />}
        <div className={`status-line ${chase && g.gap < 25 ? 'close' : ''}`}>
          {chase ? <>
            <b data-testid="gap">{Math.max(0, Math.round(g.gap))} m</b>
            <div><strong>{g.gap < 25 ? 'They are right behind you' : g.gap < 70 ? 'Keep above their pace' : 'You are pulling away'}</strong><span>{tip ?? `Hold on for ${clock(g.left)}, or get 150 m clear`}</span></div>
          </> : <div><strong>{tip ?? headline}</strong><span>{tip ? headline : calm}</span></div>}
        </div>
      </div>
      <div className="steer">
        <button onClick={() => steer(-1)} disabled={g.lane === -1} aria-label="Move left"><Icon name="left" size={34} /></button>
        <button onClick={() => steer(1)} disabled={g.lane === 1} aria-label="Move right"><Icon name="right" size={34} /></button>
      </div>
    </>
  );
}
