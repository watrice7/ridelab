import { readXml } from '../data/xml';
import type { Step, Workout } from './workout';

/** Read a Zwift .zwo workout file. */
export function parseZwo(src: string, id: string): Workout {
  const steps: Step[] = [];
  let name = '';
  let about = '';
  let open: { at: number; msg: string }[] | null = null;
  let inWorkout = false;
  const f = (a: Record<string, string>, k: string, d: number) => { const x = parseFloat(a[k]); return Number.isFinite(x) ? Math.min(3, Math.max(0, x)) : d; };
  readXml(src, {
    open(tag, a) {
      const t = tag.toLowerCase();
      if (t === 'workout') { inWorkout = true; return; }
      if (!inWorkout) return;
      const secs = Math.round(parseFloat(a.Duration ?? '0')) || 0;
      const cadence = parseInt(a.Cadence ?? '', 10) || undefined;
      const add = (s: Step) => { if (s.secs > 0) { steps.push(s); open = s.text = []; } };
      if (t === 'steadystate' || t === 'solidstate') {
        const p = f(a, 'Power', (f(a, 'PowerLow', 0.5) + f(a, 'PowerHigh', 0.5)) / 2);
        add({ kind: 'steady', secs, from: p, to: p, cadence });
      } else if (t === 'warmup' || t === 'cooldown' || t === 'ramp') {
        const label = t === 'warmup' ? 'Warm up' : t === 'cooldown' ? 'Cool down' : undefined;
        // Zwift writes both ends in riding order, whatever the names suggest.
        add({ kind: 'ramp', secs, from: f(a, 'PowerLow', 0.5), to: f(a, 'PowerHigh', 0.7), cadence, label });
      } else if (t === 'intervalst') {
        const n = Math.min(200, parseInt(a.Repeat ?? '1', 10) || 1);
        const on = Math.round(parseFloat(a.OnDuration ?? '0')) || 0;
        const off = Math.round(parseFloat(a.OffDuration ?? '0')) || 0;
        const hi = f(a, 'OnPower', f(a, 'PowerOnHigh', 1));
        const lo = f(a, 'OffPower', f(a, 'PowerOffLow', 0.5));
        for (let i = 0; i < n; i++) {
          add({ kind: 'steady', secs: on, from: hi, to: hi, cadence, label: `${i + 1} of ${n}` });
          add({ kind: 'steady', secs: off, from: lo, to: lo, cadence: parseInt(a.CadenceResting ?? '', 10) || undefined, label: 'Easy' });
        }
      } else if (t === 'freeride' || t === 'maxeffort') {
        add({ kind: 'free', secs, from: 0, to: 0, label: t === 'maxeffort' ? 'Max effort' : 'Free ride' });
      } else if (t === 'textevent' && open && a.message) open.push({ at: parseFloat(a.timeoffset ?? '0') || 0, msg: a.message });
    },
    close(tag, text) {
      if (inWorkout) { if (tag.toLowerCase() === 'workout') inWorkout = false; return; }
      if (tag === 'name') name = text;
      if (tag === 'description') about = text;
    },
  });
  if (!steps.length) throw new Error('No workout steps found in this file');
  for (const s of steps) if (!s.text?.length) delete s.text;
  return { id, name: name || 'Imported workout', about, focus: 'Imported', steps, custom: true };
}
