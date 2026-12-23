import { describe, expect, it } from 'vitest';
import { detectIntervals, compareLaps } from '../src/analysis/intervals';
import { aerobicDrift, ascent, DURATIONS, ftpOn, heartRateLoad, normalizedPower, powerCurve, summarize } from '../src/analysis/metrics';
import { dayIndex, dayToMs, estimateFtp, fitCriticalPower, trainingLoad, weekOf, weekStart, wPrimeBalance } from '../src/analysis/model';
import type { Athlete, Streams } from '../src/analysis/types';

const flat = (n: number, v: number) => new Float32Array(n).fill(v);
const join = (...a: Float32Array[]) => { const o = new Float32Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const athlete: Athlete = { weightKg: 75, bikeKg: 8, heightM: 1.78, lthr: 165, maxHr: 185, restHr: 50, ftp: [{ from: '2025-01-01', watts: 200 }, { from: '2025-06-01', watts: 250 }] };

describe('ride metrics', () => {
  it('scores an hour at FTP as 100 with intensity 1', () => {
    const s: Streams = { n: 3600, pauses: [], power: flat(3600, 250), hr: flat(3600, 165) };
    const r = summarize(s, athlete, new Date(2025, 6, 1).getTime());
    expect(r.np).toBeCloseTo(250, 3); expect(r.intensity).toBeCloseTo(1, 5); expect(r.load).toBeCloseTo(100, 3);
    expect(r.kj).toBeCloseTo(900, 3); expect(r.vi).toBeCloseTo(1, 5);
    expect(r.powerZones).toEqual([0, 0, 0, 3600, 0, 0, 0]);
  });
  it('weights surges above the average', () => {
    // Long alternating blocks: NP approaches the fourth-power mean of 100 and 300 = 253.1
    const blocks = Array.from({ length: 10 }, (_, i) => flat(600, i % 2 ? 300 : 100));
    const np = normalizedPower(join(...blocks))!;
    expect(np).toBeGreaterThan(248); expect(np).toBeLessThan(256);
  });
  it('scores an hour at threshold heart rate as 100 without power', () => {
    expect(heartRateLoad(flat(3600, 165), athlete)).toBeCloseTo(100, 3);
    expect(summarize({ n: 3600, pauses: [], hr: flat(3600, 165) }, athlete, 0).loadFrom).toBe('heart rate');
  });
  it('uses the FTP in force on the day', () => {
    expect(ftpOn(athlete, '2024-05-05')).toBe(200);
    expect(ftpOn(athlete, '2025-05-31')).toBe(200);
    expect(ftpOn(athlete, '2025-06-01')).toBe(250);
  });
  it('finds best efforts anywhere in a ride', () => {
    const c = powerCurve(join(flat(500, 100), flat(300, 320), flat(500, 100)));
    expect(c[DURATIONS.indexOf(300)]).toBeCloseTo(320, 3);
    expect(c[DURATIONS.indexOf(600)]).toBeCloseTo(210, 3);
    expect(c[DURATIONS.indexOf(3600)]).toBe(0);
  });
  it('measures heart rate drift', () => {
    expect(aerobicDrift(flat(3600, 200), join(flat(1800, 140), flat(1800, 154)))).toBeCloseTo(9.09, 1);
  });
  it('ignores altitude noise', () => {
    expect(ascent(new Float32Array(600).map((_, i) => 100 + (i % 2)))).toBe(0);
    expect(ascent(new Float32Array(1001).map((_, i) => i * 0.1))).toBeGreaterThan(96);
  });
  it('treats missing readings as missing', () => {
    const hr = flat(100, 150); hr.fill(NaN, 0, 50);
    expect(summarize({ n: 100, pauses: [], hr }, athlete, 0).avgHr).toBe(150);
  });
});

describe('models', () => {
  it('recovers a known critical power', () => {
    const m = fitCriticalPower(DURATIONS.map((d) => 260 + 18000 / d))!;
    expect(m.cp).toBeCloseTo(260, 3); expect(m.wPrime).toBeCloseTo(18000, 0); expect(m.r2).toBeCloseTo(1, 6);
    expect(fitCriticalPower(DURATIONS.map(() => 200))).toBeNull();
  });
  it('drains and refills W prime', () => {
    const b = wPrimeBalance(join(flat(60, 360), flat(600, 100)), { cp: 260, wPrime: 18000, r2: 1 });
    expect(b[59]).toBeCloseTo(12000, 0);
    expect(b[659]).toBeGreaterThan(17900); expect(b[659]).toBeLessThanOrEqual(18000);
  });
  it('estimates FTP from 20 minutes', () => {
    expect(estimateFtp(DURATIONS.map((d) => (d <= 1200 ? 300 : 0)))).toBeCloseTo(285, 5);
  });
  it('builds fitness towards a steady daily load', () => {
    const t0 = new Date(2025, 0, 1, 9).getTime();
    const rides = Array.from({ length: 42 }, (_, i) => ({ start: t0 + i * 86_400_000, summary: { ftp: 250, load: 100, loadFrom: 'power' as const } }));
    const days = trainingLoad(rides, t0 + 41 * 86_400_000);
    expect(days).toHaveLength(42);
    expect(days[41].fitness).toBeCloseTo(63.2, 1); expect(days[41].fatigue).toBeCloseTo(99.75, 1);
    expect(days[41].form).toBeLessThan(0);
  });
  it('starts weeks on Monday', () => {
    const wed = dayIndex(new Date(2025, 0, 8).getTime());
    expect(new Date(dayToMs(weekStart(weekOf(wed)))).toDateString()).toBe('Mon Jan 06 2025');
  });
});

describe('intervals', () => {
  const s: Streams = { n: 0, pauses: [], power: join(flat(300, 120), flat(240, 280), flat(120, 100), flat(120, 280), flat(6, 50), flat(114, 280), flat(200, 100)) };
  s.n = s.power!.length;
  it('finds hard blocks and rides over short dips', () => {
    const iv = detectIntervals(s, 250);
    expect(iv).toHaveLength(2);
    expect(iv[0].secs).toBeGreaterThanOrEqual(238); expect(iv[0].secs).toBeLessThanOrEqual(244);
    expect(iv[1].avgPower).toBeGreaterThan(268);
  });
  it('judges workout steps', () => {
    const r = compareLaps(s, [{ start: 300, secs: 240, target: 280 }, { start: 540, secs: 120, target: 150 }, { start: 0, secs: 300 }]);
    expect(r.map((x) => x.verdict)).toEqual(['on target', 'under']);
  });
});
