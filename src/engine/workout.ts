export type StepKind = 'steady' | 'ramp' | 'free';
export interface Step {
  kind: StepKind;
  secs: number;
  from: number; // fraction of FTP
  to: number;
  cadence?: number;
  label?: string;
  text?: { at: number; msg: string }[];
}
export type TestKind = 'ramp' | 'twenty';
export interface Workout {
  id: string; name: string; about: string; focus: string; steps: Step[]; test?: TestKind; custom?: boolean;
}

export const totalSecs = (w: Pick<Workout, 'steps'>) => w.steps.reduce((s, x) => s + x.secs, 0);

export function stepFraction(s: Step, t: number): number | null {
  if (s.kind === 'free') return null;
  const k = s.kind === 'ramp' && s.secs > 0 ? Math.min(1, Math.max(0, t / s.secs)) : 0;
  return s.from + (s.to - s.from) * k;
}

/** Planned intensity and stress, treating free sections as easy endurance. */
export function plannedLoad(w: Pick<Workout, 'steps'>): { tss: number; intensity: number } {
  let sum = 0;
  let n = 0;
  const window: number[] = [];
  let roll = 0;
  for (const s of w.steps) {
    for (let t = 0; t < s.secs; t++) {
      const f = stepFraction(s, t) ?? 0.65;
      window.push(f); roll += f;
      if (window.length > 30) roll -= window.shift()!;
      sum += (roll / window.length) ** 4; n++;
    }
  }
  const intensity = n ? (sum / n) ** 0.25 : 0;
  return { intensity, tss: (n / 3600) * intensity * intensity * 100 };
}

const MIN_RPM = 45;

/** Walks through a workout and produces the ERG target. */
export class WorkoutRunner {
  index = 0;
  t = 0;
  intensity = 1;
  done = false;
  failed = false;
  easing = false;
  private extra = 0;
  private lowFor = 0;
  private ease = 1;

  constructor(readonly workout: Workout, private ftp: number) {}

  get step(): Step { return this.workout.steps[Math.min(this.index, this.workout.steps.length - 1)]; }
  get next(): Step | undefined { return this.workout.steps[this.index + 1]; }
  get stepSecs() { return this.step.secs + this.extra; }
  get stepLeft() { return this.done ? 0 : Math.max(0, this.stepSecs - this.t); }
  get elapsed() {
    return this.workout.steps.slice(0, this.index).reduce((s, x) => s + x.secs, 0) + Math.min(this.t, this.step.secs);
  }
  /** What the plan asks for, before any easing. Null in free sections and once finished. */
  get plannedWatts(): number | null {
    if (this.done) return null;
    const f = stepFraction(this.step, this.t * (this.step.secs / this.stepSecs));
    return f === null ? null : Math.round(f * this.ftp * (this.workout.test === 'ramp' ? 1 : this.intensity));
  }
  /** What to ask the trainer for right now. */
  get targetWatts(): number | null {
    const p = this.plannedWatts;
    return p === null ? null : Math.round(p * this.ease);
  }

  adjust(delta: number) { this.intensity = Math.min(1.5, Math.max(0.5, Math.round((this.intensity + delta) * 100) / 100)); }
  skip() { if (this.done) return; this.index++; this.t = 0; this.extra = 0; if (this.index >= this.workout.steps.length) this.finish(); }
  extend(secs: number) { if (!this.done) this.extra += secs; }
  private finish() { this.done = true; this.index = this.workout.steps.length - 1; this.t = this.step.secs; }

  tick(dt: number, cadence: number | null) {
    if (this.done) return;
    this.guard(dt, cadence);
    if (this.done) return;
    this.t += dt;
    while (!this.done && this.t >= this.stepSecs) {
      const over = this.t - this.stepSecs;
      this.index++; this.extra = 0; this.t = over;
      if (this.index >= this.workout.steps.length) this.finish();
    }
  }

  /** At very low cadence ERG makes the pedals heavier and heavier. Ease off, then build back. */
  private guard(dt: number, cadence: number | null) {
    const erg = this.step.kind !== 'free';
    const low = erg && cadence !== null && cadence < MIN_RPM;
    this.lowFor = low ? this.lowFor + dt : 0;
    if (this.workout.test === 'ramp' && this.index > 0 && this.lowFor > 8) { this.failed = true; this.finish(); return; }
    if (this.lowFor > 3) this.easing = true;
    else if (cadence !== null && cadence > 60) this.easing = false;
    const goal = this.easing ? 0.5 : 1;
    const rate = this.easing ? 0.6 : 0.12;
    this.ease += Math.sign(goal - this.ease) * Math.min(Math.abs(goal - this.ease), rate * dt);
  }
}
