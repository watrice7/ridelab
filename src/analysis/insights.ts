import { DURATIONS } from './metrics';
import type { LoadDay } from './model';
import type { Activity } from './types';

export interface Insight { text: string; because: string }
const r = Math.round;
const label = (s: number) => (s < 60 ? `${s} second` : `${s / 60} minute`);

export function rideInsights(a: Activity, earlier: Activity[]): Insight[] {
  const s = a.summary;
  const out: Insight[] = [];
  const recent = earlier.filter((x) => x.start < a.start && x.start > a.start - 90 * 86_400_000 && x.summary.curve);
  if (s.curve && recent.length >= 3) {
    const wins = [5, 60, 300, 1200, 3600].map((d) => {
      const i = DURATIONS.indexOf(d);
      return { d, now: s.curve![i] ?? 0, was: Math.max(...recent.map((x) => x.summary.curve![i] ?? 0)) };
    }).filter((x) => x.now > 0 && x.was > 0 && x.now > x.was * 1.01);
    if (wins.length) {
      const w = wins.reduce((p, q) => (q.now / q.was > p.now / p.was ? q : p));
      out.push({ text: `Best ${label(w.d)} power in 90 days`, because: `${r(w.now)} W, up from ${r(w.was)} W, across ${recent.length} earlier rides with power.` });
    }
  }
  if (s.drift !== undefined && s.intensity !== undefined && s.intensity < 0.85) {
    if (s.drift < 5) out.push({ text: 'Heart rate stayed in step with power', because: `Power per heartbeat fell ${s.drift.toFixed(1)}% from first half to second. Under 5% usually means this pace is well within your endurance.` });
    else if (s.drift > 8) out.push({ text: 'Heart rate climbed against the same power', because: `Power per heartbeat fell ${s.drift.toFixed(1)}%. Heat, low fluids, fatigue or a pace above your endurance can all do this. Indoors, try a stronger fan first.` });
  }
  if (s.intensity !== undefined && s.intensity > 1.05 && a.secs > 3000) {
    out.push({ text: 'Your FTP setting looks too low', because: `You averaged ${r(s.intensity * 100)}% of FTP for ${r(a.secs / 60)} minutes, which should not be possible. Load for this ride is overstated.` });
  }
  if (s.powerZones && s.intensity !== undefined && s.intensity < 0.8) {
    const total = s.powerZones.reduce((x, y) => x + y, 0);
    const easy = (s.powerZones[0] + s.powerZones[1]) / total;
    if (easy > 0.85 && a.secs >= 3600) out.push({ text: 'A properly easy endurance ride', because: `${r(easy * 100)}% of the time was in recovery and endurance zones.` });
  }
  return out;
}

export function trendInsights(load: LoadDay[]): Insight[] {
  const out: Insight[] = [];
  const now = load.at(-1);
  const week = load.at(-8);
  const month = load.at(-29);
  if (!now || !week || load.length < 42) return out;
  const ramp = now.fitness - week.fitness;
  if (ramp > 7) out.push({ text: 'Load is rising fast', because: `Fitness went up ${ramp.toFixed(1)} points in 7 days. Holding more than about 7 a week is hard to recover from.` });
  if (now.form < -30) out.push({ text: 'You are carrying a lot of fatigue', because: `Form is ${r(now.form)}. Below about -30 for long is where people tend to get run down.` });
  else if (now.form > 5 && now.fitness > 25 && now.form < 25) out.push({ text: 'Fresh enough for a hard test or event', because: `Form is +${r(now.form)} with fitness at ${r(now.fitness)}.` });
  if (month && Math.abs(now.fitness - month.fitness) >= 3) {
    const d = now.fitness - month.fitness;
    out.push({ text: d > 0 ? 'Fitness is building' : 'Fitness is easing off', because: `${r(month.fitness)} four weeks ago, ${r(now.fitness)} now.` });
  }
  return out;
}
