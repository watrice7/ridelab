import { POWER_ZONES, zoneOf } from '../analysis/metrics';
import { totalSecs, type Workout } from '../engine/workout';
import { zoneColor } from './charts';

/** The workout drawn as blocks: width is time, height is effort, colour is zone. */
export function WorkoutShape({ workout, height = 90, at, ftpLine }: { workout: Pick<Workout, 'steps'>; height?: number; at?: number; ftpLine?: boolean }) {
  const total = totalSecs(workout) || 1;
  const top = Math.max(1.2, ...workout.steps.map((s) => Math.max(s.from, s.to))) * 1.05;
  const W = 1000;
  const y = (f: number) => height - (f / top) * height;
  let t = 0;
  return (
    <svg className="shape" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden="true">
      {workout.steps.map((s, i) => {
        const x = (t / total) * W;
        const w = Math.max(1, (s.secs / total) * W - Math.min(2.5, (s.secs / total) * W * 0.2));
        t += s.secs;
        const [a, b] = s.kind === 'free' ? [0.6, 0.6] : [s.from, s.to];
        const here = at !== undefined && at >= t - s.secs && at < t;
        return <path key={i} className={here ? 'here' : undefined} d={`M${x},${height}V${y(a)}L${x + w},${y(b)}V${height}Z`} fill={s.kind === 'free' ? 'var(--free)' : zoneColor(zoneOf((a + b) / 2, POWER_ZONES))} opacity={at === undefined || here ? 1 : t > at ? 0.72 : 0.25} />;
      })}
      {ftpLine && <line x1={0} x2={W} y1={y(1)} y2={y(1)} className="ref" vectorEffect="non-scaling-stroke" />}
      {at !== undefined && <line x1={(at / total) * W} x2={(at / total) * W} y1={0} y2={height} className="now" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
