import { useMemo } from 'react';
import { devices, type Slot } from '../ble/devices';
import { plannedLoad, totalSecs, type Workout } from '../engine/workout';
import { BIKES, garage } from '../game/garage';
import { LEVELS, type Level } from '../game/game';
import { myName } from '../profiles';
import { settings } from '../settings';
import { useStore } from '../store';
import { Trip, type Turn } from '../world/city';
import { getRoute, ROUTES, type Road, type Route } from '../world/route';
import type { View } from '../world/world';
import { feet, hours, int, miles } from './format';
import { Face } from './Profiles';
import { WorkoutShape } from './WorkoutShape';
import { WorldView } from './WorldView';

export function Profile({ route, at, height = 56 }: { route: Route; at?: number; height?: number }) {
  const { line, area, top } = useMemo(() => {
    const N = 160;
    const h = Array.from({ length: N + 1 }, (_, i) => route.height((i / N) * route.length - (i === N ? 0.01 : 0)));
    const max = Math.max(40, ...h);
    const l = h.map((y, i) => `${i ? 'L' : 'M'}${(i / N) * 1000},${(height - 3 - (y / max) * (height - 8)).toFixed(1)}`).join('');
    return { line: l, area: `${l}V${height}H0Z`, top: max };
  }, [route, height]);
  const x = at === undefined ? 0 : ((at % route.length) / route.length) * 1000;
  return (
    <svg className="profile" viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" style={{ height }} role="img" aria-label={`Elevation profile, highest point ${feet(top)} feet`}>
      <path d={area} className="hill" /><path d={line} className="ridge" vectorEffect="non-scaling-stroke" />
      {at !== undefined && <line x1={x} x2={x} y1={0} y2={height} className="now" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

const NAMES: Record<Slot, string> = { trainer: 'Trainer', clickRight: 'Click', hr: 'Heart rate', clickLeft: 'Left Click' };

export function RideHome({ workout, onClearWorkout, onStart, go }: { workout?: Workout; onClearWorkout(): void; onStart(r: Road): void; go(tab: string, kind?: string): void }) {
  const cfg = useStore(settings);
  const dev = useStore(devices.store);
  const inCity = cfg.mode === 'city' && !workout;
  const game = cfg.mode !== 'free' && !workout;
  const route = useMemo(() => getRoute(cfg.lastRoute, cfg.mode === 'game' && !workout), [cfg.lastRoute, cfg.mode, workout]);
  // The picture on this screen: someone riding round the city, turning as they please.
  const tour = useMemo(() => (inCity ? new Trip({ i: 4, j: 4, dir: 3 }) : null), [inCity]);
  const purse = useStore(garage);
  const look = useMemo(() => BIKES.find((b) => b.id === purse.bike), [purse.bike]);
  const climbing = useMemo(() => route.climbing, [route]);
  const started = useMemo(() => performance.now(), [route, tour]);
  const ready = dev.slots.trainer.link === 'connected';
  const plan = workout && plannedLoad(workout);
  return (
    <main className="home">
      <div className="stage">
        <WorldView route={tour ?? route} view={'chase' as View} quality={tour ? 'preview' : 'battery'} look={look} state={(now) => {
          const m = Math.max(0, ((now - started) / 1000) * 5);
          if (tour) for (let e = tour.advance(m); e; e = tour.advance(m)) if (e === 'street') tour.choose((Math.floor(Math.random() * 3) - 1) as Turn);
          return { distance: tour ? m : route.length * 0.24 + m, speed: 5, cadence: 62, power: 120 };
        }} />
        <button className="who" onClick={() => go('profiles')} aria-label={`Profile: ${myName()}. Switch or add`}><Face name={myName()} />{myName()}</button>
        {!inCity && <div className="routepick" role="radiogroup" aria-label="Route">
          {ROUTES.map((r) => <button key={r.id} role="radio" aria-checked={r.id === route.def.id} onClick={() => settings.set({ lastRoute: r.id })}>{r.name}</button>)}
        </div>}
      </div>
      <section className="launch">
        <div className="routeinfo">
          {inCity ? <>
            <h1>Saltlamp City</h1>
            <p>You choose the way at every junction. Main streets are flat and safe. Hills, ramps and the night market are harder work and pay two or three times the points.</p>
          </> : <>
            <h1>{route.def.name}</h1>
            <p>{route.def.about}. {miles(route.length)} miles a lap with {feet(climbing, 10)} ft of climbing.</p>
            <Profile route={route} height={60} />
          </>}
        </div>
        <div className="plan">
          {workout ? (
            <>
              <h2>{workout.name}</h2>
              <p>{hours(totalSecs(workout))}{!workout.test && plan && `, load ${int(plan.tss)}`}. {workout.test ? workout.about : 'The trainer sets the resistance for you.'}</p>
              <WorkoutShape workout={workout} height={48} />
              <div className="row tight"><button className="link" onClick={() => go('workouts', workout.custom ? undefined : workout.focus)}>Change workout</button><button className="link" onClick={onClearWorkout}>Ride without a workout</button></div>
            </>
          ) : (
            <>
              <div className="modes" role="radiogroup" aria-label="Kind of ride">{([['free', 'Free ride'], ['game', 'Getaway'], ['city', 'City Escape']] as const).map(([id, name]) => <button key={id} role="radio" aria-checked={cfg.mode === id} onClick={() => settings.set({ mode: id })}>{name}</button>)}</div>
              {game ? (
                <>
                  <p className="gameinfo">{inCity ? 'Deliver parcels, beat the tram, and shake off a gang on motorbikes by outriding them or slipping into a hideout.' : 'The cops are behind you. Outride them, grab coins and take the hard roads for double points.'}</p>
                  <div className="row tight">
                    <select id="game-mins" aria-label="How long" value={cfg.gameMins} onChange={(e) => settings.set({ gameMins: +e.target.value })}>{[15, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select>
                    <select id="game-level" aria-label="How hard" value={cfg.gameLevel} onChange={(e) => settings.set({ gameLevel: e.target.value as Level })}>{(Object.keys(LEVELS) as Level[]).map((l) => <option key={l} value={l}>{LEVELS[l].name}</option>)}</select>
                  </div>
                  <button className="link" onClick={() => go('garage')}>Garage, {int(purse.points)} points</button>
                </>
              ) : (
                <>
                  <p>Just enjoy the road, or ride a workout on it:</p>
                  <div className="kinds">{['Recovery', 'Endurance', 'Sweet spot', 'Threshold', 'VO2 max', 'Sprint'].map((k) => <button key={k} className={`chip ${k.replace(/\W/g, '')}`} onClick={() => go('workouts', k)}>{k}</button>)}<button className="chip" onClick={() => go('workouts')}>All workouts</button></div>
                </>
              )}
            </>
          )}
        </div>
        <div className="go">
          <button className="primary big" onClick={() => onStart(tour ?? route)}>{ready ? (inCity ? 'Start the escape' : game ? 'Start the getaway' : 'Start riding') : 'Start without a trainer'}</button>
          <button className="status" onClick={() => go('devices')}>
            {(['trainer', 'clickRight', 'hr'] as Slot[]).map((s) => { const l = dev.slots[s].link; return <span key={s}><i className={l} />{NAMES[s]} {l === 'connected' ? 'connected' : l === 'none' ? 'not set up' : l === 'failed' ? 'not found' : 'connecting'}</span>; })}
          </button>
        </div>
      </section>
    </main>
  );
}
