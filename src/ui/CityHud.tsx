import { useEffect, useMemo, useRef } from 'react';
import type { Ride } from '../engine/ride';
import { CityGame, type CityState } from '../game/cityGame';
import type { GameState } from '../game/game';
import { city, NX, NZ, steps, turned, type Street, type Trip, type Turn } from '../world/city';
import { clock, int } from './format';
import { Icon } from './Icon';

/** What a street pays, the same colours on the map and the buttons. */
const PAY = { 1: '#8c97a8', 2: '#ffc02e', 3: '#ff5f8f' } as const;
const GOAL = { parcel: '#ffb52e', drop: '#35e0ff', hideout: '#5dff8f' } as const;
const away = (n: number) => (n <= 1 ? 'at the next junction' : `${n} streets away`);

/** The one thing worth saying right now. */
export function cityTip(g: GameState, c: CityState): string {
  if (c.tram !== null) return `Tram in ${Math.ceil(c.tram)} s. Sprint to the junction`;
  if (g.part === 'chase') return `${clock(g.left)} to go. ${c.goal === 'hideout' ? `Hideout ${away(c.away)}` : 'Or get 150 m clear'}`;
  if (c.goal === 'parcel') return `Parcel ${away(c.away)}`;
  if (c.goal === 'drop') return `Take the parcel to the blue light, ${away(c.away)}`;
  return '';
}

export function CityHud({ g, c, ride, rear }: { g: GameState; c: CityState; ride: Ride; rear: React.RefObject<HTMLDivElement | null> }) {
  const chase = g.part === 'chase';
  const tip = cityTip(g, c);
  const headline = { warmup: `Warm up. The gang shows up in ${clock(g.left)}`, cruise: `All clear. Recover for ${clock(g.left)}`, home: 'Spin easy to cool down', done: 'You made it. Keep riding, or pause to finish', chase: g.gap < 25 ? 'They are right behind you' : g.gap < 70 ? 'Keep above their pace' : 'You are pulling away' }[g.part];
  return (
    <>
      {chase && <i className="heatglow gang" style={{ opacity: Math.max(0, Math.min(1, 1 - g.gap / 55)) }} />}
      <div className="loot"><b data-testid="loot">{int(g.loot)}</b><span>in hand</span><b className="stash" data-testid="stash">{int(g.stash)}</b><span>stashed</span></div>
      <div className="gamebar">
        {chase && <div className="rear" ref={rear} aria-hidden="true" />}
        <div className={`status-line ${chase && g.gap < 25 ? 'close' : ''}`}>
          {chase && <b data-testid="gap">{Math.max(0, Math.round(g.gap))} m</b>}
          <div><strong>{headline}</strong><span data-testid="tip">{tip}</span></div>
        </div>
      </div>
      <div className="citymap">
        <MiniMap ride={ride} />
        <p><strong>{c.street}</strong><span style={{ color: PAY[c.worth] }}>{c.worth > 1 ? `Points ×${c.worth}` : 'Normal points'}</span></p>
      </div>
      <Ways c={c} lane={g.lane} take={(t) => ride.take(t)} />
    </>
  );
}

const ICONS = { [-1]: 'left', 0: 'ahead', 1: 'right' } as const;
const SAY = { [-1]: 'Left', 0: 'Straight on', 1: 'Right' } as const;
/** The three ways out of the next junction. Each is also a lane, so they double as steering. */
function Ways({ c, lane, take }: { c: CityState; lane: number; take(t: Turn): void }) {
  return (
    <div className="ways" role="group" aria-label={`Next junction in ${Math.round(c.in)} metres`}>
      {([-1, 0, 1] as Turn[]).map((t) => {
        const o = c.options.find((x) => x.turn === t);
        const steep = o && Math.round(o.climb);
        const about = !o ? 'No street here' : o.blocked ? 'Roadblock' : [o.kind === 'market' ? 'Market stalls' : o.kind === 'ramp' ? 'Ramp' : steep! >= 2 ? `${steep}% up` : steep! <= -2 ? `${-steep!}% down` : 'Flat', o.worth > 1 && `×${o.worth}`].filter(Boolean).join(', ');
        return (
          <button key={t} onClick={() => take(t)} aria-pressed={c.turn === t} data-lane={lane === t || undefined} className={`${o?.blocked ? 'blocked' : ''} ${o ? '' : 'none'} ${c.settled ? 'settled' : ''}`} aria-label={`${SAY[t]}: ${o ? o.name : ''} ${about}${o?.goal ? ', towards your goal' : ''}`}>
            <Icon name={ICONS[t]} size={26} />
            <span><strong>{o ? o.name : 'Edge of town'}</strong><em style={{ color: !o || o.blocked ? undefined : PAY[o.worth] }}>{about}</em></span>
            {o?.goal && c.goal && <i style={{ background: GOAL[c.goal] }} />}
          </button>
        );
      })}
    </div>
  );
}

/** Streets around the rider with the way they are heading at the top. */
function MiniMap({ ride }: { ride: Ride }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const draw = () => paintMap(el, ride);
    draw();
    const t = setInterval(draw, 66);
    return () => clearInterval(t);
  }, [ride]);
  return <canvas ref={ref} role="img" aria-label="Map of the streets around you" />;
}

