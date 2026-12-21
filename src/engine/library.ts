import type { Step, Workout } from './workout';

const m = 60;
const ramp = (min: number, from: number, to: number, label?: string): Step => ({ kind: 'ramp', secs: min * m, from, to, label });
const hold = (secs: number, f: number, label?: string, cadence?: number): Step => ({ kind: 'steady', secs, from: f, to: f, label, cadence });
const free = (secs: number, label: string): Step => ({ kind: 'free', secs, from: 0, to: 0, label });
const repeat = (n: number, make: (i: number) => Step[]) => Array.from({ length: n }, (_, i) => make(i)).flat();
const warm = (min = 10) => ramp(min, 0.45, 0.75, 'Warm up');
const cool = (min = 5) => ramp(min, 0.6, 0.4, 'Cool down');

export const LIBRARY: Workout[] = [
  { id: 'recovery-30', name: 'Easy spin', focus: 'Recovery', about: 'Thirty very easy minutes for the day after something hard.', steps: [ramp(5, 0.4, 0.5, 'Warm up'), hold(20 * m, 0.52, 'Easy', 90), ramp(5, 0.5, 0.4, 'Cool down')] },
  { id: 'endurance-60', name: 'Steady hour', focus: 'Endurance', about: 'One hour at a pace where you could still hold a conversation.', steps: [warm(8), hold(23 * m, 0.68, 'Steady'), hold(23 * m, 0.7, 'Steady'), cool(6)] },
  { id: 'endurance-90', name: 'Long endurance', focus: 'Endurance', about: 'Ninety minutes with gentle changes of pace to break it up.', steps: [warm(), ...repeat(5, () => [hold(10 * m, 0.66, 'Steady'), hold(4 * m, 0.74, 'Lift')]), cool(10)] },
  { id: 'tempo-3x12', name: 'Tempo 3 × 12', focus: 'Tempo', about: 'Long blocks at a firm, sustainable effort.', steps: [warm(), ...repeat(3, (i) => [hold(12 * m, 0.85, `Tempo ${i + 1} of 3`, 85), hold(4 * m, 0.55, 'Easy')]), cool()] },
  { id: 'sweetspot-3x10', name: 'Sweet spot 3 × 10', focus: 'Sweet spot', about: 'Just under threshold. A lot of training for the fatigue it costs.', steps: [warm(), ...repeat(3, (i) => [hold(10 * m, 0.91, `Sweet spot ${i + 1} of 3`), hold(5 * m, 0.55, 'Easy')]), cool()] },
  { id: 'threshold-2x20', name: 'Threshold 2 × 20', focus: 'Threshold', about: 'The classic. Two long efforts right around FTP.', steps: [warm(12), hold(20 * m, 0.97, 'Threshold 1 of 2'), hold(8 * m, 0.5, 'Easy'), hold(20 * m, 0.97, 'Threshold 2 of 2'), cool(8)] },
  { id: 'over-unders', name: 'Over-unders', focus: 'Threshold', about: 'Move above and below threshold to practise clearing fatigue without stopping.', steps: [warm(12), ...repeat(3, () => [...repeat(3, () => [hold(2 * m, 0.95, 'Under'), hold(m, 1.06, 'Over')]), hold(5 * m, 0.5, 'Easy')]), cool()] },
  { id: 'vo2-5x3', name: 'VO2 max 5 × 3', focus: 'VO2 max', about: 'Five hard three-minute efforts with equal rest.', steps: [warm(12), ...repeat(5, (i) => [hold(3 * m, 1.17, `Hard ${i + 1} of 5`, 95), hold(3 * m, 0.5, 'Easy')]), cool(8)] },
  { id: 'short-30-30', name: '30/30s', focus: 'VO2 max', about: 'Two sets of ten: thirty seconds hard, thirty easy.', steps: [warm(12), ...repeat(2, (s) => [...repeat(10, (i) => [hold(30, 1.22, `Hard ${i + 1} of 10`, 100), hold(30, 0.5, 'Easy')]), ...(s === 0 ? [hold(5 * m, 0.5, 'Easy')] : [])]), cool(8)] },
  { id: 'anaerobic-8x1', name: 'One-minute repeats', focus: 'Anaerobic', about: 'Eight very hard minutes with long recoveries.', steps: [warm(12), ...repeat(8, (i) => [hold(m, 1.35, `Very hard ${i + 1} of 8`), hold(3 * m, 0.45, 'Easy')]), cool(8)] },
  { id: 'sprints', name: 'Sprints', focus: 'Sprint', about: 'Six all-out sprints. The trainer lets go of ERG so you choose the gear.', steps: [warm(12), ...repeat(6, (i) => [free(15, `Sprint ${i + 1} of 6`), hold(4 * m - 15, 0.5, 'Easy')]), cool(8)] },
  { id: 'openers-30', name: 'Openers', focus: 'Race prep', about: 'Short and sharp, for the day before an event.', steps: [warm(8), ...repeat(3, () => [hold(m, 1.05, 'Lift'), hold(2 * m, 0.55, 'Easy')]), ...repeat(3, () => [hold(15, 1.5, 'Sharp'), hold(105, 0.5, 'Easy')]), ramp(7, 0.6, 0.4, 'Cool down')] },
];

/** One-minute steps rising by 6% of current FTP until the rider can't continue. */
export const RAMP_TEST: Workout = {
  id: 'test-ramp', name: 'Ramp test', focus: 'Test', test: 'ramp',
  about: 'Gets a little harder every minute. Keep going until you can no longer turn the pedals. About 20 minutes, most of it easy.',
  steps: [hold(5 * m, 0.45, 'Warm up'), ...repeat(25, (i) => [hold(m, 0.5 + i * 0.06, `Step ${i + 1}`)])],
};
export const TWENTY_TEST: Workout = {
  id: 'test-twenty', name: '20-minute test', focus: 'Test', test: 'twenty',
  about: 'The highest power you can hold for 20 minutes, riding in your own gears. Start a little easier than you want to.',
  steps: [ramp(10, 0.45, 0.75, 'Warm up'), ...repeat(3, () => [hold(m, 1, 'Fast legs', 100), hold(m, 0.5, 'Easy')]), hold(3 * m, 0.55, 'Easy'), free(20 * m, '20-minute effort'), cool(8)],
};
export const TESTS = [RAMP_TEST, TWENTY_TEST];
export const findWorkout = (id: string) => [...LIBRARY, ...TESTS].find((w) => w.id === id);
