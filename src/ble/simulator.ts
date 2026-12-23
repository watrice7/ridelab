import type { DeviceKind, ScanHit, Transport } from './transport';
import { parseButtons, type ClickButton } from './zwiftClick';
import { BATTERY, FTMS, HEART_RATE, ZWIFT } from './uuids';

const CLICK_BIT: Record<ClickButton, number> = {
  left: 0x1, up: 0x2, right: 0x4, down: 0x8, a: 0x10, b: 0x20, y: 0x40, z: 0x80, minus: 0x200, plus: 0x2000,
};
const PHYSICAL_RATIO = 34 / 14;
const WHEEL = 2.096;

/** Encode a Click v2 button message. Cleared bits are pressed. */
export function encodeButtons(held: ClickButton[]): Uint8Array {
  let map = 0xffffffff;
  for (const b of held) map -= CLICK_BIT[b];
  const out = [0x23, 0x08];
  while (map >= 0x80) { out.push((map % 128) | 0x80); map = Math.floor(map / 128); }
  out.push(map);
  return Uint8Array.from(out);
}

/** Fake KICKR, Click pucks and strap that speak the real byte formats, so the whole
 *  Bluetooth path can be ridden and tested without hardware. */
export class SimTransport implements Transport {
  readonly picker = false;
  /** Watts the pretend rider is willing to hold in a free ride. */
  effort = 190;
  resting = false;
  cadence = 0;
  power = 0;
  hr = 95;
  grade = 0;
  target: number | null = null;
  controlled = false;
  writes: Uint8Array[] = [];
  private crr = 0.004;
  private cw = 0.51;
  private subs = new Map<string, (v: DataView) => void>();
  private drop = new Map<string, () => void>();
  private timer?: ReturnType<typeof setInterval>;
  private scanTimer?: ReturnType<typeof setTimeout>;

  async init() { /* nothing to start */ }
  async scan(kind: DeviceKind, onHit: (h: ScanHit) => void) {
    const all: ScanHit[] = [
      { id: 'sim-kickr', name: 'KICKR CORE (simulated)', kind: 'trainer', rssi: -52 },
      { id: 'sim-hr', name: 'Heart strap (simulated)', kind: 'hr', rssi: -60 },
      { id: 'sim-click-r', name: 'Zwift Click (simulated)', kind: 'click', side: 'right', rssi: -48 },
      { id: 'sim-click-l', name: 'Zwift Click (simulated)', kind: 'click', side: 'left', rssi: -49 },
    ];
    this.scanTimer = setTimeout(() => all.filter((h) => h.kind === kind).forEach(onHit), 150);
  }
  async stopScan() { clearTimeout(this.scanTimer); }
  async connect(id: string, onDisconnect: () => void) {
    this.drop.set(id, onDisconnect);
    this.timer ??= setInterval(() => this.step(0.25), 250);
  }
  async disconnect(id: string) { this.lose(id); }
  /** Simulate the link dropping. */
  lose(id: string) {
    for (const k of [...this.subs.keys()]) if (k.startsWith(id)) this.subs.delete(k);
    const cb = this.drop.get(id);
    this.drop.delete(id);
    if (this.drop.size === 0) { clearInterval(this.timer); this.timer = undefined; }
    cb?.();
  }
  async services(id: string) {
    if (id === 'sim-kickr') return [{ uuid: FTMS.service, characteristics: [FTMS.bikeData, FTMS.controlPoint] }];
    if (id === 'sim-hr') return [{ uuid: HEART_RATE.service, characteristics: [HEART_RATE.measurement] }];
    return [{ uuid: ZWIFT.service, characteristics: [ZWIFT.async, ZWIFT.syncRx, ZWIFT.syncTx] }];
  }
  async read(_id: string, svc: string): Promise<DataView> {
    if (svc === BATTERY.service) return new DataView(Uint8Array.from([84]).buffer);
    throw new Error('not available');
  }
  async subscribe(id: string, _svc: string, chr: string, cb: (v: DataView) => void) { this.subs.set(id + chr, cb); }

  async write(id: string, _svc: string, chr: string, v: DataView) {
    const b = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
    if (chr !== FTMS.controlPoint) return;
    this.writes.push(b);
    const op = b[0];
    let code = 1;
    if (op === 0x00) this.controlled = true;
    else if (!this.controlled) code = 5;
    else if (op === 0x05) { this.target = v.getInt16(1, true); }
    else if (op === 0x11) {
      this.target = null;
      this.grade = v.getInt16(3, true) / 100;
      this.crr = v.getUint8(5) / 10000;
      this.cw = v.getUint8(6) / 100;
    } else if (op !== 0x07) code = 2;
    setTimeout(() => this.emit(id, FTMS.controlPoint, Uint8Array.from([0x80, op, code])), 20);
  }

  press(b: ClickButton) {
    const left: ClickButton[] = ['left', 'up', 'right', 'down', 'minus'];
    const id = left.includes(b) ? 'sim-click-l' : 'sim-click-r';
    if (!parseButtons(encodeButtons([b]))?.has(b)) throw new Error('encoder mismatch');
    // Like the real thing, always let go before pressing again, even when timers run late.
    this.letGo.get(id)?.();
    this.emit(id, ZWIFT.async, encodeButtons([b]));
    const release = () => { clearTimeout(timer); this.letGo.delete(id); this.emit(id, ZWIFT.async, encodeButtons([])); };
    const timer = setTimeout(release, 80);
    this.letGo.set(id, release);
  }
  private letGo = new Map<string, () => void>();

  private emit(id: string, chr: string, b: Uint8Array) {
    this.subs.get(id + chr)?.(new DataView(b.buffer, b.byteOffset, b.byteLength));
  }

  private step(dt: number) {
    const wobble = 1 + 0.03 * Math.sin(Date.now() / 1700) + 0.02 * Math.sin(Date.now() / 430);
    if (this.resting) { this.cadence = Math.max(0, this.cadence - 45 * dt); this.power = 0; }
    else if (this.target !== null) {
      this.cadence += (88 - this.cadence) * Math.min(1, dt * 1.2);
      this.power += (this.target * wobble - this.power) * Math.min(1, dt * 1.5);
    } else {
      // The pretend rider holds an effort; cadence settles where the trainer's load matches it.
      const load = (rpm: number) => {
        const v = (rpm / 60) * PHYSICAL_RATIO * WHEEL;
        return Math.max(0, 85 * 9.81 * (this.grade / 100 + this.crr) + this.cw * v * v) * v;
      };
      const want = this.effort * wobble;
      const gap = want - load(this.cadence);
      this.cadence = Math.min(118, Math.max(35, this.cadence + Math.max(-25, Math.min(25, gap * 0.25)) * dt));
      this.power += (Math.min(want * 1.5, load(this.cadence)) - this.power) * Math.min(1, dt * 3);
    }
    const hrGoal = this.power > 0 ? 88 + this.power * 0.31 : 92;
    this.hr += (hrGoal - this.hr) * dt / 28;

    const speed = (this.cadence / 60) * PHYSICAL_RATIO * WHEEL * 3.6;
    const d = new DataView(new ArrayBuffer(8));
    d.setUint16(0, 0x0044, true);
    d.setUint16(2, Math.round(speed * 100), true);
    d.setUint16(4, Math.round(this.cadence * 2), true);
    d.setInt16(6, Math.round(this.power), true);
    this.emit('sim-kickr', FTMS.bikeData, new Uint8Array(d.buffer));
    this.emit('sim-hr', HEART_RATE.measurement, Uint8Array.from([0, Math.round(this.hr)]));
  }
}
