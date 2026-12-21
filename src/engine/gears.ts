import { CW, G, roadForce, WHEEL_M } from './physics';

export const GEARS = [
  0.75, 0.87, 0.99, 1.11, 1.23, 1.38, 1.53, 1.68, 1.86, 2.04, 2.22, 2.4,
  2.61, 2.82, 3.03, 3.24, 3.49, 3.74, 3.99, 4.24, 4.54, 4.84, 5.14, 5.49,
];
export const START_GEAR = 11; // index: gear 12, ratio 2.40

export const TRAINER_CRR = 0.004;
/** Mass the trainer assumes for gravity. FTMS cannot send the rider's weight. */
const TRAINER_KG = 85;
export const GRADE_LIMITS = { min: -10, max: 16 };

/** Real chain ratio, learned from the trainer's own speed and cadence. */
export class RatioEstimator {
  private samples: number[] = [];
  constructor(public fallback = 34 / 14) {}
  add(speedKmh: number, cadence: number) {
    if (cadence < 50 || speedKmh < 5) return;
    const r = speedKmh / 3.6 / ((cadence / 60) * WHEEL_M);
    if (r < 0.7 || r > 6.5) return;
    this.samples.push(r);
    if (this.samples.length > 40) this.samples.shift();
  }
  get value() {
    if (this.samples.length < 8) return this.fallback;
    const s = [...this.samples].sort((a, b) => a - b);
    return s[s.length >> 1];
  }
}

export interface GearInput {
  grade: number;        // road grade in %
  hillFeel: number;     // 0..1, how much of the hill to feel
  ratio: number;        // chosen virtual gear
  realRatio: number;    // actual chainring / cog
  cadence: number;      // rpm
  roadSpeed: number;    // m/s, used when not pedalling
  kg: number;
}

/**
 * The grade to send so that turning the pedals feels like the virtual gear.
 *
 * Pedal force for a wheel force F in gear R is proportional to F·R. The trainer only knows its real
 * gear, so it must make F·(R / realR) at the flywheel. That force is then solved for the grade.
 */
export function trainerGrade(i: GearInput): { grade: number; limited: boolean } {
  const turning = i.cadence > 20;
  const virtualSpeed = turning ? (i.cadence / 60) * i.ratio * WHEEL_M : i.roadSpeed;
  const realSpeed = turning ? (i.cadence / 60) * i.realRatio * WHEEL_M : 0;
  const wanted = Math.max(0, roadForce(virtualSpeed, i.grade * i.hillFeel, i.kg)) * (i.ratio / i.realRatio);
  const grade = 100 * ((wanted - CW * realSpeed * realSpeed) / (TRAINER_KG * G) - TRAINER_CRR);
  const clamped = Math.min(GRADE_LIMITS.max, Math.max(GRADE_LIMITS.min, grade));
  return { grade: clamped, limited: Math.abs(clamped - grade) > 0.05 };
}
