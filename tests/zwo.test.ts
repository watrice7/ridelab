import { expect, test } from 'vitest';
import { plannedLoad, totalSecs } from '../src/engine/workout';
import { parseZwo } from '../src/engine/zwo';

const FILE = `<?xml version="1.0"?><workout_file><author>A</author><name>Over &amp; under</name><description>Hard</description><workout>
<Warmup Duration="600" PowerLow="0.25" PowerHigh="0.75" pace="0"><textevent timeoffset="10" message="Spin easy"/></Warmup>
<IntervalsT Repeat="3" OnDuration="60" OffDuration="30" OnPower="1.2" OffPower="0.5" Cadence="95" CadenceResting="80"/>
<SteadyState Duration="300" Power="0.9"/>
<FreeRide Duration="120" FlatRoad="1"/>
<Cooldown Duration="300" PowerLow="0.7" PowerHigh="0.3"/>
</workout></workout_file>`;

test('reads a Zwift workout step by step', () => {
  const w = parseZwo(FILE, 'x');
  expect(w.name).toBe('Over & under');
  expect(totalSecs(w)).toBe(600 + 270 + 300 + 120 + 300);
  expect(w.steps).toHaveLength(10);
  expect(w.steps[0]).toMatchObject({ kind: 'ramp', from: 0.25, to: 0.75, text: [{ at: 10, msg: 'Spin easy' }] });
  expect(w.steps[1]).toMatchObject({ secs: 60, from: 1.2, cadence: 95 });
  expect(w.steps[2]).toMatchObject({ secs: 30, from: 0.5, cadence: 80 });
  expect(w.steps[8]).toMatchObject({ kind: 'free', secs: 120 });
  expect(w.steps[9]).toMatchObject({ from: 0.7, to: 0.3 });
  expect(plannedLoad(w).tss).toBeGreaterThan(20);
});

test('says why a file is no use', () => { expect(() => parseZwo('<workout_file/>', 'x')).toThrow('No workout steps'); });
