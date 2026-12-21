import { describe, expect, it, vi } from 'vitest';
import { encode, FtmsTrainer, parseBikeData } from '../src/ble/ftms';
import { parseHeartRate } from '../src/ble/heartRate';
import { encodeButtons, SimTransport } from '../src/ble/simulator';
import { classify } from '../src/ble/transport';
import { HANDSHAKE, parseButtons, ZwiftClick } from '../src/ble/zwiftClick';
import { FTMS, ZWIFT } from '../src/ble/uuids';

const dv = (...b: number[]) => new DataView(Uint8Array.from(b).buffer);
const bytes = (v: DataView) => [...new Uint8Array(v.buffer)];

describe('trainer messages', () => {
  it('reads speed, cadence and power', () => {
    // flags 0x0044: cadence + power. 30.00 km/h, 90 rpm, 250 W
    expect(parseBikeData(dv(0x44, 0x00, 0xb8, 0x0b, 0xb4, 0x00, 0xfa, 0x00))).toEqual({ speed: 30, cadence: 90, power: 250 });
  });
  it('skips fields it does not use', () => {
    // flags 0x0074: cadence, distance(3), resistance(2), power
    expect(parseBikeData(dv(0x74, 0x00, 0xb8, 0x0b, 0xb4, 0x00, 1, 2, 3, 9, 9, 0xfa, 0x00))).toEqual({ speed: 30, cadence: 90, power: 250 });
  });
  it('knows speed is missing when bit 0 is set, and survives truncation', () => {
    expect(parseBikeData(dv(0x41, 0x00, 0xfa, 0x00))).toEqual({ power: 250 });
    expect(parseBikeData(dv(0x44, 0x00, 0xb8, 0x0b, 0xb4))).toEqual({ speed: 30 });
  });
  it('encodes ERG and simulation commands', () => {
    expect(bytes(encode.power(250))).toEqual([0x05, 0xfa, 0x00]);
    expect(bytes(encode.simulation(5.25, 0.004, 0.51))).toEqual([0x11, 0, 0, 0x0d, 0x02, 0x28, 0x33]);
    expect(bytes(encode.simulation(-2, 0.004, 0.51))).toEqual([0x11, 0, 0, 0x38, 0xff, 0x28, 0x33]);
  });
  it('takes control, sends the newest target, and retakes control when it is lost', async () => {
    const sim = new SimTransport();
    await sim.connect('sim-kickr', () => {});
    const t = new FtmsTrainer(sim, 'sim-kickr');
    await t.open();
    expect(sim.writes.map((w) => w[0])).toEqual([0x00, 0x07]);
    t.setPower(100); t.setPower(150); t.setPower(200);
    await vi.waitFor(() => expect(sim.target).toBe(200));
    expect(sim.writes.filter((w) => w[0] === 5)).toHaveLength(2); // 150 was superseded
    sim.controlled = false;
    t.setPower(220);
    await vi.waitFor(() => expect(sim.target).toBe(220));
    await sim.disconnect('sim-kickr');
  });
});

describe('heart rate', () => {
  it('reads 8 and 16 bit values and ignores no contact', () => {
    expect(parseHeartRate(dv(0x00, 142))).toBe(142);
    expect(parseHeartRate(dv(0x01, 142, 0))).toBe(142);
    expect(parseHeartRate(dv(0x04, 142))).toBeNull();
    expect(parseHeartRate(dv(0x06, 142))).toBe(142);
  });
});

describe('Click v2', () => {
  it('reads a cleared bit as pressed', () => {
    // 0xFFFFFFFF = nothing held; 0xFFFFDFFF = bit 0x2000 (plus) held
    expect([...parseButtons(Uint8Array.from([0x23, 0x08, 0xff, 0xff, 0xff, 0xff, 0x0f]))!]).toEqual([]);
    expect([...parseButtons(Uint8Array.from([0x23, 0x08, 0xff, 0xbf, 0xff, 0xff, 0x0f]))!]).toEqual(['plus']);
    expect([...parseButtons(Uint8Array.from([0x23, 0x08, 0xdf, 0xff, 0xff, 0xff, 0x0f]))!]).toEqual(['b']);
  });
  it('round trips every button and ignores other messages', () => {
    for (const b of ['left', 'up', 'right', 'down', 'a', 'b', 'y', 'z', 'minus', 'plus'] as const) {
      expect([...parseButtons(encodeButtons([b]))!]).toEqual([b]);
    }
    expect(parseButtons(Uint8Array.from([0x15]))).toBeNull();
    expect(HANDSHAKE.slice(0, 6)).toEqual(new TextEncoder().encode('RideOn'));
  });
  it('fires once per press and repeats while a shift button is held', () => {
    vi.useFakeTimers();
    const c = new ZwiftClick(new SimTransport(), 'x', 'test');
    const got: string[] = [];
    c.onPress = (b) => got.push(b);
    c.receive(encodeButtons(['plus']));
    c.receive(encodeButtons(['plus']));
    expect(got).toEqual(['plus']);
    vi.advanceTimersByTime(600);
    expect(got).toEqual(['plus', 'plus']);
    c.receive(encodeButtons([]));
    vi.advanceTimersByTime(3000);
    expect(got).toHaveLength(2);
    c.receive(encodeButtons(['b']));
    vi.advanceTimersByTime(3000);
    expect(got).toEqual(['plus', 'plus', 'b']);
    vi.useRealTimers();
  });
});

describe('device recognition', () => {
  it('treats a KICKR as a trainer even when it advertises a Zwift service', () => {
    expect(classify({ name: 'KICKR CORE 1A2B', uuids: [ZWIFT.service, FTMS.service] })?.kind).toBe('trainer');
  });
  it('tells left and right pucks apart', () => {
    expect(classify({ name: 'Zwift Click', manufacturerData: { '2378': dv(0x0a, 1) } })?.side).toBe('right');
    expect(classify({ name: 'Zwift Click', manufacturerData: { '2378': dv(0x0b, 1) } })?.side).toBe('left');
    expect(classify({ name: 'Some speaker' })).toBeNull();
  });
});
