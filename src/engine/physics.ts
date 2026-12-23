export const G = 9.80665;
export const WHEEL_M = 2.096;

export interface RiderModel { weightKg: number; bikeKg: number }
const RHO = 1.2;
const CDA = 0.32;
const CRR = 0.004;
const DRIVETRAIN = 0.975;
/** Below this speed (m/s) power stops turning into more push. Too high, and a light rider or an easy spin stalls on a steep hill. */
const CRAWL = 0.3;
export const CW = 0.5 * RHO * CDA; // kg/m
/** Air drag for a rider this tall. Frontal area grows with height to the power 0.725 (Du Bois), and CW is for 1.78 m (5 ft 10). */
export const dragOf = (r: { heightM: number }) => CW * (r.heightM / 1.78) ** 0.725;
export const totalMass = (r: RiderModel) => r.weightKg + r.bikeKg;

/** Resisting force on the road in newtons. grade is a percentage. */
export function roadForce(v: number, grade: number, kg: number, cw = CW): number {
  const a = Math.atan(grade / 100);
  return kg * G * (Math.sin(a) + CRR * Math.cos(a)) + cw * v * v;
}

/** Advance road speed (m/s) from rider power over dt seconds. */
export function stepSpeed(v: number, power: number, grade: number, kg: number, dt: number, cw = CW): number {
  const n = Math.max(1, Math.ceil(dt / 0.05));
  const h = dt / n;
  const inertia = kg + 2.4;
  for (let i = 0; i < n; i++) {
    const drive = (power * DRIVETRAIN) / Math.max(v, CRAWL);
    v = Math.max(0, v + ((drive - roadForce(v, grade, kg, cw)) / inertia) * h);
  }
  // Nobody wants to ride at the limit of physics on a long descent.
  return Math.min(v, 25);
}

/** Steady speed for a power and grade, by bisection. */
export function steadySpeed(power: number, grade: number, kg: number, cw = CW): number {
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (roadForce(m, grade, kg, cw) * m < power * DRIVETRAIN) lo = m; else hi = m;
  }
  return lo;
}