const RANGE = 235;
function paintMap(el: HTMLCanvasElement, ride: Ride) {
  const game = ride.game;
  const g = el.getContext('2d');
  if (!(game instanceof CityGame) || !g) return;
  const ratio = Math.min(2, devicePixelRatio || 1); const size = el.clientWidth;
  if (!size) return;
  if (el.width !== Math.round(size * ratio)) { el.width = el.height = Math.round(size * ratio); }
  const trip = game.trip;
  const s = ride.store.get();
  const d = s.distance + (s.phase === 'riding' ? s.speed * Math.min(0.3, (performance.now() - ride.steppedAt) / 1000) : 0);
  const me = trip.at(d);
  const k = size / (RANGE * 1.6); const cx = size / 2; const cy = size * 0.64;
  const f = [Math.sin(me.heading), Math.cos(me.heading)]; const r = [-f[1], f[0]];
  const to = (x: number, z: number): [number, number] => { const a = x - me.x; const b = z - me.z; return [cx + (a * r[0] + b * r[1]) * k, cy - (a * f[0] + b * f[1]) * k]; };
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, size, size);
  g.save();
  g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, 7); g.clip();
  g.fillStyle = 'rgba(24,26,38,.88)'; g.fillRect(0, 0, size, size);
  g.lineCap = 'round';
  const end = city.end(trip.street);
  const line = (a: [number, number], b: [number, number], w: number, colour: string) => { g.lineWidth = w; g.strokeStyle = colour; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); };
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) for (const dir of [0, 3] as const) {
    const st: Street = { i, j, dir };
    if (!city.exists(st)) continue;
    const e = city.end(st);
    const a = to(city.xs[i], city.zs[j]); const b = to(city.xs[e.i], city.zs[e.j]);
    if (Math.max(a[0], b[0]) < 0 || Math.min(a[0], b[0]) > size || Math.max(a[1], b[1]) < 0 || Math.min(a[1], b[1]) > size) continue;
    // Coloured for the direction you would ride it from here.
    const out = steps(end, st) <= steps(end, e) ? st : { ...e, dir: turned(turned(dir, 1), 1) };
    const pay = city.worth(out);
    g.globalAlpha = game.seen.has(city.key(st)) ? 1 : 0.62;
    line(a, b, pay > 1 ? 4 : 3, PAY[pay]);
  }
  g.globalAlpha = 1;
  // The way you have chosen.
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath();
  const ahead = trip.toJunction(d) + trip.street.turnM + 45;
  for (let m = 0; m <= ahead; m += 5) { const p = trip.at(d + m); g.lineTo(...to(p.x, p.z)); }
  g.stroke();
  for (const b of game.blocks) { const p = city.at(b, 34); const [x, y] = to(p.x, p.z); g.fillStyle = '#ff3b30'; g.fillRect(x - 6, y - 6, 12, 12); line([x - 3, y - 3], [x + 3, y + 3], 2, '#fff'); line([x + 3, y - 3], [x - 3, y + 3], 2, '#fff'); }
  const dot = (x: number, y: number, rad: number, colour: string) => { g.fillStyle = colour; g.strokeStyle = '#12141c'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); g.stroke(); };
  if (game.goal) {
    // Kept on the rim when it is further than the map shows.
    let [x, y] = to(city.xs[game.goal.i], city.zs[game.goal.j]);
    const off = Math.hypot(x - size / 2, y - size / 2); const rim = size / 2 - 9;
    if (off > rim) { x = size / 2 + ((x - size / 2) / off) * rim; y = size / 2 + ((y - size / 2) / off) * rim; }
    dot(x, y, 7, GOAL[game.goal.kind]);
  }
  if (game.chasing) { const p = trip.at(d - Math.max(4, game.gap)); const [x, y] = to(p.x, p.z); dot(x, y, 6, Math.floor(performance.now() / 333) % 2 ? '#ff3b30' : '#3b82ff'); }
  g.fillStyle = '#fff'; g.strokeStyle = '#12141c'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy - 9); g.lineTo(cx + 7, cy + 7); g.lineTo(cx, cy + 3); g.lineTo(cx - 7, cy + 7); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

/** Hills just behind and just ahead, following the turn you have chosen. */
export function Ahead({ trip, at, turn, height = 44 }: { trip: Trip; at: number; turn: number; height?: number }) {
  const BACK = 80; const SPAN = 480;
  const from = Math.round(at / 10) * 10 - BACK;
  const { line, area } = useMemo(() => {
    const h = Array.from({ length: 97 }, (_, i) => trip.height(Math.max(0, from + i * 5)));
    const low = Math.min(...h); const range = Math.max(14, Math.max(...h) - low);
    const l = h.map((y, i) => `${i ? 'L' : 'M'}${((i * 5) / SPAN) * 1000},${(height - 5 - ((y - low) / range) * (height - 12)).toFixed(1)}`).join('');
    return { line: l, area: `${l}V${height}H0Z` };
  }, [trip, from, height, turn]);
  const x = (BACK / SPAN) * 1000;
  return (
    <svg className="profile" viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" style={{ height }} role="img" aria-label="The hills just ahead">
      <path d={area} className="hill" /><path d={line} className="ridge" vectorEffect="non-scaling-stroke" /><line x1={x} x2={x} y1={0} y2={height} className="now" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
