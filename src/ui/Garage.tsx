import { totalMass } from '../engine/physics';
import { BIKES, buy, choose, gains, garage, type Bike } from '../game/garage';
import { currentFtp, settings } from '../settings';
import { useStore } from '../store';
import { int } from './format';

const Picture = ({ b }: { b: Bike }) => (
  <svg className="bike" viewBox="0 0 220 130" role="img" aria-label={`${b.name} bike`} fill="none" strokeLinecap="round" strokeLinejoin="round">
    {[52, 168].map((x) => <g key={x}><circle cx={x} cy={84} r={36} stroke="var(--ink)" strokeWidth={5} />{b.deep && <circle cx={x} cy={84} r={27.5} stroke={b.trim} strokeWidth={9} />}
      {!b.deep && [0, 45, 90, 135].map((a) => <line key={a} x1={x - 34} x2={x + 34} y1={84} y2={84} stroke="var(--base)" strokeWidth={1.2} transform={`rotate(${a} ${x} 84)`} />)}</g>)}
    <path d="M52 84 84 40 144 38 100 86 84 40M52 84H100M144 38l5 12" stroke="var(--base)" strokeWidth={10} />
    <path d="M52 84 84 40 144 38 100 86 84 40M52 84H100M144 38l5 12" stroke={b.frame} strokeWidth={7} />
    <path d="M149 50 168 84M84 40l-4-13M66 25h28M144 38l-2-13h16q12 0 9 13" stroke="var(--ink)" strokeWidth={5} /><circle cx={100} cy={86} r={10} stroke="var(--soft)" strokeWidth={4} />
  </svg>
);

export function Garage({ onBack }: { onBack(): void }) {
  const g = useStore(garage);
  const cfg = useStore(settings);
  const kg = totalMass(cfg);
  return (
    <main className="page">
      <button className="link" onClick={onBack}>Back to ride</button>
      <div className="titlebar"><h1>Garage</h1><p className="purse"><b data-testid="points">{int(g.points)}</b> points to spend</p></div>
      <p>Earn points in Getaway. Bikes make you faster there, so the cops find you harder to catch. Your trainer feels the same, and your other rides don't change.</p>
      <ul className="bikes">{BIKES.map((b) => {
        const mine = g.owned.includes(b.id);
        const s = gains(b, currentFtp(), kg);
        return (
          <li key={b.id} className={g.bike === b.id ? 'riding-it' : ''}>
            <Picture b={b} />
            <h2>{b.name}</h2><p>{b.about}</p>
            <p className="quiet">{b.price ? `${s.climb.toFixed(1)}% faster uphill, ${s.flat.toFixed(1)}% on the flat` : 'The bike you start with'}</p>
            {g.bike === b.id ? <p className="using">You're riding this one</p>
              : mine ? <button onClick={() => choose(b.id)}>Ride the {b.name}</button>
                : g.points >= b.price ? <button className="primary" onClick={() => buy(b.id)}>Buy for {int(b.price)}</button>
                  : <div className="saving"><progress max={b.price} value={g.points} aria-label={`Points towards the ${b.name}`} /><span>{int(b.price - g.points)} points to go</span></div>}
          </li>
        );
      })}</ul>
      {g.best > 0 && <p className="quiet">Best getaway so far: {int(g.best)} points. {int(g.earned)} earned in all.</p>}
    </main>
  );
}
