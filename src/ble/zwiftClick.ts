import { bleLog, hex } from './log';
import type { Transport } from './transport';
import { ZWIFT } from './uuids';

export type ClickButton =
  | 'left' | 'up' | 'right' | 'down' | 'a' | 'b' | 'y' | 'z' | 'minus' | 'plus';

/** Bit positions in the Click v2 button map. A CLEARED bit means the button is held. */
const BITS: [ClickButton, number][] = [
  ['left', 0x1], ['up', 0x2], ['right', 0x4], ['down', 0x8],
  ['a', 0x10], ['b', 0x20], ['y', 0x40], ['z', 0x80],
  ['minus', 0x100], ['minus', 0x200], ['plus', 0x1000], ['plus', 0x2000],
];

const MSG_BUTTONS = 0x23;
const MSG_BATTERY = 0x19;
export const HANDSHAKE = Uint8Array.from([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e, 0x02, 0x03]); // "RideOn" + 02 03

export function readVarint(b: Uint8Array, i: number): [number, number] {
  let value = 0;
  let mult = 1;
  while (i < b.length) {
    const byte = b[i++];
    value += (byte & 0x7f) * mult;
    if (byte < 0x80) return [value, i];
    mult *= 128;
  }
  throw new Error('truncated varint');
}

/** Buttons held down in a message, or null if it is not a button message. */
export function parseButtons(b: Uint8Array): Set<ClickButton> | null {
  if (b[0] !== MSG_BUTTONS) return null;
  let i = 1;
  while (i < b.length) {
    let tag: number;
    [tag, i] = readVarint(b, i);
    const wire = tag & 7;
    if (wire === 0) {
      let value: number;
      [value, i] = readVarint(b, i);
      if (tag >> 3 === 1) {
        const held = new Set<ClickButton>();
        for (const [name, bit] of BITS) if ((Math.floor(value / bit) & 1) === 0) held.add(name);
        return held;
      }
    } else if (wire === 2) {
      let len: number;
      [len, i] = readVarint(b, i);
      i += len;
    } else if (wire === 5) i += 4;
    else if (wire === 1) i += 8;
    else return null;
  }
  return null;
}

export function parseBattery(b: Uint8Array): number | null {
  if (b[0] !== MSG_BATTERY || b.length < 3) return null;
  try {
    const [tag, i] = readVarint(b, 1);
    const [pct] = readVarint(b, i);
    return (tag & 7) === 0 && pct <= 100 ? pct : null;
  } catch { return null; }
}

/** A connected Click puck. Emits one event per press, repeating while a shift button is held. */
export class ZwiftClick {
  onPress?: (b: ClickButton) => void;
  onBattery?: (pct: number) => void;
  lastMessageAt = 0;
  private held = new Set<ClickButton>();
  private repeat?: ReturnType<typeof setTimeout>;

  constructor(private t: Transport, readonly id: string, private label: string) {}

  async open() {
    const svc = await this.t.services(this.id);
    bleLog(this.label, 'info', `services: ${svc.map((s) => s.uuid.slice(0, 8)).join(' ')}`);
    const service = [ZWIFT.service, ZWIFT.legacyService].find((u) => svc.some((s) => s.uuid === u));
    if (!service) throw new Error('This puck is hiding its button service. Connect it in the Zwift app for a few minutes, close Zwift, then try again.');
    const on = (v: DataView) => this.receive(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    await this.t.subscribe(this.id, service, ZWIFT.async, on);
    await this.t.subscribe(this.id, service, ZWIFT.syncTx, on);
    bleLog(this.label, 'out', `${hex(HANDSHAKE)}  (RideOn)`);
    await this.t.write(this.id, service, ZWIFT.syncRx, new DataView(HANDSHAKE.slice().buffer), true);
    this.lastMessageAt = Date.now();
  }

  receive(b: Uint8Array) {
    this.lastMessageAt = Date.now();
    bleLog(this.label, 'in', hex(b));
    const pct = parseBattery(b);
    if (pct !== null) this.onBattery?.(pct);
    let now: Set<ClickButton> | null = null;
    try { now = parseButtons(b); } catch { bleLog(this.label, 'info', 'could not read that message'); }
    if (!now) return;
    const fresh = [...now].filter((x) => !this.held.has(x));
    this.held = now;
    clearTimeout(this.repeat);
    fresh.forEach((x) => this.onPress?.(x));
    const shift = [...now].find((x) => x === 'plus' || x === 'minus');
    if (shift) this.scheduleRepeat(shift, 600);
  }

  private scheduleRepeat(b: ClickButton, ms: number) {
    this.repeat = setTimeout(() => {
      if (!this.held.has(b)) return;
      this.onPress?.(b);
      this.scheduleRepeat(b, 220);
    }, ms);
  }
  close() { clearTimeout(this.repeat); this.held.clear(); }
}
