import { useEffect, useRef, type ReactNode } from 'react';
import { POWER_ZONES, zoneOf } from '../analysis/metrics';
import { dialScale, type Effort } from '../engine/effort';
import { GEARS } from '../engine/gears';
import type { Ride, RideState } from '../engine/ride';
import type { Step, Workout } from '../engine/workout';
import type { DashStyle } from '../settings';
import { zoneColor } from './charts';
import { clock, km, span } from './format';
import { Icon } from './Icon';

/** The words beside the dial: a big figure, what to do about it, and what comes next. */
export interface Mission { figure: string; unit?: string; title: string; next?: ReactNode; /** 0 to 1 through this part. */ done?: number; count?: boolean }

export function Dash({ kind, ride, s, e, ftp, mission, aimRpm, strip, extras }: { kind: DashStyle; ride: Ride; s: RideState; e: Effort; ftp: number; mission: Mission; aimRpm?: number; strip: ReactNode; extras: ReactNode }) {
  const erg = s.target !== null;
  const watts = Math.round(s.power3);
  return (
    <section className={`dash ${kind}`} data-mood={e.mood} data-flash={e.flash || undefined} aria-label="Dashboard">
      <div className="pod left">
        <div className="strip">{strip}</div>
        <div className={`mission ${mission.count ? 'count' : ''}`}>
          <b data-testid="figure">{mission.figure}{mission.unit && <small>{mission.unit}</small>}</b>
          <div><strong data-testid="say">{e.say || mission.title}</strong><span>{e.say ? mission.title : mission.next}</span>{e.say && mission.next && <span className="next">{mission.next}</span>}</div>
          {mission.done !== undefined && <i className="through"><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, mission.done))})` }} /></i>}
        </div>
      </div>

      {kind === 'corsa' ? <Dial watts={watts} e={e} ftp={ftp} /> : (
        <>
          <Lights n={e.lights} />
          <div className="slab" style={{ '--zone': zoneColor(e.zone) } as React.CSSProperties}><b data-testid="power">{watts}</b><span>{e.zoneName}</span></div>
          <Trace ride={ride} e={e} ftp={ftp} />
        </>
      )}

      <div className="pod right">
        <p className="trip"><b data-testid="time">{clock(s.elapsed)}</b><span>{km(s.distance, 2)} km</span><span>{Math.round(s.climbed)} m up</span></p>
        <div className="stats">
          <p><b>{(s.speed * 3.6).toFixed(1)}</b><span>km/h</span></p>
          <p><b data-testid="cadence">{Math.round(s.cadence)}</b><span>{aimRpm ? `of ${aimRpm} rpm` : 'rpm'}</span></p>
          <p><b data-testid="hr">{s.hr ?? '–'}</b><span>bpm</span></p>
          <p><b>{s.grade.toFixed(1)}</b><span>% slope</span></p>
        </div>
        <div className="shift">
          <button onClick={() => ride.shift(-1)} aria-label={erg ? 'Easier' : 'Easier gear'}><Icon name="less" size={30} /></button>
          <p><b data-testid="gear">{erg ? `${Math.round(s.intensity * 100)}%` : s.gear + 1}</b><span>{erg ? 'intensity' : s.limited ? 'trainer at its limit' : `gear of ${GEARS.length}`}</span></p>
          <button onClick={() => ride.shift(1)} aria-label={erg ? 'Harder' : 'Harder gear'}><Icon name="more" size={30} /></button>
          <div className="extras">{extras}</div>
        </div>
      </div>
    </section>
  );
}

/** This interval and the next few, so nothing takes you by surprise. */
export function Coming({ workout, index, watts }: { workout: Workout; index: number; watts(s: Step): number | null }) {
  const list = workout.steps.slice(index, index + 5);
  return (
    <ol className="coming" aria-label="Coming up">
      {list.map((x, i) => { const w = watts(x); return <li key={index + i} aria-current={i === 0 || undefined} style={{ '--zone': x.kind === 'free' ? 'var(--sign)' : zoneColor(zoneOf(x.to, POWER_ZONES)) } as React.CSSProperties}><b>{w === null ? 'Free' : `${w} W`}</b><span>{span(x.secs)}</span></li>; })}
    </ol>
  );
}

const LIGHTS = 15;
const lamp = (i: number, n: number) => `lamp ${i < 5 ? 'under' : i < 10 ? 'right' : 'over'} ${i < n ? 'lit' : ''}`;
function Lights({ n }: { n: number }) {
  return <div className="lights" aria-hidden="true">{Array.from({ length: LIGHTS }, (_, i) => <i key={i} className={lamp(i, n)} />)}</div>;
}

// The dial: 270 degrees, starting at the lower left.
const START = -135; const SWEEP = 270;

const spot = (deg: number, r: number): [number, number] => { const a = ((deg - 90) * Math.PI) / 180; return [130 + Math.cos(a) * r, 130 + Math.sin(a) * r]; };
const arc = (from: number, to: number, r0: number, r1: number) => {
  const big = to - from > 180 ? 1 : 0; const p = (d: number, r: number) => spot(d, r).map((x) => x.toFixed(2)).join(',');
  return `M${p(from, r1)}A${r1},${r1} 0 ${big} 1 ${p(to, r1)}L${p(to, r0)}A${r0},${r0} 0 ${big} 0 ${p(from, r0)}Z`;
};

function Dial({ watts, e, ftp }: { watts: number; e: Effort; ftp: number }) {
  const { max, step } = dialScale(ftp);
  const deg = (w: number) => START + (Math.min(max, Math.max(0, w)) / max) * SWEEP;
  const marks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const edges = POWER_ZONES.map((z, i) => [i ? POWER_ZONES[i - 1].upTo * ftp : 0, Math.min(max, z.upTo * ftp)] as const);
  return (
    <div className="dial" role="img" aria-label={`${watts} watts, ${e.zoneName}${e.goal ? `, aim for ${e.goal}` : ''}`}>
      <svg viewBox="0 0 260 260" aria-hidden="true">
        {Array.from({ length: LIGHTS }, (_, i) => { const [x, y] = spot(-70 + i * 10, 124); return <circle key={i} cx={x} cy={y} r={4.6} className={lamp(i, e.lights)} />; })}
        <circle cx={130} cy={130} r={114} className="bezel" /><circle cx={130} cy={130} r={110} className="face" />
        {edges.map(([a, b], i) => b > a && <path key={i} d={arc(deg(a) + 0.5, deg(b) - 0.5, 102, 108)} fill={zoneColor(i)} />)}
        {e.goal !== null && <path d={arc(deg(e.low), Math.max(deg(e.low) + 5, deg(e.high)), 88, 109)} className="aim" />}
        {marks.flatMap((w) => [w, w + step / 2]).filter((w) => w <= max).map((w) => { const big = w % step === 0; const [x1, y1] = spot(deg(w), 100); const [x2, y2] = spot(deg(w), big ? 91 : 95); return <line key={w} x1={x1} y1={y1} x2={x2} y2={y2} className={big ? 'tick big' : 'tick'} />; })}
        {marks.filter((_, i) => marks.length < 9 || i % 2 === 0).map((w) => { const [x, y] = spot(deg(w), 80); return <text key={w} x={x} y={y + 5}>{w}</text>; })}
        <g className="needle" style={{ transform: `rotate(${deg(watts)}deg)` }}><path d="M126.6,130L128.8,30L131.2,30L133.4,130Z" /></g>
        <circle cx={130} cy={130} r={65} className="hub" />
      </svg>
      <div className="hubtext"><b data-testid="power">{watts}</b><span>{e.goal !== null ? `of ${e.goal} W` : 'watts'}</span><em style={{ color: zoneColor(e.zone) }}>{e.zoneName}</em></div>
    </div>
  );
}

/** The last minute and a half of power against what was asked for. */
const SPAN = 90;
function Trace({ ride, e, ftp }: { ride: Ride; e: Effort; ftp: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const now = useRef(e); now.current = e;
  useEffect(() => {
    const el = ref.current!;
    const css = getComputedStyle(el);
    const paint = () => {
      const w = el.clientWidth; const h = el.clientHeight; const k = Math.min(2, devicePixelRatio || 1);
      const g = el.getContext('2d');
      if (!g || !w || !h) return;
      if (el.width !== Math.round(w * k) || el.height !== Math.round(h * k)) { el.width = Math.round(w * k); el.height = Math.round(h * k); }
      g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
      const pts = ride.trace(SPAN); const goal = now.current.goal;
      const top = Math.max(ftp * 1.3, (goal ?? 0) * 1.25, ...pts.map((p) => p.power || 0)) * 1.05;
      const x = (i: number) => w - ((pts.length - i) / SPAN) * w; const y = (v: number) => h - 2 - (v / top) * (h - 6);
      const bar = w / SPAN;
      pts.forEach((p, i) => {
        const share = (p.power || 0) / ftp; const z = Math.max(0, POWER_ZONES.findIndex((q) => share < q.upTo));
        g.fillStyle = css.getPropertyValue(`--z${z + 1}`); g.globalAlpha = 0.45 + 0.55 * (i / pts.length);
        g.fillRect(x(i), y(p.power || 0), Math.max(1, bar - 1), h);
      });
      g.globalAlpha = 1;
      // What was asked, second by second, then the band you should be in right now.
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); let pen = false;
      pts.forEach((p, i) => { if (p.target !== p.target) { pen = false; return; } if (pen) g.lineTo(x(i), y(p.target)); else g.moveTo(x(i), y(p.target)); pen = true; });
      g.stroke();
      if (goal !== null) { g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(0, y(now.current.high), w, y(now.current.low) - y(now.current.high)); if (!pen) { g.beginPath(); g.moveTo(0, y(goal)); g.lineTo(w, y(goal)); g.stroke(); } }
    };
    paint();
    const t = setInterval(paint, 500);
    return () => clearInterval(t);
  }, [ride, ftp]);
  return <div className="trace"><canvas ref={ref} role="img" aria-label="Power over the last minute and a half" /><span>{e.goal !== null ? `Aim for ${e.goal} W` : `FTP ${ftp} W`}</span></div>;
}
