import { bleLog, hex } from './log';
import type { Transport } from './transport';
import { FTMS } from './uuids';

export interface BikeData { speed?: number; cadence?: number; power?: number; heartRate?: number }

/** Parse FTMS Indoor Bike Data (0x2AD2). Speed is km/h, cadence rpm, power watts. */
export function parseBikeData(v: DataView): BikeData {
  const out: BikeData = {};
  if (v.byteLength < 2) return out;
  const flags = v.getUint16(0, true);
  let i = 2;
  const has = (n: number) => i + n <= v.byteLength;
  const bit = (b: number) => (flags & (1 << b)) !== 0;
  // Bit 0 is "more data": the speed field is present when it is CLEAR.
  if (!bit(0)) { if (!has(2)) return out; out.speed = v.getUint16(i, true) / 100; i += 2; }
  if (bit(1)) i += 2;
  if (bit(2)) { if (!has(2)) return out; out.cadence = v.getUint16(i, true) / 2; i += 2; }
  if (bit(3)) i += 2;
  if (bit(4)) i += 3;
  if (bit(5)) i += 2;
  if (bit(6)) { if (!has(2)) return out; out.power = v.getInt16(i, true); i += 2; }
  if (bit(7)) i += 2;
  if (bit(8)) i += 5;
  if (bit(9) && has(1)) out.heartRate = v.getUint8(i);
  return out;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);

export const encode = {
  requestControl: () => view(0x00),
  start: () => view(0x07),
  power(watts: number) {
    const v = new DataView(new ArrayBuffer(3));
    v.setUint8(0, 0x05);
    v.setInt16(1, clamp(Math.round(watts), 0, 4000), true);
    return v;
  },
  /** grade in %, crr unitless, cw = 0.5·rho·CdA in kg/m, wind in m/s */
  simulation(grade: number, crr: number, cw: number, wind = 0) {
    const v = new DataView(new ArrayBuffer(7));
    v.setUint8(0, 0x11);
    v.setInt16(1, clamp(Math.round(wind * 1000), -32768, 32767), true);
    v.setInt16(3, clamp(Math.round(grade * 100), -4000, 4000), true);
    v.setUint8(5, clamp(Math.round(crr * 10000), 0, 255));
    v.setUint8(6, clamp(Math.round(cw * 100), 0, 255));
    return v;
  },
};

const RESULT: Record<number, string> = {
  1: 'ok', 2: 'not supported', 3: 'invalid value', 4: 'failed', 5: 'control not permitted',
};

export class FtmsTrainer {
  onData?: (d: BikeData) => void;
  /** Called with a problem, and with nothing once the trainer accepts commands again. */
  onControlError?: (msg?: string) => void;
  hasControl = false;
  private pending?: { v: DataView; label: string };
  private busy = false;
  private ack?: { op: number; done: (code: number) => void };
  private closed = false;

  constructor(private t: Transport, readonly id: string) {}

  async open() {
    const svc = await this.t.services(this.id);
    bleLog('trainer', 'info', `services: ${svc.map((s) => s.uuid.slice(4, 8)).join(' ')}`);
    if (!svc.some((s) => s.uuid === FTMS.service)) {
      throw new Error('This trainer does not offer the standard Bluetooth control service. Update its firmware in the Wahoo app, then try again.');
    }
    await this.t.subscribe(this.id, FTMS.service, FTMS.bikeData, (v) => {
      bleLog('trainer', 'in', hex(v));
      this.onData?.(parseBikeData(v));
    });
    await this.t.subscribe(this.id, FTMS.service, FTMS.controlPoint, (v) => {
      bleLog('trainer', 'in', `reply ${hex(v)}`);
      if (v.byteLength >= 3 && v.getUint8(0) === 0x80 && this.ack?.op === v.getUint8(1)) this.ack.done(v.getUint8(2));
    });
    await this.takeControl();
  }

  private async takeControl() {
    this.hasControl = (await this.exchange(encode.requestControl(), 'request control')) === 1;
    if (this.hasControl) await this.exchange(encode.start(), 'start');
    else if (!this.closed) this.onControlError?.('The trainer refused control. Close any other app connected to it, such as Zwift or Wahoo.');
  }

  setPower(watts: number) { this.queue(encode.power(watts), `power ${Math.round(watts)} W`); }
  setSimulation(grade: number, crr: number, cw: number) {
    this.queue(encode.simulation(grade, crr, cw), `grade ${grade.toFixed(2)}%`);
  }
  close() { this.closed = true; this.pending = undefined; }

  /** Only the newest target matters, so a waiting one is replaced rather than queued. */
  private queue(v: DataView, label: string) {
    this.pending = { v, label };
    if (!this.busy) void this.drain();
  }

  private async drain() {
    this.busy = true;
    try {
      while (this.pending && !this.closed) {
        const cmd = this.pending;
        this.pending = undefined;
        let code = await this.exchange(cmd.v, cmd.label);
        if (code === 5) { // another app took over, or the trainer reset
          await this.takeControl();
          if (this.hasControl) code = await this.exchange(cmd.v, cmd.label);
        }
        if (code === 1) this.onControlError?.();
        else if (code !== 0) this.onControlError?.(`Trainer replied "${RESULT[code] ?? code}" to ${cmd.label}`);
      }
    } finally { this.busy = false; }
  }

  /** Write a command and wait for its reply. Returns the result code, or 0 when none arrived. */
  private async exchange(v: DataView, label: string): Promise<number> {
    if (this.closed) return 0;
    const reply = new Promise<number>((resolve) => {
      const timer = setTimeout(() => finish(0), 1500);
      const finish = (c: number) => { clearTimeout(timer); this.ack = undefined; resolve(c); };
      this.ack = { op: v.getUint8(0), done: finish };
    });
    bleLog('trainer', 'out', `${hex(v)}  (${label})`);
    try {
      await this.t.write(this.id, FTMS.service, FTMS.controlPoint, v);
    } catch (e) {
      bleLog('trainer', 'info', `write failed: ${(e as Error).message}`);
      this.ack?.done(0);
    }
    const code = await reply;
    if (code === 0) bleLog('trainer', 'info', `no reply to ${label}`);
    return code;
  }
}
