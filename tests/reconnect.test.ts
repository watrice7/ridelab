import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DevicesState } from '../src/ble/devices';
import type { Transport } from '../src/ble/transport';
import { FTMS } from '../src/ble/uuids';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
const { devices } = await import('../src/ble/devices');

let connects = 0;
let drop = () => {};
let result = 1; // what the pretend trainer replies to power commands
let failOpen = false;
let reply = (_: DataView) => {};
const fake: Transport = {
  picker: false,
  init: async () => {}, scan: async () => {}, stopScan: async () => {}, disconnect: async () => {},
  connect: async (_, gone) => { connects++; drop = gone; },
  services: async () => { if (failOpen) { failOpen = false; drop(); throw new Error('disconnected'); } return [{ uuid: FTMS.service, characteristics: [] }]; },
  read: async () => { throw new Error('none'); },
  subscribe: async (_, __, chr, cb) => { if (chr === FTMS.controlPoint) reply = cb; },
  write: async (_, __, ___, v) => { const op = v.getUint8(0); reply(new DataView(Uint8Array.from([0x80, op, op === 5 ? result : 1]).buffer)); },
};
const state = (): DevicesState => devices.store.get();

beforeEach(async () => {
  vi.useFakeTimers();
  (devices as unknown as { transport: Transport }).transport = fake;
  connects = 0; result = 1; failOpen = false;
});
afterEach(async () => { await devices.forget('trainer'); vi.useRealTimers(); });
const pair = async () => { await devices.connect('trainer', { id: 'k', name: 'KICKR CORE', kind: 'trainer' }); await vi.advanceTimersByTimeAsync(10); };

it('reconnects after a drop and tells the ride', async () => {
  const ready = vi.fn();
  const off = devices.onTrainerReady(ready);
  await pair();
  expect(state().slots.trainer.link).toBe('connected');
  drop();
  expect(state().slots.trainer.link).toBe('reconnecting');
  await vi.advanceTimersByTimeAsync(1500);
  expect(state().slots.trainer.link).toBe('connected');
  expect(ready).toHaveBeenCalledTimes(2);
  off();
});

it('starts only one new attempt when the link drops while pairing', async () => {
  failOpen = true;
  await pair();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(connects).toBe(2);
  expect(state().slots.trainer.link).toBe('connected');
});

it('shows a trainer problem and clears it once commands work again', async () => {
  await pair();
  result = 4;
  devices.trainer!.setPower(200); await vi.advanceTimersByTimeAsync(10);
  expect(state().slots.trainer.note).toContain('failed');
  result = 1;
  devices.trainer!.setPower(210); await vi.advanceTimersByTimeAsync(10);
  expect(state().slots.trainer.note).toBeUndefined();
});
