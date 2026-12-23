import { describe, expect, it } from 'vitest';
import { GEARS, RatioEstimator, trainerGrade } from '../src/engine/gears';
import { roadForce, steadySpeed, stepSpeed } from '../src/engine/physics';
import { plannedLoad, WorkoutRunner, type Workout } from '../src/engine/workout';

describe('road physics', () => {
  it('gives believable speeds', () => {
    // 200 W, 83 kg total, flat: about 33 km/h. 8% climb: about 10 km/h.
    expect(steadySpeed(200, 0, 83) * 3.6).toBeGreaterThan(31);
    expect(steadySpeed(200, 0, 83) * 3.6).toBeLessThan(36);
    expect(steadySpeed(200, 8, 83) * 3.6).toBeGreaterThan(9);
    expect(steadySpeed(200, 8, 83) * 3.6).toBeLessThan(11);
  });
  it('crawls up a steep hill at low power instead of stopping', () => {
    for (const [watts, grade, kg] of [[60, 8, 83], [90, 10, 83], [120, 12, 100], [80, 16, 83]]) for (const from of [0, 5]) {
      let v = from;
      for (let t = 0; t < 120; t += 0.1) v = stepSpeed(v, watts, grade, kg, 0.1);
      expect(v).toBeCloseTo(steadySpeed(watts, grade, kg), 1);
      expect(v).toBeGreaterThan(0.4);
    }
    // Stop pedalling and you do stop.
    let v = 3; for (let t = 0; t < 30; t += 0.1) v = stepSpeed(v, 0, 8, 83, 0.1);
    expect(v).toBe(0);
  });
  it('settles at the steady speed however long the tick is', () => {
    for (const dt of [0.1, 1]) {
      let v = 0;
      for (let t = 0; t < 400; t += dt) v = stepSpeed(v, 200, 2, 83, dt);
      expect(v).toBeCloseTo(steadySpeed(200, 2, 83), 1);
    }
  });
});

describe('virtual gears', () => {
  const base = { hillFeel: 1, realRatio: 2.43, cadence: 85, roadSpeed: 8, kg: 85 };
  it('sends the real grade when the virtual gear equals the real one', () => {
    expect(trainerGrade({ ...base, grade: 3, ratio: 2.43 }).grade).toBeCloseTo(3, 0);
  });
  it('is harder in every higher gear', () => {
    let last = -Infinity;
    for (const ratio of GEARS) {
      const { grade } = trainerGrade({ ...base, grade: 1, ratio });
      expect(grade).toBeGreaterThanOrEqual(last);
      last = grade;
    }
  });
  it('makes the pedal power match a real bike in that gear', () => {
    const i = { ...base, grade: 4, ratio: 1.68 };
    const { grade } = trainerGrade(i);
    const w = 2.096 * (85 / 60);
    const trainerPower = (85 * 9.80665 * (grade / 100 + 0.004) + 0.192 * (w * 2.43) ** 2) * w * 2.43;
    expect(trainerPower).toBeCloseTo(roadForce(w * 1.68, 4, 85) * w * 1.68, 0);
  });
  it('reports when the trainer cannot go steep enough', () => {
    expect(trainerGrade({ ...base, grade: 14, ratio: 5.49 })).toEqual({ grade: 16, limited: true });
  });
  it('learns the real chain ratio', () => {
    const e = new RatioEstimator();
    for (let i = 0; i < 20; i++) e.add((90 / 60) * 3 * 2.096 * 3.6, 90);
    expect(e.value).toBeCloseTo(3, 2);
  });
});

describe('workouts', () => {
  const w: Workout = {
    id: 'x', name: 'x', about: '', focus: '', steps: [
      { kind: 'ramp', secs: 100, from: 0.5, to: 1 }, { kind: 'steady', secs: 60, from: 1.2, to: 1.2 }, { kind: 'free', secs: 30, from: 0, to: 0 }],
  };
  it('follows ramps, steps and free sections', () => {
    const r = new WorkoutRunner(w, 200);
    expect(r.targetWatts).toBe(100);
    r.tick(50, 90); expect(r.targetWatts).toBe(150);
    r.tick(50, 90); expect(r.targetWatts).toBe(240);
    r.tick(60, 90); expect(r.targetWatts).toBeNull();
    r.tick(31, 90); expect(r.done).toBe(true);
  });
  it('applies intensity, skip and extend', () => {
    const r = new WorkoutRunner(w, 200);
    r.adjust(0.1); r.skip();
    expect(r.targetWatts).toBe(264);
    r.extend(30); r.tick(70, 90);
    expect(r.index).toBe(1); expect(r.stepLeft).toBe(20);
  });
  it('eases off when cadence collapses, then builds back', () => {
    const r = new WorkoutRunner(w, 200);
    r.skip();
    for (let i = 0; i < 6; i++) r.tick(1, 30);
    expect(r.easing).toBe(true); expect(r.targetWatts!).toBeLessThan(130);
    for (let i = 0; i < 10; i++) r.tick(1, 85);
    expect(r.targetWatts).toBe(240);
  });
  it('scores an hour at FTP as 100', () => {
    const p = plannedLoad({ steps: [{ kind: 'steady', secs: 3600, from: 1, to: 1 }] });
    expect(p.tss).toBeCloseTo(100, 1); expect(p.intensity).toBeCloseTo(1, 3);
  });
});
